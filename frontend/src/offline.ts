/**
 * Registro sin señal.
 *
 * Con conexión, las acciones del planillero van directo al servidor. Si la conexión falla (se fue la luz,
 * se cayó la señal…), la acción se guarda en este teléfono con su hora real y se envía, en orden, cuando
 * vuelve la conexión. Mientras tanto la pantalla muestra el resultado calculando las reglas aquí mismo.
 * El servidor usa la hora original de cada acción, así el cronómetro y el minuto de cada evento quedan exactos.
 */
import axios from 'axios'
import { useSyncExternalStore } from 'react'
import { api } from './api/client'
import type { EventoPartido, JugadorPlanilla, LadoPartido, PartidoDetalle, TipoEvento } from './types'

export interface Accion {
  id: string
  partidoId: number
  metodo: 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  ruta: string // relativa a /partidos/{id}/
  body?: Record<string, unknown>
  ocurrido: number // ms epoch, ya corregido con la hora del servidor
  etiqueta: string
}
export interface Descartada { id: string; etiqueta: string; motivo: string }

interface Estado { cola: Accion[]; descartadas: Descartada[]; sinConexion: boolean; sincronizando: boolean }

const K_COLA = 'pitazo_cola', K_DESC = 'pitazo_descartadas', K_OFFSET = 'pitazo_offset', K_PARTIDO = 'pitazo_partido_'

function leer<T>(k: string, def: T): T {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : def } catch { return def }
}
function guardar(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ }
}

let estado: Estado = { cola: leer<Accion[]>(K_COLA, []), descartadas: leer<Descartada[]>(K_DESC, []), sinConexion: false, sincronizando: false }
let offset = leer<number>(K_OFFSET, 0) // hora del servidor − hora de este teléfono (ms)
const oyentes = new Set<() => void>()
const alSincronizar = new Set<(partidoId: number, d: PartidoDetalle | null) => void>()

function poner(parcial: Partial<Estado>) {
  estado = { ...estado, ...parcial }
  if (parcial.cola) guardar(K_COLA, estado.cola)
  if (parcial.descartadas) guardar(K_DESC, estado.descartadas)
  oyentes.forEach((f) => f())
}

export const useOffline = () => useSyncExternalStore((f) => { oyentes.add(f); return () => oyentes.delete(f) }, () => estado)
export const estadoOffline = () => estado
/** La pantalla del partido se entera de cada detalle actualizado que devuelve el servidor al sincronizar. */
export function alSincronizado(f: (partidoId: number, d: PartidoDetalle | null) => void) {
  alSincronizar.add(f)
  return () => { alSincronizar.delete(f) }
}

export const ahoraServidor = () => Date.now() + offset
export function calibrar(servidorMs: number, t0: number, t1: number) {
  offset = servidorMs - (t0 + t1) / 2
  guardar(K_OFFSET, offset)
}
export const marcarConexion = (ok: boolean) => { if (estado.sinConexion === ok) poner({ sinConexion: !ok }) }

export function guardarPartido(d: PartidoDetalle) { guardar(K_PARTIDO + d.id, d) }
export const partidoGuardado = (id: number) => leer<PartidoDetalle | null>(K_PARTIDO + id, null)

export const sinRespuesta = (e: unknown) => axios.isAxiosError(e) && !e.response

const nuevaId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

const cabeceras = (a: Accion) => ({ 'X-Accion-Id': a.id, 'X-Ocurrido-En': String(Math.round(a.ocurrido)) })

async function mandar(a: Accion, timeout = 8000) {
  const t0 = Date.now()
  const r = await api.request({ method: a.metodo, url: `/partidos/${a.partidoId}/${a.ruta}`, data: a.body, headers: cabeceras(a), timeout })
  const d = r.data && typeof r.data === 'object' && 'servidor_ms' in r.data ? (r.data as PartidoDetalle) : null
  if (d) calibrar(d.servidor_ms, t0, Date.now())
  return d
}

/**
 * Envía una acción del planillero. Devuelve el detalle actualizado si el servidor la recibió ahora,
 * o `null` si quedó guardada en el teléfono para enviarse al volver la conexión.
 * Los errores de reglas del servidor (por ejemplo "ya usó su tiempo muerto") se lanzan como siempre.
 */
export async function enviarAccion(
  partidoId: number, metodo: Accion['metodo'], ruta: string, body: Record<string, unknown> | undefined, etiqueta: string,
): Promise<{ detalle: PartidoDetalle | null; accionId: string }> {
  const a: Accion = { id: nuevaId(), partidoId, metodo, ruta, body, ocurrido: ahoraServidor(), etiqueta }
  // Si ya hay acciones esperando (o no hay conexión), esta va detrás para conservar el orden.
  if (estado.cola.length === 0 && !estado.sinConexion) {
    try {
      const d = await mandar(a, 6000)
      marcarConexion(true)
      return { detalle: d, accionId: a.id }
    } catch (e) {
      if (!sinRespuesta(e)) throw e
      marcarConexion(false)
    }
  }
  poner({ cola: [...estado.cola, a] })
  void sincronizar()
  return { detalle: null, accionId: a.id }
}

/** Quita una acción que aún no se envió (el "Deshacer" de algo registrado sin señal). */
export function quitarAccion(id: string): boolean {
  if (!estado.cola.some((a) => a.id === id)) return false
  poner({ cola: estado.cola.filter((a) => a.id !== id) })
  return true
}

export const olvidarDescartadas = () => poner({ descartadas: [] })

let enCurso = false
export async function sincronizar() {
  if (enCurso || estado.cola.length === 0) return
  enCurso = true
  poner({ sincronizando: true })
  let enviadas = 0
  try {
    while (estado.cola.length) {
      const a = estado.cola[0]
      try {
        const d = await mandar(a)
        marcarConexion(true)
        enviadas++
        poner({ cola: estado.cola.slice(1) })
        alSincronizar.forEach((f) => f(a.partidoId, d))
      } catch (e) {
        if (sinRespuesta(e)) { marcarConexion(false); break }
        const st = axios.isAxiosError(e) ? e.response?.status ?? 0 : 0
        if (st === 401) break // la sesión venció: se conserva todo y se reintenta al entrar de nuevo
        if (st >= 500 || st === 408 || st === 429) break // el servidor no pudo ahora: se reintenta
        // Rechazada por las reglas (la verá el planillero): no se puede aplicar, se sigue con las demás.
        const det = axios.isAxiosError(e) ? e.response?.data?.detail : null
        poner({
          cola: estado.cola.slice(1),
          descartadas: [...estado.descartadas, { id: a.id, etiqueta: a.etiqueta, motivo: typeof det === 'string' ? det : 'El servidor la rechazó' }],
        })
        alSincronizar.forEach((f) => f(a.partidoId, null))
      }
    }
  } finally {
    enCurso = false
    poner({ sincronizando: false })
  }
  if (enviadas && estado.cola.length === 0) window.dispatchEvent(new Event('pitazo:sincronizado'))
}

if (typeof window !== 'undefined') {
  setInterval(() => { if (estado.cola.length) void sincronizar() }, 3000)
  window.addEventListener('online', () => void sincronizar())
}

// ───────────── Réplica local de las reglas, para mostrar el resultado mientras no hay señal ─────────────

const TM_SEG = 60

function recalcular(p: PartidoDetalle) {
  const evs = p.eventos
  let gl = 0, gv = 0
  for (const e of evs) {
    if (e.tipo === 'gol') { if (e.equipo_id === p.local.id) gl++; else if (e.equipo_id === p.visitante.id) gv++ }
    if (e.tipo === 'autogol') { if (e.equipo_id === p.local.id) gv++; else if (e.equipo_id === p.visitante.id) gl++ }
  }
  if (p.w_ganador_id) { gl = p.w_ganador_id === p.local.id ? p.w_goles ?? 0 : 0; gv = p.w_ganador_id === p.visitante.id ? p.w_goles ?? 0 : 0 }
  p.goles_local = gl
  p.goles_visitante = gv
  const lado = (l: LadoPartido) => {
    l.faltas = {}
    l.tiempos_muertos = {}
    for (const e of evs) {
      if (e.equipo_id !== l.id) continue
      if (e.tipo === 'falta') l.faltas[String(e.periodo)] = (l.faltas[String(e.periodo)] ?? 0) + 1
      if (e.tipo === 'tiempo_muerto') l.tiempos_muertos[String(e.periodo)] = true
    }
    for (const j of l.jugadores) {
      const c = (t: TipoEvento) => evs.filter((e) => e.pj_id === j.id && e.tipo === t).length
      j.goles = c('gol'); j.autogoles = c('autogol'); j.amarillas = c('amarilla')
      j.azules = c('azul'); j.rojas = c('roja'); j.faltas = c('falta')
      j.expulsado = j.rojas > 0
      j.fuera = j.rojas > 0 || j.azules > 0
      j.salida = j.rojas > 0 ? 'roja' : j.azules > 0 ? 'azul' : null
    }
  }
  lado(p.local)
  lado(p.visitante)
}

/** Reglas AMF automáticas (igual que el servidor): 5.ª falta o 2.ª amarilla → azul. */
function reglas(p: PartidoDetalle, pjId: number | null, sigId: () => number) {
  if (pjId == null) return
  for (const [motivo, tipo, n] of [['quinta_falta', 'falta', 5], ['doble_amarilla', 'amarilla', 2]] as const) {
    const base = p.eventos.filter((e) => e.pj_id === pjId && e.tipo === tipo)
    const auto = p.eventos.filter((e) => e.pj_id === pjId && e.tipo === 'azul' && e.motivo === motivo)
    if (base.length >= n && auto.length === 0) {
      const o = base[n - 1]
      p.eventos.push({ ...o, id: sigId(), tipo: 'azul', motivo })
    } else if (base.length < n && auto.length) {
      p.eventos = p.eventos.filter((e) => !auto.includes(e))
    }
  }
}

/** Estado del partido tal como quedará cuando se envíen las acciones pendientes, con el reloj a la hora actual. */
export function aplicarPendientes(base: PartidoDetalle, cola: Accion[], forzar = false): PartidoDetalle {
  const acs = cola.filter((a) => a.partidoId === base.id)
  if (!acs.length && !forzar) return base
  const p: PartidoDetalle = JSON.parse(JSON.stringify(base))
  let t = base.servidor_ms
  let rest = p.restante_seg
  let corr = p.corriendo
  let desc: number | null = p.descanso ? t - (p.descanso.duracion_seg - p.descanso.restante_seg) * 1000 : null
  let tm: { equipo_id: number; desde: number } | null = p.tiempo_muerto ? { equipo_id: p.tiempo_muerto.equipo_id, desde: t - (TM_SEG - p.tiempo_muerto.restante_seg) * 1000 } : null
  let tmpId = 0
  const sigId = () => --tmpId

  const iniciarDescanso = (desde: number) => { if (p.estado === 'en_juego' && p.periodo < p.num_tiempos) desc = desde }
  const avanzar = (tn: number) => {
    if (corr) {
      const el = Math.max(0, (tn - t) / 1000)
      if (rest - el <= 0) {
        const fin = t + rest * 1000
        rest = 0; corr = false
        iniciarDescanso(fin)
      } else rest -= el
    }
    t = Math.max(t, tn)
  }

  for (const a of acs) {
    const r = a.ruta
    if (r === 'iniciar') {
      avanzar(a.ocurrido)
      if (p.estado === 'finalizado') continue
      if (p.estado === 'programado') { p.estado = 'en_juego'; p.periodo = 1; rest = p.duracion_seg }
      if (!corr && rest > 0) { corr = true; tm = null }
    } else if (r === 'pausar') {
      avanzar(a.ocurrido); corr = false
    } else if (r === 'siguiente-tiempo') {
      avanzar(a.ocurrido)
      if (p.estado === 'en_juego' && !corr && p.periodo < p.num_tiempos) { p.periodo++; rest = p.duracion_seg; desc = null; tm = null }
    } else if (r === 'ajustar') {
      avanzar(a.ocurrido)
      if (!corr && p.estado !== 'finalizado') {
        rest = Math.min(Number(a.body?.restante_seg ?? rest), p.duracion_seg)
        if (rest <= 0) iniciarDescanso(a.ocurrido); else desc = null
      }
    } else if (r === 'descanso') {
      avanzar(a.ocurrido)
      if (p.estado === 'en_juego' && !corr) iniciarDescanso(a.ocurrido)
    } else if (r === 'tiempo-muerto/terminar') {
      tm = null
    } else if (r === 'finalizar') {
      avanzar(a.ocurrido)
      corr = false; p.estado = 'finalizado'; desc = null; tm = null
    } else if (r === 'eventos' && a.metodo === 'POST') {
      avanzar(a.ocurrido)
      const b = a.body as { tipo: TipoEvento; equipo_id: number; pj_id: number | null }
      const todos: JugadorPlanilla[] = [...p.local.jugadores, ...p.visitante.jugadores]
      const j = todos.find((x) => x.id === b.pj_id)
      if (b.tipo === 'tiempo_muerto') { corr = false; tm = { equipo_id: b.equipo_id, desde: a.ocurrido } }
      const ev: EventoPartido = {
        id: sigId(), tipo: b.tipo, equipo_id: b.equipo_id, lado: b.equipo_id === p.local.id ? 'local' : 'visitante',
        pj_id: b.pj_id, numero: j?.numero ?? null, nombre: j?.nombre ?? null,
        periodo: p.periodo, segundo: Math.max(0, Math.floor(p.duracion_seg - rest)), motivo: null, accion: a.id,
      }
      p.eventos.push(ev)
      reglas(p, b.pj_id, sigId)
    } else if (r.startsWith('eventos/') && a.metodo === 'DELETE') {
      const id = Number(r.split('/')[1])
      const ev = p.eventos.find((e) => e.id === id)
      if (ev) {
        p.eventos = p.eventos.filter((e) => e !== ev)
        reglas(p, ev.pj_id, sigId)
        if (ev.tipo === 'tiempo_muerto' && tm?.equipo_id === ev.equipo_id) tm = null
      }
    } else if (r === 'saque' && a.metodo === 'PUT') {
      p.saque_inicial_id = (a.body?.equipo_id as number | null) ?? null
    } else if (r === 'comentarios' && a.metodo === 'PUT') {
      p.comentarios = String(a.body?.texto ?? '').trim()
    } else if (r.startsWith('planilla/') && a.metodo === 'PATCH') {
      const id = Number(r.split('/')[1])
      const j = [...p.local.jugadores, ...p.visitante.jugadores].find((x) => x.id === id)
      if (j) {
        if (a.body && 'convocado' in a.body) j.convocado = Boolean(a.body.convocado)
        if (a.body && typeof a.body.numero === 'number') j.numero = a.body.numero
        if (a.body && typeof a.body.nombre === 'string') j.nombre = a.body.nombre
      }
    }
    recalcular(p)
  }

  const ahora = ahoraServidor()
  avanzar(ahora)
  p.restante_seg = rest
  p.corriendo = corr
  p.servidor_ms = ahora
  p.descanso = desc != null && p.estado === 'en_juego'
    ? (() => { const r = Math.max(0, p.descanso_seg - (ahora - desc) / 1000); return { restante_seg: r, duracion_seg: p.descanso_seg, terminado: r <= 0 } })()
    : null
  p.tiempo_muerto = tm
    ? (() => { const r = Math.max(0, TM_SEG - (ahora - tm.desde) / 1000); return { equipo_id: tm.equipo_id, restante_seg: r, terminado: r <= 0 } })()
    : null
  recalcular(p)
  return p
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Flag, Pause, Play, Printer, RotateCcw, SkipForward, Timer, UserPlus, Users, WifiOff, X } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha, fmtMoneda, fmtTiempo } from '../api/client'
import { useAuth } from '../auth'
import { EVENTO, MOTIVO } from '../eventos'
import { etq, textoTarjetas } from '../texto'
import {
  alSincronizado, aplicarPendientes, calibrar, enviarAccion, estadoOffline, guardarPartido, marcarConexion, olvidarDescartadas,
  partidoGuardado, quitarAccion, sinRespuesta, useOffline,
} from '../offline'
import type { EventoPartido, JugadorPlanilla, LadoPartido, PartidoDetalle, TipoEvento } from '../types'

function pitido() {
  try {
    const c = new AudioContext()
    const o = c.createOscillator()
    o.connect(c.destination)
    o.frequency.value = 880
    o.start()
    setTimeout(() => { o.stop(); c.close() }, 1200)
  } catch { /* sin audio */ }
}

/** Cronómetro local sincronizado con el servidor: cuenta cada 200 ms entre cargas. */
function useReloj(p: PartidoDetalle | undefined, alAgotar: () => void) {
  const [anchor, setAnchor] = useState({ restante: 0, at: performance.now(), corriendo: false })
  const [now, setNow] = useState(performance.now())
  const avisado = useRef(false)

  useEffect(() => {
    if (!p) return
    setAnchor({ restante: p.restante_seg, at: performance.now(), corriendo: p.corriendo })
    setNow(performance.now())
    avisado.current = false
  }, [p])

  useEffect(() => {
    if (!anchor.corriendo) return
    const t = setInterval(() => setNow(performance.now()), 200)
    return () => clearInterval(t)
  }, [anchor])

  const restante = anchor.corriendo ? Math.max(0, anchor.restante - (now - anchor.at) / 1000) : anchor.restante
  useEffect(() => {
    if (anchor.corriendo && restante <= 0 && !avisado.current) {
      avisado.current = true
      pitido()
      alAgotar()
    }
  })
  return restante
}

/** Cuenta regresiva local (descanso, tiempo muerto) anclada al valor que informa el servidor. */
function useCuenta(inicial: number | null | undefined, clave: unknown) {
  const [anchor, setAnchor] = useState({ v: 0, at: performance.now() })
  const [now, setNow] = useState(performance.now())
  const activo = inicial != null
  useEffect(() => {
    setAnchor({ v: inicial ?? 0, at: performance.now() })
    setNow(performance.now())
  }, [inicial, clave])
  useEffect(() => {
    if (!activo) return
    const t = setInterval(() => setNow(performance.now()), 250)
    return () => clearInterval(t)
  }, [activo])
  const restante = activo ? Math.max(0, anchor.v - (now - anchor.at) / 1000) : null
  // Pitido una sola vez cuando la cuenta llega a 0 (no al cargar la página con la cuenta ya terminada).
  const previo = useRef<number | null>(null)
  useEffect(() => {
    if (previo.current !== null && previo.current > 0 && restante === 0) pitido()
    previo.current = restante
  }, [restante])
  return restante
}

/** Estado de la conexión y de lo registrado sin señal. */
function BannerConexion() {
  const o = useOffline()
  return (
    <>
      {o.sinConexion && (
        <div className="flex items-start gap-3 rounded-xl bg-amber-100 p-3 text-amber-900 ring-1 ring-amber-300" role="status">
          <WifiOff size={22} className="mt-0.5 shrink-0" />
          <div className="text-sm">
            <b>Sin conexión.</b> Sigue registrando con normalidad: todo se guarda en este teléfono y se envía solo cuando vuelva la señal.
            {o.cola.length > 0 && <> Pendientes de enviar: <b>{o.cola.length}</b>.</>}
            <div className="mt-0.5 text-xs">No cierres la sesión ni borres los datos del navegador.</div>
          </div>
        </div>
      )}
      {!o.sinConexion && o.cola.length > 0 && (
        <div className="rounded-xl bg-sky-100 p-3 text-sm text-sky-900 ring-1 ring-sky-300" role="status">
          Enviando <b>{o.cola.length}</b> {o.cola.length === 1 ? 'acción guardada' : 'acciones guardadas'} sin señal…
        </div>
      )}
      {o.descartadas.length > 0 && (
        <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-300" role="alert">
          <b>El servidor no pudo aplicar {o.descartadas.length === 1 ? 'una acción' : `${o.descartadas.length} acciones`} guardadas sin señal:</b>
          <ul className="mt-1 list-disc pl-5">
            {o.descartadas.map((d) => <li key={d.id}>{d.etiqueta}: {d.motivo}</li>)}
          </ul>
          <button className="btn btn-sec mt-2 !py-1.5" onClick={olvidarDescartadas}>Entendido</button>
        </div>
      )}
    </>
  )
}

function Chip({ children, className }: { children: React.ReactNode; className: string }) {
  return <span className={clsx('rounded px-1.5 py-0.5 text-xs font-bold', className)}>{children}</span>
}

/** Número de juego del jugador en ESTE partido (no se inscribe con el jugador: se carga en cada planilla). */
function NumeroJuego({ valor, onGuardar }: { valor: number | null; onGuardar: (n: number) => void }) {
  const [v, setV] = useState(valor == null ? '' : String(valor))
  useEffect(() => { setV(valor == null ? '' : String(valor)) }, [valor])
  const guardar = () => {
    if (v === '' || Number(v) === valor) { setV(valor == null ? '' : String(valor)); return }
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0 || n > 999) { toast.error('El número de juego va de 0 a 999'); setV(valor == null ? '' : String(valor)); return }
    onGuardar(n)
  }
  return (
    <input aria-label="Número de juego" type="number" inputMode="numeric" min={0} max={999} placeholder="N°"
      className={clsx('input !h-10 !w-16 !px-1 text-center text-lg font-extrabold', valor == null && 'ring-2 ring-amber-400')}
      value={v} onChange={(e) => setV(e.target.value)} onBlur={guardar} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
  )
}

function FormJugador({ lado, onAdd, onClose }: { lado: LadoPartido; onAdd: (d: object) => void; onClose: () => void }) {
  const [numero, setNumero] = useState('')
  const [nombre, setNombre] = useState('')
  const [documento, setDocumento] = useState('')
  const [anio, setAnio] = useState('')
  return (
    <form
      className="mb-3 flex flex-wrap items-end gap-2 rounded-lg bg-amber-50 p-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (nombre && (!lado.limita_anio || anio)) { onAdd({ equipo_id: lado.id, ...(numero !== '' ? { numero: Number(numero) } : {}), nombre, documento, anio_nacimiento: anio ? Number(anio) : null }); onClose() }
      }}
    >
      <input className="input !w-16" type="number" min={0} max={999} placeholder="N°" title="Número de juego (opcional ahora; se exige antes de iniciar)" value={numero} onChange={(e) => setNumero(e.target.value)} />
      <input className="input !w-40 flex-1" placeholder="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
      <input className="input !w-28" type="number" placeholder={lado.limita_anio ? `Año ≤ ${lado.anio_minimo}` : 'Año nac.'} value={anio} onChange={(e) => setAnio(e.target.value)} />
      <input className="input !w-28" placeholder="Documento" value={documento} onChange={(e) => setDocumento(e.target.value)} />
      <button className="btn btn-pri !py-1.5">Agregar</button>
      <button type="button" className="btn btn-sec !py-2.5 sm:!py-1.5" onClick={onClose}>Cancelar</button>
    </form>
  )
}

function NombreJuego({ valor, onGuardar }: { valor: string; onGuardar: (n: string) => void }) {
  const [v, setV] = useState(valor)
  useEffect(() => { setV(valor) }, [valor])
  const guardar = () => {
    const n = v.trim()
    if (!n || n === valor) { setV(valor); return }
    onGuardar(n)
  }
  return (
    <input aria-label="Nombre del jugador" maxLength={120} className="input !h-10 min-w-0 flex-1 font-medium"
      value={v} onChange={(e) => setV(e.target.value)} onBlur={guardar} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
  )
}

interface PanelProps {
  p: PartidoDetalle
  lado: LadoPartido
  activo: boolean
  lectura: boolean // el delegado solo consulta
  onEvento: (tipo: TipoEvento, equipoId: number, j: JugadorPlanilla | null) => void
  onConvocar: (pjId: number, v: boolean) => void
  onNumero: (pjId: number, n: number) => void
  onNombre: (pjId: number, nombre: string) => void
  onAgregar: (d: object) => void
}

function PanelEquipo({ p, lado, activo, lectura, onEvento, onConvocar, onNumero, onNombre, onAgregar }: PanelProps) {
  const [editando, setEditando] = useState(false)
  const [nuevo, setNuevo] = useState(false)
  const faltas = lado.faltas[String(p.periodo)] ?? 0
  const limite = faltas >= p.limite_faltas
  const numerable = !lectura && p.estado !== 'finalizado' && (p.estado === 'programado' || editando)
  const lista = editando ? lado.jugadores : lado.jugadores.filter((j) => j.convocado || j.tarjetas_pendientes)
  const btn = 'flex h-11 w-full items-center justify-center rounded-md text-sm font-bold transition active:scale-90 disabled:opacity-25 sm:h-9 sm:w-9'

  return (
    <div className="card">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">{lado.nombre}</h3>
        <div className={clsx('rounded-lg px-3 py-1 text-sm font-semibold', limite ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600')}>
          Faltas {p.periodo}º T: {faltas}/{p.limite_faltas}
          {faltas > p.limite_faltas ? ' · sin barrera 🚫' : limite ? ' · la próxima: sin barrera ⚠' : ''}
        </div>
      </div>

      {!lectura && <div className="mb-3 flex flex-wrap gap-2">
        {!editando && (
          <button disabled={!activo} className="btn btn-sec !py-2.5 sm:!py-1.5" onClick={() => onEvento('falta', lado.id, null)}>
            + Falta del equipo
          </button>
        )}
        <button className="btn btn-sec !py-2.5 sm:!py-1.5" onClick={() => setEditando(!editando)}>
          <Users size={14} /> {editando ? 'Listo' : 'Editar planilla'}
        </button>
        {editando && (
          <button className="btn btn-sec !py-2.5 sm:!py-1.5" onClick={() => setNuevo(true)}><UserPlus size={14} /> Jugador nuevo</button>
        )}
      </div>}
      {editando && <p className="mb-3 text-xs text-slate-500">Marca solo a los jugadores que asistieron al partido. Para corregir un nombre, escríbelo y sal de la casilla.</p>}
      {nuevo && <FormJugador lado={lado} onAdd={onAgregar} onClose={() => setNuevo(false)} />}

      <div className="space-y-1">
        {lista.map((j) => (
          <div key={j.id} className={clsx('flex flex-wrap items-center gap-1.5 rounded-lg border-b border-slate-100 px-1 py-1.5', (j.fuera || j.tarjetas_pendientes) && 'bg-red-50', !j.convocado && 'opacity-50')}>
            {editando && (
              <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={j.convocado} disabled={!!j.tarjetas_pendientes} title={j.tarjetas_pendientes ? 'Tiene tarjetas pendientes de pago' : ''} onChange={(e) => onConvocar(j.id, e.target.checked)} />
            )}
            {numerable
              ? <NumeroJuego valor={j.numero} onGuardar={(n) => onNumero(j.id, n)} />
              : <span className="w-8 text-center text-lg font-extrabold text-emerald-700">{j.numero ?? '—'}</span>}
            <span className={clsx('min-w-[100px] flex-1 font-medium', editando && 'flex items-center gap-1', j.fuera && 'text-slate-400 line-through')}>
              {editando ? <NombreJuego valor={j.nombre} onGuardar={(n) => onNombre(j.id, n)} /> : j.nombre}
              <span className="ml-1 inline-flex gap-1 align-middle">
                {j.goles > 0 && <Chip className="bg-slate-900 text-white">⚽{j.goles}</Chip>}
                {j.amarillas > 0 && <Chip className="bg-yellow-300 text-yellow-900">{j.amarillas}</Chip>}
                {j.azules > 0 && <Chip className="bg-blue-500 text-white">{j.azules}</Chip>}
                {j.rojas > 0 && <Chip className="bg-red-600 text-white">{j.rojas}</Chip>}
                {j.faltas > 0 && <Chip className={j.faltas >= 4 ? 'bg-amber-300 text-amber-900' : 'bg-slate-200 text-slate-700'}>F{j.faltas}</Chip>}
                {j.fuera && <Chip className="bg-red-600 text-white">FUERA</Chip>}
                {j.tarjetas_pendientes && <Chip className="bg-red-600 text-white">NO PUEDE JUGAR · tarjeta sin pagar</Chip>}
              </span>
            </span>
            {!editando && !lectura && (
              <div className="grid w-full grid-cols-6 gap-1.5 sm:flex sm:w-auto sm:gap-1">
                <button disabled={!activo || j.fuera} title="Gol" className={clsx(btn, 'bg-slate-900 text-white')} onClick={() => onEvento('gol', lado.id, j)}>⚽</button>
                <button disabled={!activo || j.fuera} title="Falta" className={clsx(btn, 'bg-slate-200 text-slate-700')} onClick={() => onEvento('falta', lado.id, j)}>F</button>
                <button disabled={!activo || j.fuera} title="Tarjeta amarilla" className={clsx(btn, 'bg-yellow-300 text-yellow-900')} onClick={() => onEvento('amarilla', lado.id, j)}>A</button>
                <button disabled={!activo || j.fuera} title="Tarjeta azul" className={clsx(btn, 'bg-blue-500 text-white')} onClick={() => onEvento('azul', lado.id, j)}>Az</button>
                <button disabled={!activo || j.fuera} title="Tarjeta roja" className={clsx(btn, 'bg-red-600 text-white')} onClick={() => onEvento('roja', lado.id, j)}>R</button>
                <button disabled={!activo || j.fuera} title="Autogol" className={clsx(btn, 'bg-white text-slate-500 ring-1 ring-slate-300 !text-xs')} onClick={() => onEvento('autogol', lado.id, j)}>AG</button>
              </div>
            )}
          </div>
        ))}
        {lista.length === 0 && (
          <p className="py-4 text-center text-sm text-slate-500">
            {lado.jugadores.length ? 'Ningún jugador convocado.' : 'Este equipo no tiene jugadores registrados.'}
          </p>
        )}
      </div>

    </div>
  )
}

export default function PartidoLivePage() {
  const id = Number(useParams().id)
  const { esAdmin, puedeOperar } = useAuth()
  const qc = useQueryClient()
  const key = ['partido', id]
  const off = useOffline()
  const { data: servidor, isLoading, isError } = useQuery({
    queryKey: key,
    queryFn: async () => {
      try {
        const t0 = Date.now()
        const d = (await api.get<PartidoDetalle>(`/partidos/${id}`)).data
        calibrar(d.servidor_ms, t0, Date.now())
        marcarConexion(true)
        guardarPartido(d)
        return d
      } catch (e) {
        // Sin señal: se sigue con lo último que se vio de este partido (si ya se había abierto con conexión).
        const g = sinRespuesta(e) ? partidoGuardado(id) : null
        if (g) { marcarConexion(false); return g }
        throw e
      }
    },
    // Mientras haya acciones por enviar, el envío las sincroniza; no se pisa la pantalla con datos a medias.
    refetchInterval: () => (estadoOffline().cola.length ? false : 5000),
  })
  // Lo que se ve = lo que sabe el servidor + lo registrado sin señal que aún no se envió (con el reloj al día).
  const [tick, setTick] = useState(0)
  const p = useMemo(
    () => (servidor ? aplicarPendientes(servidor, off.cola, off.sinConexion) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [servidor, off.cola, off.sinConexion, tick],
  )
  // Sin señal el servidor no avisa que el tiempo terminó: se recalcula localmente en ese instante (arranca el descanso).
  useEffect(() => {
    if (!off.sinConexion || !p?.corriendo) return
    const t = setTimeout(() => setTick((x) => x + 1), p.restante_seg * 1000 + 300)
    return () => clearTimeout(t)
  }, [off.sinConexion, p?.corriendo, p?.restante_seg])

  const restante = useReloj(p, () => qc.invalidateQueries({ queryKey: key }))
  const descansoRest = useCuenta(p?.descanso?.restante_seg, p?.descanso ? p.periodo : null)
  const tmRest = useCuenta(p?.tiempo_muerto?.restante_seg, p?.tiempo_muerto?.equipo_id)

  const alExito = (d: PartidoDetalle) => {
    guardarPartido(d)
    qc.setQueryData(key, d)
    qc.invalidateQueries({ queryKey: ['partidos'] })
    qc.invalidateQueries({ queryKey: ['tabla'] })
    qc.invalidateQueries({ queryKey: ['estadisticas'] })
  }
  // Lo que llega de otra parte: al enviarse lo guardado sin señal, la pantalla toma lo que devuelve el servidor.
  useEffect(() => alSincronizado((pid, d) => {
    if (pid !== id) return
    if (d) alExito(d); else qc.invalidateQueries({ queryKey: key })
  }), [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const f = () => {
      toast.success('Conexión recuperada: se enviaron todas las acciones guardadas')
      qc.invalidateQueries({ queryKey: key })
      qc.invalidateQueries({ queryKey: ['partidos'] })
    }
    window.addEventListener('pitazo:sincronizado', f)
    return () => window.removeEventListener('pitazo:sincronizado', f)
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const ETIQUETA: Record<string, string> = {
    iniciar: 'Iniciar / reanudar el cronómetro', pausar: 'Parar el cronómetro', 'siguiente-tiempo': 'Pasar al siguiente tiempo',
    ajustar: 'Ajustar el tiempo', descanso: 'Iniciar el descanso', 'tiempo-muerto/terminar': 'Terminar el tiempo muerto', finalizar: 'Finalizar el partido',
  }
  const tras = (r: { detalle: PartidoDetalle | null }) => { if (r.detalle) alExito(r.detalle) }
  const accion = useMutation({
    mutationFn: async ({ ruta, body }: { ruta: string; body?: object }) => {
      // Reabrir es del administrador y siempre necesita conexión.
      if (ruta === 'reabrir') return { detalle: (await api.post<PartidoDetalle>(`/partidos/${id}/reabrir`)).data, accionId: '' }
      return enviarAccion(id, 'POST', ruta, body as Record<string, unknown> | undefined, ETIQUETA[ruta] ?? ruta)
    },
    onSuccess: tras,
    onError: errorToast,
  })
  const deshacer = useMutation({
    mutationFn: async (ev: EventoPartido) => {
      // Un evento registrado sin señal que aún no se envió simplemente se descarta.
      if (ev.accion && quitarAccion(ev.accion)) return { detalle: null, accionId: ev.accion }
      return enviarAccion(id, 'DELETE', `eventos/${ev.id}`, undefined, `Eliminar ${EVENTO[ev.tipo].nombre.toLowerCase()}`)
    },
    onSuccess: tras,
    onError: errorToast,
  })
  const convocar = useMutation({
    mutationFn: async ({ pjId, v }: { pjId: number; v: boolean }) =>
      enviarAccion(id, 'PATCH', `planilla/${pjId}`, { convocado: v }, 'Cambio en la planilla'),
    onSuccess: tras,
    onError: errorToast,
  })

  const numerar = useMutation({
    mutationFn: async ({ pjId, n }: { pjId: number; n: number }) => enviarAccion(id, 'PATCH', `planilla/${pjId}`, { numero: n }, 'Número de juego'),
    onSuccess: tras,
    onError: (e) => { errorToast(e); qc.invalidateQueries({ queryKey: key }) },
  })

  const renombrar = useMutation({
    mutationFn: async ({ pjId, nombre }: { pjId: number; nombre: string }) => enviarAccion(id, 'PATCH', `planilla/${pjId}`, { nombre }, 'Nombre del jugador'),
    onSuccess: (r) => { tras(r); qc.invalidateQueries({ queryKey: ['equipo'] }) },
    onError: (e) => { errorToast(e); qc.invalidateQueries({ queryKey: key }) },
  })

  const evento = useMutation({
    mutationFn: async (v: { tipo: TipoEvento; equipoId: number; j: JugadorPlanilla | null; equipo: string }) =>
      enviarAccion(id, 'POST', 'eventos', { tipo: v.tipo, equipo_id: v.equipoId, pj_id: v.j?.id ?? null },
        `${EVENTO[v.tipo].nombre}${v.j ? ` ${etq(v.j.numero, v.j.nombre)}` : ''} (${v.equipo})`),
    onSuccess: (r, v) => {
      tras(r)
      const d = r.detalle
      const ult = d ? ([...d.eventos].reverse().find((e) => !e.motivo) ?? d.eventos[d.eventos.length - 1]) : null
      toast.custom(
        (t) => (
          <div className={clsx('flex items-center gap-3 rounded-lg bg-slate-900 px-4 py-2 text-white shadow-lg', t.visible ? 'animate-pulse' : '')}>
            <span>
              {EVENTO[v.tipo].icono} {EVENTO[v.tipo].nombre}{v.j ? ` — ${etq(v.j.numero, v.j.nombre)}` : ''}
              {ult ? ` (${fmtTiempo(ult.segundo)})` : ' · guardado en el teléfono'}
            </span>
            <button className="rounded bg-white/20 px-2 py-0.5 text-sm font-semibold hover:bg-white/30"
              onClick={() => {
                toast.dismiss(t.id)
                if (ult) deshacer.mutate(ult)
                else if (!quitarAccion(r.accionId)) toast('Ya se envió: elimínalo desde la lista de eventos', { icon: 'ℹ️' })
              }}>Deshacer</button>
          </div>
        ),
        { duration: 4000 },
      )
    },
    onError: errorToast,
  })

  const [comentario, setComentario] = useState<string | null>(null) // borrador; null = sin cambios
  const guardarComentario = useMutation({
    mutationFn: async (texto: string) => enviarAccion(id, 'PUT', 'comentarios', { texto }, 'Comentarios del juez'),
    onSuccess: (r) => { tras(r); setComentario(null); toast.success(r.detalle ? 'Comentarios guardados' : 'Comentarios guardados en el teléfono: se enviarán al volver la señal') },
    onError: errorToast,
  })

  const porW = useMutation({
    mutationFn: async (equipoId: number | null) => (equipoId
      ? await api.put<PartidoDetalle>(`/partidos/${id}/w`, { equipo_id: equipoId })
      : await api.delete<PartidoDetalle>(`/partidos/${id}/w`)).data,
    onSuccess: (d) => { alExito(d); toast.success(d.w_ganador_id ? 'Partido marcado como ganado por W' : 'Se quitó la W') },
    onError: errorToast,
  })

  const [pen, setPen] = useState<{ l: string; v: string }>({ l: '', v: '' })
  const guardarPenales = useMutation({
    mutationFn: async (v: { local: number | null; visitante: number | null }) => (await api.put<PartidoDetalle>(`/partidos/${id}/penales`, v)).data,
    onSuccess: (d) => { alExito(d); setPen({ l: '', v: '' }); toast.success(d.penales_local === null ? 'Se quitaron los penales' : 'Penales guardados') },
    onError: errorToast,
  })

  const marcarSaque = useMutation({
    mutationFn: async (equipoId: number | null) => enviarAccion(id, 'PUT', 'saque', { equipo_id: equipoId }, 'Saque inicial'),
    onSuccess: tras,
    onError: errorToast,
  })

  const agregar = useMutation({
    mutationFn: async (d: object) => (await api.post<PartidoDetalle>(`/partidos/${id}/planilla`, d)).data,
    onSuccess: (d) => { alExito(d); qc.invalidateQueries({ queryKey: ['equipos'] }); toast.success('Jugador agregado al equipo y a la planilla') },
    onError: errorToast,
  })

  if (isLoading) return <p className="text-slate-500">Cargando partido…</p>
  if (isError || !p) return <p className="text-red-600">No se encontró el partido. <Link className="underline" to="/partidos">Volver</Link></p>

  const enJuego = p.estado === 'en_juego'
  const fin = p.estado === 'finalizado'
  const sinTiempo = restante <= 0
  const ultimoTiempo = p.periodo >= p.num_tiempos
  const pendiente = accion.isPending || evento.isPending
  // Antes de iniciar, todos los convocados deben tener su número de juego (se carga en cada partido).
  const sinNumero = [p.local, p.visitante].flatMap((l) => l.jugadores.filter((j) => j.convocado && j.numero == null))
  const faltanNumeros = p.estado === 'programado' && sinNumero.length > 0

  // Reglas AMF: el servidor genera la azul automática (5.ª falta, 2.ª amarilla) y bloquea al jugador fuera;
  // aquí solo avisamos al planillero de lo que acaba de pasar.
  const registrar = (tipo: TipoEvento, equipoId: number, j: JugadorPlanilla | null) => {
    evento.mutate({ tipo, equipoId, j, equipo: (equipoId === p.local.id ? p.local : p.visitante).nombre }, {
      onSuccess: (r) => {
        const d = r.detalle
        if (!d) return
        const nj = j ? [...d.local.jugadores, ...d.visitante.jugadores].find((x) => x.id === j.id) : undefined
        if (j && nj) {
          if (nj.fuera && !j.fuera) {
            const porque = tipo === 'falta' ? '5.ª falta personal: tarjeta azul' : tipo === 'amarilla' ? '2.ª amarilla: tarjeta azul' : tipo === 'roja' ? 'tarjeta roja' : 'tarjeta azul'
            toast(`${etq(j.numero, j.nombre)} sale del partido (${porque}).${tipo === 'roja' ? '' : ' Sustitución obligatoria.'}`, { icon: '🟦', duration: 8000 })
          } else if (tipo === 'falta' && nj.faltas === 4) {
            toast(`${etq(j.numero, j.nombre)} lleva 4 faltas: la próxima es azul y sale del partido`, { icon: '⚠️', duration: 6000 })
          }
        }
        if (tipo === 'falta') {
          const lado = equipoId === d.local.id ? d.local : d.visitante
          const n = lado.faltas[String(d.periodo)] ?? 0
          if (n === d.limite_faltas) toast(`${lado.nombre} llegó a ${n} faltas en este tiempo: la próxima es tiro libre sin barrera`, { icon: '⚠️', duration: 7000 })
          else if (n > d.limite_faltas) toast(`Falta ${n} de ${lado.nombre}: tiro libre sin barrera`, { icon: '🚫', duration: 7000 })
        }
      },
    })
  }

  const ajustar = () => {
    const s = prompt('Tiempo restante del periodo (mm:ss):', fmtTiempo(restante))
    if (s === null) return
    const [m, sec = '0'] = s.split(':')
    const total = Number(m) * 60 + Number(sec)
    if (Number.isNaN(total) || total < 0) return toast.error('Formato inválido. Usa mm:ss')
    accion.mutate({ ruta: 'ajustar', body: { restante_seg: total } })
  }

  const etiquetaPeriodo = p.estado === 'programado' ? 'Sin iniciar' : fin ? 'Partido finalizado' : `${p.periodo}º TIEMPO de ${p.num_tiempos}`

  return (
    <div className="space-y-4">
      <Link to="/partidos" className="inline-flex items-center gap-1 py-2 text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft size={16} /> Partidos</Link>
      <BannerConexion />

      {/* Marcador y cronómetro */}
      <div className="rounded-2xl bg-slate-900 p-4 text-white shadow-lg sm:p-6">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center sm:gap-6">
          {[p.local, p.visitante].map((l, i) => {
            const usado = !!l.tiempos_muertos[String(p.periodo)]
            const tm = (
              <div className="mt-1.5 flex justify-center">
                {puedeOperar && enJuego ? (
                  <button className="whitespace-nowrap rounded-md bg-sky-400/20 px-2 py-1 text-[11px] sm:px-2.5 sm:text-xs font-bold text-sky-200 ring-1 ring-sky-400/40 transition active:scale-95 disabled:opacity-40"
                    disabled={usado || pendiente} onClick={() => registrar('tiempo_muerto', l.id, null)}>
                    ⏱ <span className="sm:hidden">{usado ? 'Usado' : 'T.M.'}</span><span className="hidden sm:inline">Tiempo muerto{usado ? ' (usado)' : ''}</span>
                  </button>
                ) : enJuego ? (
                  <span className="text-xs text-slate-400">⏱ Tiempo muerto: {usado ? 'usado' : 'disponible'}</span>
                ) : null}
              </div>
            )
            const marcador = <div className="whitespace-nowrap text-4xl font-extrabold tabular-nums min-[400px]:text-5xl sm:text-7xl">{p.goles_local} - {p.goles_visitante}</div>
            return i === 0
              ? [<div key={l.id} className="min-w-0 self-start"><div className="text-sm font-bold leading-tight [overflow-wrap:anywhere] min-[400px]:text-lg sm:text-2xl">{l.nombre}</div>{tm}</div>, <div key="m" className="self-center">{marcador}</div>]
              : <div key={l.id} className="min-w-0 self-start"><div className="text-sm font-bold leading-tight [overflow-wrap:anywhere] min-[400px]:text-lg sm:text-2xl">{l.nombre}</div>{tm}</div>
          })}
        </div>
        {fin && p.fase !== 'grupos' && !p.w_ganador_id && p.goles_local === p.goles_visitante && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-center text-sm font-semibold text-amber-300">
            {p.penales_local != null && p.penales_visitante != null ? (
              <>
                <span>Definido por penales: {p.local.nombre} {p.penales_local} - {p.penales_visitante} {p.visitante.nombre} · Pasa {p.penales_local > p.penales_visitante ? p.local.nombre : p.visitante.nombre}</span>
                {puedeOperar && <button className="btn !py-1.5 text-xs bg-white/10 text-white hover:bg-white/20" disabled={guardarPenales.isPending} onClick={() => confirm('¿Quitar los penales registrados?') && guardarPenales.mutate({ local: null, visitante: null })}>Quitar penales</button>}
              </>
            ) : puedeOperar ? (
              <form className="flex flex-wrap items-center justify-center gap-2" onSubmit={(e) => { e.preventDefault(); guardarPenales.mutate({ local: Number(pen.l), visitante: Number(pen.v) }) }}>
                <span>Empate: ¿quién pasa? Penales</span>
                <input aria-label={`Penales de ${p.local.nombre}`} className="input !w-14 !py-1 text-center text-slate-900" type="number" min={0} max={99} required value={pen.l} onChange={(e) => setPen({ ...pen, l: e.target.value })} placeholder={p.local.nombre.slice(0, 6)} />
                <span>-</span>
                <input aria-label={`Penales de ${p.visitante.nombre}`} className="input !w-14 !py-1 text-center text-slate-900" type="number" min={0} max={99} required value={pen.v} onChange={(e) => setPen({ ...pen, v: e.target.value })} placeholder={p.visitante.nombre.slice(0, 6)} />
                <button className="btn-pri !py-1.5 text-xs" disabled={guardarPenales.isPending}>Guardar penales</button>
              </form>
            ) : <span>Empate: falta registrar los penales</span>}
          </div>
        )}
        {p.w_ganador_id && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-center text-sm font-semibold text-amber-300">
            <span>Ganado por W: {(p.w_ganador_id === p.local.id ? p.local : p.visitante).nombre} (el rival no se presentó)</span>
            {esAdmin && <button className="btn !py-1.5 text-xs bg-white/10 text-white hover:bg-white/20" disabled={porW.isPending} onClick={() => confirm('¿Quitar la W? El partido vuelve a quedar programado.') && porW.mutate(null)}>Quitar W</button>}
          </div>
        )}
        <div className="mt-2 text-center text-xs text-slate-400">
          {p.categoria && <b>{p.categoria} · </b>}<b>{p.fase_nombre}{p.grupo && ` · Grupo ${p.grupo}`} · </b>{fmtFecha(p.fecha)} {p.hora ?? ''} {p.cancha && `· ${p.cancha}`} {p.jornada && `· ${p.jornada}`}
        </div>
        <div className="mt-3 text-center text-sm font-semibold tracking-widest text-emerald-400">{etiquetaPeriodo}</div>
        {(() => {
          const saca = p.saque_inicial_id === p.local.id ? p.local : p.saque_inicial_id === p.visitante.id ? p.visitante : null
          const otro = saca ? (saca.id === p.local.id ? p.visitante : p.local) : null
          if (!saca && !(puedeOperar && !fin)) return null
          return (
            <div className="mt-2 rounded-xl bg-white/5 p-2 text-center text-sm">
              {saca && otro && (
                <p>⚽ Saque inicial: <b>{saca.nombre}</b> · Saca en el 2º tiempo: <b className={p.periodo >= 2 && enJuego ? 'text-emerald-400' : ''}>{otro.nombre}</b></p>
              )}
              {puedeOperar && !fin && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <span className="text-xs text-slate-400">{saca ? 'Cambiar saque inicial:' : 'Saque inicial:'}</span>
                  {[p.local, p.visitante].map((e) => (
                    <button key={e.id} className={clsx('btn !py-1.5 text-xs', saca?.id === e.id ? 'btn-pri' : 'bg-white/10 text-white hover:bg-white/20')} disabled={pendiente} onClick={() => marcarSaque.mutate(saca?.id === e.id ? null : e.id)}>
                      {e.nombre}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })()}
        <div className={clsx('text-center font-mono text-7xl font-extrabold tabular-nums sm:text-8xl', p.corriendo ? 'text-emerald-400' : sinTiempo && enJuego ? 'text-red-500' : 'text-white')}>
          {fmtTiempo(restante)}
        </div>

        {p.descanso && enJuego && (
          <div className="mt-3 rounded-xl bg-amber-400/15 p-3 text-center ring-1 ring-amber-400/40">
            <div className="text-xs font-bold tracking-widest text-amber-300">DESCANSO</div>
            <div className="font-mono text-5xl font-extrabold tabular-nums text-amber-300">{fmtTiempo(descansoRest ?? 0)}</div>
            <div className="text-xs text-amber-200/80">
              {(descansoRest ?? 0) <= 0 ? 'Descanso terminado: inicia el siguiente tiempo' : 'Los equipos cambian de mitad de campo'}
            </div>
          </div>
        )}
        {p.tiempo_muerto && (
          <div className="mt-3 rounded-xl bg-sky-400/15 p-3 text-center ring-1 ring-sky-400/40">
            <div className="text-xs font-bold tracking-widest text-sky-300">
              ⏱ TIEMPO MUERTO · {(p.tiempo_muerto.equipo_id === p.local.id ? p.local : p.visitante).nombre}
            </div>
            <div className="font-mono text-5xl font-extrabold tabular-nums text-sky-300">{fmtTiempo(tmRest ?? 0)}</div>
            <div className="text-xs text-sky-200/80">
              {(tmRest ?? 0) <= 0 ? 'Tiempo muerto terminado: reanuda el juego' : 'El cronómetro está detenido'}
            </div>
            {puedeOperar && (
              <button className="btn mt-2 bg-white/10 text-white hover:bg-white/20" onClick={() => accion.mutate({ ruta: 'tiempo-muerto/terminar' })}>
                Terminar tiempo muerto
              </button>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {puedeOperar && p.estado === 'programado' && (
            <button className="btn btn-pri !px-8 !py-3 !text-lg" disabled={pendiente || faltanNumeros} onClick={() => accion.mutate({ ruta: 'iniciar' })}><Play size={22} /> Iniciar partido</button>
          )}
          {puedeOperar && enJuego && p.corriendo && (
            <button className="btn btn-del !px-8 !py-3 !text-lg" disabled={pendiente} onClick={() => accion.mutate({ ruta: 'pausar' })}><Pause size={22} /> Parar</button>
          )}
          {puedeOperar && enJuego && !p.corriendo && !sinTiempo && (
            <button className="btn btn-pri !px-8 !py-3 !text-lg" disabled={pendiente} onClick={() => accion.mutate({ ruta: 'iniciar' })}><Play size={22} /> Reanudar</button>
          )}
          {puedeOperar && enJuego && !p.corriendo && !ultimoTiempo && sinTiempo && !p.descanso && (
            <button className="btn bg-white/10 text-white hover:bg-white/20" disabled={pendiente} onClick={() => accion.mutate({ ruta: 'descanso' })}>Iniciar descanso</button>
          )}
          {puedeOperar && enJuego && !p.corriendo && !ultimoTiempo && (
            <button className={clsx('btn !py-3', sinTiempo ? 'btn-pri !px-6 !text-lg' : 'bg-white/10 text-white hover:bg-white/20')} disabled={pendiente}
              onClick={() => (sinTiempo || confirm('Aún queda tiempo en este periodo. ¿Pasar al siguiente tiempo?')) && accion.mutate({ ruta: 'siguiente-tiempo' })}>
              <SkipForward size={18} /> Pasar al {p.periodo + 1}º tiempo
            </button>
          )}
          {puedeOperar && enJuego && !p.corriendo && (
            <button className="btn bg-white/10 text-white hover:bg-white/20" onClick={ajustar}><Timer size={16} /> Ajustar tiempo</button>
          )}
          {puedeOperar && enJuego && (
            <button className={clsx('btn', sinTiempo && ultimoTiempo ? 'btn-pri !px-6 !py-3 !text-lg' : 'bg-white/10 text-white hover:bg-white/20')} disabled={pendiente}
              onClick={() => confirm('¿Finalizar el partido? El resultado se sumará a la tabla de posiciones.') && accion.mutate({ ruta: 'finalizar' })}>
              <Flag size={16} /> Finalizar partido
            </button>
          )}
          {fin && esAdmin && !p.w_ganador_id && (
            <button className="btn bg-white/10 text-white hover:bg-white/20" onClick={() => accion.mutate({ ruta: 'reabrir' })}><RotateCcw size={16} /> Reabrir para corregir</button>
          )}
          {p.estado !== 'programado' && (
            <Link to={`/partidos/${p.id}/acta`} target="_blank" className="btn bg-white/10 text-white hover:bg-white/20"><Printer size={16} /> Acta</Link>
          )}
        </div>
        {!puedeOperar && <p className="mt-3 text-center text-sm text-slate-400">Vista de solo lectura.</p>}
        {puedeOperar && p.estado === 'programado' && (faltanNumeros
          ? <p className="mt-3 text-center text-sm font-semibold text-amber-300">Falta el número de juego de {sinNumero.length} jugador{sinNumero.length > 1 ? 'es' : ''}: escríbelo en el recuadro amarillo junto a cada nombre. Desmarca (Editar planilla) a quien no vaya a jugar.</p>
          : <p className="mt-3 text-center text-sm text-slate-400">Revisa la planilla y pulsa <b>Iniciar partido</b>. Los goles, tarjetas y faltas se habilitan al iniciar.</p>)}
      </div>

      {/* Jugadores con tarjetas sin pagar: se informa en el siguiente partido y no pueden jugar hasta que se paguen */}
      {(() => {
        const bloq = [p.local, p.visitante].flatMap((l) => l.jugadores.filter((j) => j.tarjetas_pendientes).map((j) => ({ l, j })))
        if (!bloq.length || fin) return null
        return (
          <div className="rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-red-300" role="alert">
            <b>Jugadores con tarjetas pendientes de pago — no pueden jugar este partido:</b>
            <ul className="mt-1 list-disc pl-5">
              {bloq.map(({ l, j }) => {
                const t = j.tarjetas_pendientes!
                return <li key={j.id}><b>{etq(j.numero, j.nombre)}</b> ({l.nombre}): {textoTarjetas(t)} · debe {fmtMoneda(t.valor)}</li>
              })}
            </ul>
            <p className="mt-1 text-xs">Quedan habilitados cuando el administrador marque la tarjeta como pagada.</p>
          </div>
        )
      })()}

      {/* Planillas */}
      <div className="grid gap-4 lg:grid-cols-2">
        {[p.local, p.visitante].map((l) => (
          <PanelEquipo
            key={l.id} p={p} lado={l} activo={enJuego && puedeOperar} lectura={!puedeOperar}
            onEvento={registrar}
            onConvocar={(pjId, v) => convocar.mutate({ pjId, v })}
            onNumero={(pjId, n) => numerar.mutate({ pjId, n })}
            onNombre={(pjId, nombre) => renombrar.mutate({ pjId, nombre })}
            onAgregar={(d) => {
              if (off.sinConexion || off.cola.length) return toast.error('Para agregar un jugador nuevo necesitas conexión. Sin señal solo puedes convocar a los ya inscritos.')
              agregar.mutate(d)
            }}
          />
        ))}
      </div>

      {esAdmin && !fin && p.eventos.length === 0 && (
        <div className="card">
          <h3 className="mb-1 text-lg font-bold">Ganado por W</h3>
          <p className="mb-2 text-sm text-slate-500">Si un equipo no se presenta, elige al que gana:</p>
          <div className="flex flex-wrap gap-2">
            {[p.local, p.visitante].map((e) => (
              <button key={e.id} className="btn btn-sec !py-2.5 sm:!py-1.5" disabled={porW.isPending || off.sinConexion}
                onClick={() => confirm(`¿Declarar ganador por W a ${e.nombre}? El partido queda finalizado.`) && porW.mutate(e.id)}>
                Gana {e.nombre}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Comentarios del juez: van al acta final */}
      {(puedeOperar || p.comentarios) && (
        <div className="card">
          <h3 className="mb-1 text-lg font-bold">Comentarios del juez</h3>
          {puedeOperar ? (
            <>
              <textarea className="input min-h-[90px]" maxLength={3000} placeholder="Incidencias, observaciones del partido… (aparecen en el acta)"
                value={comentario ?? p.comentarios} onChange={(e) => setComentario(e.target.value)} />
              <div className="mt-2 flex items-center gap-3">
                <button className="btn btn-pri" disabled={comentario === null || comentario.trim() === p.comentarios || guardarComentario.isPending}
                  onClick={() => guardarComentario.mutate(comentario ?? '')}>Guardar comentarios</button>
                <span className="text-xs text-slate-500">Se imprimen en el acta final.</span>
              </div>
            </>
          ) : <p className="whitespace-pre-wrap text-sm">{p.comentarios}</p>}
        </div>
      )}

      {/* Eventos */}
      <div className="card">
        <h3 className="mb-2 text-lg font-bold">Eventos del partido</h3>
        {p.eventos.length === 0 && <p className="py-3 text-center text-sm text-slate-500">Todavía no hay eventos.</p>}
        <div className="divide-y divide-slate-100">
          {[...p.eventos].reverse().map((ev) => {
            const equipo = ev.equipo_id === p.local.id ? p.local.nombre : p.visitante.nombre
            return (
              <div key={ev.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="w-20 shrink-0 font-mono text-slate-500">{ev.periodo}T {fmtTiempo(ev.segundo)}{ev.accion && <span title="Guardado en el teléfono, pendiente de enviar"> ⏳</span>}</span>
                <span className="font-medium sm:w-56">{EVENTO[ev.tipo].icono} {EVENTO[ev.tipo].nombre}{ev.motivo && <span className="ml-1 text-xs font-normal text-slate-500">({MOTIVO[ev.motivo]})</span>}</span>
                <span className="order-3 basis-full sm:order-none sm:basis-auto sm:flex-1">{ev.nombre ? `${etq(ev.numero, ev.nombre)}` : '(equipo)'} <span className="text-slate-400">— {equipo}</span></span>
                {!fin && puedeOperar && (
                  <button title="Eliminar evento" className="order-2 ml-auto flex h-10 w-10 items-center justify-center rounded text-red-500 hover:bg-red-50 sm:order-none sm:h-8 sm:w-8"
                    onClick={() => confirm(ev.motivo
                      ? `Esta azul es automática (${MOTIVO[ev.motivo]}). Se quitará también ${ev.motivo === 'doble_amarilla' ? 'la 2.ª amarilla' : 'la 5.ª falta'} que la originó. ¿Continuar?`
                      : '¿Eliminar este evento?') && deshacer.mutate(ev)}><X size={16} /></button>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

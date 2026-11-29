import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ClipboardList, Lock, Trophy } from 'lucide-react'
import clsx from 'clsx'
import { api, fmtFecha, fmtMoneda } from '../api/client'
import type { Equipo, Estadisticas, FilaTabla, JugadorPendiente, PartidoResumen } from '../types'
import { partidoOrdinal } from '../texto'

/** Inicio del delegado: todo lo relacionado con SU equipo en una sola pantalla. */
export default function MiEquipoPage() {
  const [selId, setSelId] = useState<number | null>(null)
  const { data: equipos = [], isLoading } = useQuery({
    queryKey: ['equipos'],
    queryFn: async () => (await api.get<Equipo[]>('/equipos')).data,
  })
  const mios = equipos.filter((e) => e.es_propio)
  const actualId = selId ?? mios[0]?.id ?? null
  const mini = mios.find((e) => e.id === actualId)

  const { data: pendientes = [] } = useQuery({
    queryKey: ['tarjetas-pendientes'],
    queryFn: async () => (await api.get<JugadorPendiente[]>('/tarjetas/pendientes')).data,
  })
  const { data: eq } = useQuery({
    queryKey: ['equipo', actualId],
    queryFn: async () => (await api.get<Equipo>(`/equipos/${actualId}`)).data,
    enabled: actualId !== null,
  })
  const { data: partidos = [] } = useQuery({
    queryKey: ['partidos'],
    queryFn: async () => (await api.get<PartidoResumen[]>('/partidos')).data,
    refetchInterval: 10000,
  })
  const catId = mini?.categoria_id
  const { data: tabla = [] } = useQuery({
    queryKey: ['tabla', String(catId ?? '')],
    queryFn: async () => (await api.get<FilaTabla[]>('/tabla', { params: catId ? { categoria_id: catId } : {} })).data,
    enabled: catId !== undefined,
  })
  const { data: stats } = useQuery({
    queryKey: ['estadisticas', String(catId ?? '')],
    queryFn: async () => (await api.get<Estadisticas>('/estadisticas', { params: catId ? { categoria_id: catId } : {} })).data,
    enabled: catId !== undefined,
  })

  if (isLoading) return <p className="text-slate-500">Cargando…</p>
  if (!mini || actualId === null) {
    return (
      <div className="card py-10 text-center text-slate-500">
        Todavía no tienes ningún equipo asignado. Pídele al administrador que te asigne tu equipo.
      </div>
    )
  }

  const mios_p = partidos.filter((p) => p.local_id === actualId || p.visitante_id === actualId)
  const proximo =
    mios_p.find((p) => p.estado === 'en_juego') ??
    mios_p.filter((p) => p.estado === 'programado').sort((a, b) => (a.fecha + (a.hora ?? '')).localeCompare(b.fecha + (b.hora ?? '')))[0]
  const jugados = mios_p.filter((p) => p.estado === 'finalizado').sort((a, b) => b.fecha.localeCompare(a.fecha))
  // La tabla es por grupo: la posición se cuenta entre los equipos de su mismo grupo.
  const grupoMio = tabla.find((f) => f.equipo_id === actualId)?.grupo ?? null
  const tablaGrupo = tabla.filter((f) => (f.grupo ?? null) === grupoMio)
  const pos = tablaGrupo.findIndex((f) => f.equipo_id === actualId)
  const fila = pos >= 0 ? tablaGrupo[pos] : undefined
  const miValla = stats?.valla.find((v) => v.equipo_id === actualId)
  const jugadores = eq?.jugadores ?? []
  const goles = new Map((stats?.goleadores ?? []).map((g) => [g.jugador_id, g.goles]))
  const tarjetas = new Map((stats?.tarjetas ?? []).map((t) => [t.jugador_id, t]))
  const minimo = eq?.min_jugadores ?? 0
  const cierre = eq?.cierre_planilla_partido ?? 1

  const rival = (p: PartidoResumen) => (p.local_id === actualId ? p.visitante : p.local)
  const resultado = (p: PartidoResumen) => {
    const a = p.local_id === actualId ? p.goles_local : p.goles_visitante
    const b = p.local_id === actualId ? p.goles_visitante : p.goles_local
    return { a, b, r: a > b ? 'G' : a < b ? 'P' : 'E' }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-extrabold">{mini.nombre}</h2>
        <p className="text-sm text-slate-500">
          <span className="mr-2 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{mini.categoria ?? 'Sin categoría'}{mini.grupo && ` · Grupo ${mini.grupo}`}</span>
          Delegado: {eq?.delegado || mini.delegado || '—'}
        </p>
      </div>

      {mios.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {mios.map((e) => (
            <button key={e.id} onClick={() => setSelId(e.id)}
              className={clsx('btn !py-2', e.id === actualId ? 'btn-pri' : 'btn-sec')}>
              {e.nombre}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {/* Posición */}
        <div className="card">
          <h3 className="mb-2 flex items-center gap-2 font-bold"><Trophy size={16} /> Posición en la tabla</h3>
          {fila ? (
            <>
              <div className="text-4xl font-extrabold text-emerald-700">{pos + 1}º <span className="text-base font-semibold text-slate-400">de {tablaGrupo.length}{grupoMio && ` · Grupo ${grupoMio}`}</span></div>
              <div className="mt-2 grid grid-cols-5 gap-1 text-center text-xs">
                {[['Pts', fila.pts], ['PJ', fila.pj], ['GF', fila.gf], ['GC', fila.gc], ['DG', fila.dg]].map(([k, v]) => (
                  <div key={k} className="rounded bg-slate-50 py-1"><div className="text-slate-400">{k}</div><div className="text-base font-bold">{v}</div></div>
                ))}
              </div>
              {miValla && <p className="mt-2 text-xs text-slate-500">Valla (desde {stats?.reglas.fase_valla}): {miValla.gc} goles en {miValla.pj} partido(s) · prom. {miValla.promedio.toFixed(2)}</p>}
            </>
          ) : <p className="text-sm text-slate-500">Aún no hay partidos finalizados.</p>}
          <Link to="/tabla" className="mt-2 inline-block py-1 text-sm font-medium text-emerald-700 underline">Ver tabla completa</Link>
        </div>

        {/* Tarjetas sin pagar */}
        {pendientes.filter((x) => x.equipo_id === actualId).length > 0 && (
          <div className="card border-red-300 bg-red-50 md:col-span-3">
            <h3 className="mb-2 font-bold text-red-800">Jugadores con tarjetas pendientes de pago</h3>
            <p className="mb-2 text-sm text-red-900">No podrán jugar hasta que el administrador marque el pago.</p>
            <ul className="space-y-1 text-sm">
              {pendientes.filter((x) => x.equipo_id === actualId).map((x) => (
                <li key={x.jugador_id}><b>#{x.numero} {x.nombre}</b>: {[x.amarillas && `${x.amarillas} amarilla${x.amarillas > 1 ? 's' : ''}`, x.azules && `${x.azules} azul${x.azules > 1 ? 'es' : ''}`].filter(Boolean).join(' y ')} · debe {fmtMoneda(x.valor)}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Planilla */}
        <div className="card">
          <h3 className="mb-2 flex items-center gap-2 font-bold"><ClipboardList size={16} /> Mi planilla</h3>
          {!eq && <p className="py-6 text-sm text-slate-400">Cargando…</p>}
          {eq && <div className="text-4xl font-extrabold">{jugadores.length}<span className="text-base font-semibold text-slate-400">/{eq.max_jugadores ?? 12} jugadores</span></div>}
          {eq && <p className="mt-1 flex items-center gap-1 text-sm text-slate-600">
            {eq?.planilla_cerrada ? <><Lock size={14} /> Cerrada: tu equipo ya inició su {partidoOrdinal(cierre)}.</> : cierre > 0 ? `Abierta: se cierra cuando tu equipo inicie su ${partidoOrdinal(cierre)}.` : 'Abierta: no se cierra automáticamente.'}
          </p>}
          {eq && minimo > 0 && jugadores.length < minimo && <p className="mt-1 text-sm font-semibold text-amber-700">Faltan {minimo - jugadores.length} jugadores para el mínimo ({minimo}).</p>}
          {eq && <Link to={`/equipos?equipo=${actualId}`} className="btn btn-sec mt-3">{eq.planilla_cerrada ? 'Ver planilla' : 'Inscribir / editar jugadores'}</Link>}
        </div>

        {/* Próximo partido */}
        <div className="card">
          <h3 className="mb-2 flex items-center gap-2 font-bold"><CalendarDays size={16} /> {proximo?.estado === 'en_juego' ? 'Partido en juego' : 'Próximo partido'}</h3>
          {proximo ? (
            <>
              <div className="text-lg font-bold">{mini.nombre} <span className="text-slate-400">vs</span> {rival(proximo)}</div>
              <p className="text-sm text-slate-500">
                {proximo.fase_nombre} · {fmtFecha(proximo.fecha)} {proximo.hora ?? ''}{proximo.cancha && ` · ${proximo.cancha}`}
              </p>
              {proximo.estado === 'en_juego' && <p className="text-sm font-semibold text-emerald-700">● {proximo.goles_local} - {proximo.goles_visitante} · {proximo.periodo}º tiempo</p>}
              <Link to={`/partidos/${proximo.id}`} className="btn btn-pri mt-3">{proximo.estado === 'en_juego' ? 'Ver en vivo' : 'Ver partido'}</Link>
            </>
          ) : <p className="text-sm text-slate-500">No hay partidos programados por ahora.</p>}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Resultados */}
        <div className="card">
          <h3 className="mb-2 font-bold">Mis resultados</h3>
          {jugados.length === 0 && <p className="py-3 text-sm text-slate-500">Todavía no has jugado.</p>}
          <div className="divide-y divide-slate-100">
            {jugados.map((p) => {
              const { a, b, r } = resultado(p)
              return (
                <Link key={p.id} to={`/partidos/${p.id}`} className="flex items-center gap-3 py-2 hover:bg-slate-50">
                  <span className={clsx('flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white', r === 'G' ? 'bg-emerald-600' : r === 'P' ? 'bg-red-500' : 'bg-slate-400')}>{r}</span>
                  <span className="flex-1 text-sm">vs <b>{rival(p)}</b><span className="block text-xs text-slate-400">{p.fase_nombre} · {fmtFecha(p.fecha)}</span></span>
                  <span className="text-lg font-extrabold tabular-nums">{a} - {b}</span>
                </Link>
              )
            })}
          </div>
        </div>

        {/* Plantel */}
        <div className="card">
          <h3 className="mb-2 font-bold">Mi plantel</h3>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr><th className="w-10 p-1.5 text-center">N°</th><th className="p-1.5">Jugador</th><th className="p-1.5 text-center">⚽</th><th className="p-1.5 text-center">🟨</th><th className="p-1.5 text-center">🟦</th><th className="p-1.5 text-center">🟥</th></tr>
            </thead>
            <tbody>
              {jugadores.map((j) => {
                const t = tarjetas.get(j.id)
                return (
                  <tr key={j.id} className="border-t border-slate-100">
                    <td className="p-1.5 text-center font-bold text-emerald-700">{j.numero}</td>
                    <td className="p-1.5">{j.nombre}</td>
                    <td className="p-1.5 text-center">{goles.get(j.id) || ''}</td>
                    <td className="p-1.5 text-center">{t?.amarillas || ''}</td>
                    <td className="p-1.5 text-center">{t?.azules || ''}</td>
                    <td className="p-1.5 text-center">{t?.rojas || ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {jugadores.length === 0 && <p className="py-3 text-center text-sm text-slate-500">Aún no has inscrito jugadores.</p>}
        </div>
      </div>
    </div>
  )
}

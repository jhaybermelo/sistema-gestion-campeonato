import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CalendarPlus, Pencil, Trophy, X } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha } from '../api/client'
import { useAuth } from '../auth'
import { useFiltroUrl } from '../filtroUrl'
import Compartir from '../components/Compartir'
import ReprogramarPartido, { type PartidoReprogramable } from '../components/ReprogramarPartido'
import { hoy } from '../components/FormAbono'
import type { CrucesCategoria, LadoCruce } from '../types'

type Cruce = CrucesCategoria['rondas'][number]['cruces'][number]

/** Crea el partido de un cruce con los dos equipos que hoy le corresponden (solo administrador). */
function ProgramarCruce({ fase, titulo, cruce, onClose }: { fase: string; titulo: string; cruce: Cruce; onClose: () => void }) {
  const qc = useQueryClient()
  const [fecha, setFecha] = useState(hoy())
  const [hora, setHora] = useState('')
  const [cancha, setCancha] = useState('')
  const [jornada, setJornada] = useState(cruce.nombre)
  const provisional = !cruce.local.confirmado || !cruce.visitante.confirmado
  const crear = useMutation({
    mutationFn: async () => (await api.post('/partidos', { local_id: cruce.local.equipo_id, visitante_id: cruce.visitante.equipo_id, fecha, hora: hora || null, cancha, jornada, fase })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cruces'] })
      qc.invalidateQueries({ queryKey: ['partidos'] })
      toast.success(`${cruce.nombre} programado para el ${fmtFecha(fecha)}${hora ? ` a las ${hora}` : ''}`)
      onClose()
    },
    onError: errorToast,
  })
  return (
    <div className="fixed inset-0 z-30 flex overflow-y-auto bg-black/50 p-3 sm:p-4" onClick={onClose}>
      <div className="card m-auto w-full max-w-md" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Programar cruce">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold">Programar {titulo.toLowerCase()}</h2>
          <button onClick={onClose} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded hover:bg-slate-100"><X size={18} /></button>
        </div>
        <p className="mb-2 text-sm text-slate-600"><b>{cruce.local.equipo}</b> vs <b>{cruce.visitante.equipo}</b></p>
        {provisional && (
          <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 ring-1 ring-amber-300">
            Este cruce todavía es provisional: depende de partidos que no han terminado. El partido se crea con estos equipos y, si luego cambian, no se actualiza solo (se puede eliminar desde Partidos y crear de nuevo).
          </p>
        )}
        <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); if (fecha) crear.mutate() }}>
          <label className="block"><span className="lbl">Día</span><input type="date" className="input" value={fecha} onChange={(e) => setFecha(e.target.value)} autoFocus /></label>
          <label className="block"><span className="lbl">Hora (opcional)</span><input type="time" className="input" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
          <label className="block"><span className="lbl">Cancha (opcional)</span><input className="input" value={cancha} onChange={(e) => setCancha(e.target.value)} /></label>
          <label className="block"><span className="lbl">Jornada</span><input className="input" value={jornada} onChange={(e) => setJornada(e.target.value)} /></label>
          <div className="col-span-2 mt-1 flex justify-end gap-2">
            <button type="button" className="btn btn-sec" onClick={onClose}>Cancelar</button>
            <button type="submit" className="btn btn-pri" disabled={!fecha || crear.isPending}>Programar partido</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function Lado({ l }: { l: LadoCruce }) {
  return (
    <div className={clsx('flex items-center gap-2 px-3 py-2', l.gano && 'bg-emerald-50')}>
      <div className="min-w-0 flex-1">
        <div className={clsx('break-words font-semibold', !l.equipo && 'text-slate-400', l.equipo && !l.confirmado && 'text-slate-700')}>
          {l.equipo ?? l.origen}
        </div>
        {l.equipo && (
          <div className="text-[11px] text-slate-500">
            {l.origen}
            {!l.confirmado && <span className="text-amber-700"> · {l.empate ? 'empate por definir' : 'provisional'}</span>}
            {l.jugando && <span className="font-bold text-red-600"> · jugando ahora</span>}
          </div>
        )}
      </div>
      {l.goles !== null && <span className="text-xl font-extrabold tabular-nums">{l.goles}</span>}
    </div>
  )
}

/** Cómo van quedando los cruces: se actualiza solo y cuenta los marcadores de los partidos en juego. */
export default function CrucesPage() {
  const { user, esAdmin } = useAuth()
  const [programar, setProgramar] = useState<{ fase: string; titulo: string; cruce: Cruce } | null>(null)
  const [reprogramar, setReprogramar] = useState<PartidoReprogramable | null>(null)
  const [cat, setCat] = useFiltroUrl('cat')
  const { data, isLoading, isError } = useQuery({
    queryKey: ['cruces'],
    queryFn: async () => (await api.get<CrucesCategoria[]>(user ? '/cruces' : '/publico/cruces')).data,
    refetchInterval: 5000,
  })
  const visibles = (data ?? []).filter((c) => !cat || String(c.categoria_id) === cat)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Cruces</h2>
        <div className="flex flex-wrap gap-2">
          <select className="input !w-auto" aria-label="Categoría" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas las categorías</option>
            {(data ?? []).map((c) => <option key={c.categoria_id} value={c.categoria_id}>{c.categoria}</option>)}
          </select>
          <Compartir />
        </div>
      </div>
      <p className="text-sm text-slate-500">Así quedarían los cruces en este momento. Se actualiza solo y cuenta los marcadores de los partidos en juego.</p>
      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {isError && !data && <p className="text-red-600">No se pudieron cargar los cruces.</p>}

      {visibles.map((c) => (
        <section key={c.categoria_id} className="card space-y-3" aria-label={c.categoria}>
          <h3 className="text-lg font-bold">{c.categoria}</h3>
          {c.en_vivo.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm text-white">
              <span className="rounded bg-red-600 px-1.5 text-[11px] font-bold">EN VIVO · {p.periodo}º T</span>
              <span className="min-w-0 flex-1">{p.local} <b className="tabular-nums">{p.goles_local} - {p.goles_visitante}</b> {p.visitante}</span>
              {user && <Link to={`/partidos/${p.id}`} className="text-xs underline">Ver partido</Link>}
            </div>
          ))}
          {c.campeon && <div className="flex items-center gap-2 rounded-lg bg-amber-100 px-3 py-2 font-bold text-amber-900"><Trophy size={18} /> Campeón: {c.campeon}</div>}
          {c.rondas.length === 0 && <p className="text-sm text-slate-500">Esta categoría no tiene cruces definidos (se arman con 2 o 4 grupos).</p>}
          <div className="grid gap-4 lg:grid-cols-3">
            {c.rondas.map((r) => (
              <div key={r.fase} className="flex flex-col gap-3">
                <h4 className="text-sm font-bold uppercase tracking-wide text-emerald-700">{r.titulo}</h4>
                <div className="flex flex-1 flex-col justify-around gap-3">
                  {r.cruces.map((x) => (
                    <div key={x.nombre} className={clsx('overflow-hidden rounded-xl ring-1', x.partido?.estado === 'en_juego' ? 'ring-2 ring-red-500' : 'ring-slate-200')}>
                      <div className="flex items-center justify-between gap-2 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                        <span>{x.nombre}</span>
                        <span>
                          {!x.partido ? '' : x.partido.estado === 'en_juego' ? `EN VIVO · ${x.partido.periodo}º T` : x.partido.estado === 'finalizado' ? (x.empate ? 'Empate: por definir' : 'Finalizado') : `${fmtFecha(x.partido.fecha)} ${x.partido.hora ?? ''}`}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100"><Lado l={x.local} /><Lado l={x.visitante} /></div>
                      {user && x.partido && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 px-3 py-1.5 text-xs">
                          <Link to={`/partidos/${x.partido.id}`} className="font-semibold text-emerald-700 underline">Abrir partido</Link>
                          {x.partido.cancha && <span className="text-slate-500">{x.partido.cancha}</span>}
                          {esAdmin && x.partido.estado === 'programado' && (
                            <button className="inline-flex items-center gap-1 font-semibold text-slate-700 underline" onClick={() => setReprogramar({ id: x.partido!.id, local: x.local.equipo!, visitante: x.visitante.equipo!, fecha: x.partido!.fecha, hora: x.partido!.hora, cancha: x.partido!.cancha, jornada: x.partido!.jornada, fase: x.partido!.fase })}>
                              <Pencil size={12} /> Reprogramar
                            </button>
                          )}
                        </div>
                      )}
                      {esAdmin && !x.partido && x.local.equipo_id && x.visitante.equipo_id && (
                        <div className="border-t border-slate-100 px-3 py-1.5">
                          <button className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 underline" onClick={() => setProgramar({ fase: r.fase, titulo: x.nombre, cruce: x })}>
                            <CalendarPlus size={13} /> Programar este cruce
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {user && r.sueltos.map((s) => (
                  <div key={s.id} className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 ring-1 ring-amber-300">
                    Partido creado que ya no coincide con ningún cruce: <b>{s.local}</b> vs <b>{s.visitante}</b> ({fmtFecha(s.fecha)}).{' '}
                    <Link to={`/partidos/${s.id}`} className="font-semibold underline">Abrir</Link>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      ))}
      {programar && <ProgramarCruce {...programar} onClose={() => setProgramar(null)} />}
      {reprogramar && <ReprogramarPartido p={reprogramar} onClose={() => setReprogramar(null)} />}
    </div>
  )
}

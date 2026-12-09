import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CalendarClock, CalendarDays, CalendarPlus, FileDown } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha } from '../api/client'
import { useCategorias } from '../api/hooks'
import { useAuth } from '../auth'
import ReprogramarPartido, { type PartidoReprogramable } from '../components/ReprogramarPartido'
import type { CruceDerrotero, Derrotero, PartidoResumen } from '../types'
import { useFiltroUrl } from '../filtroUrl'

type Seleccion = { local_id: number; visitante_id: number; local: string; visitante: string; jornada: string; orden: number }
const clave = (c: { local_id: number; visitante_id: number }) => `${c.local_id}-${c.visitante_id}`

/** Suma minutos a una hora "HH:MM". */
function sumarMin(hora: string, min: number): string {
  const [h, m] = hora.split(':').map(Number)
  const t = (h * 60 + m + min) % (24 * 60)
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

function Estado({ c }: { c: CruceDerrotero }) {
  const p = c.partido
  if (!p) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Pendiente</span>
  if (p.estado === 'finalizado') {
    // El partido pudo crearse con local y visitante invertidos respecto al derrotero.
    const [gl, gv] = p.local_id === c.local_id ? [p.goles_local, p.goles_visitante] : [p.goles_visitante, p.goles_local]
    return <Link to={`/partidos/${p.id}`} className="rounded-lg bg-slate-900 px-2 py-0.5 text-sm font-bold tabular-nums text-white">{gl} - {gv}</Link>
  }
  return (
    <Link to={`/partidos/${p.id}`} className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold', p.estado === 'en_juego' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800')}>
      {p.estado === 'en_juego' ? '● En juego' : `${fmtFecha(p.fecha)}${p.hora ? ` ${p.hora}` : ''}${p.cancha ? ` · ${p.cancha}` : ''}`}
    </Link>
  )
}

export default function DerroteroPage() {
  const qc = useQueryClient()
  const { esAdmin } = useAuth()
  const { data: categorias = [] } = useCategorias()
  const [cat, setCat] = useFiltroUrl('cat')
  useEffect(() => {
    if (categorias.length && !categorias.some((c) => String(c.id) === cat)) setCat(String(categorias[0].id))
  }, [cat, categorias, setCat])
  const { data, isLoading } = useQuery({
    queryKey: ['derrotero', cat],
    queryFn: async () => (await api.get<Derrotero>(`/derrotero/${cat}`)).data,
    enabled: !!cat,
  })
  const { data: partidos = [] } = useQuery({
    queryKey: ['partidos'],
    queryFn: async () => (await api.get<PartidoResumen[]>('/partidos')).data,
  })

  const [equipo, setEquipo] = useState('')
  const [sel, setSel] = useState<Record<string, Seleccion>>({})
  const [fecha, setFecha] = useState(new Date().toLocaleDateString('en-CA'))
  const [hora, setHora] = useState('')
  const [intervalo, setIntervalo] = useState(60)
  const [cancha, setCancha] = useState('')
  const [reprogramar, setReprogramar] = useState<PartidoReprogramable | null>(null)
  useEffect(() => { setSel({}); setEquipo('') }, [cat])

  const elegidos = Object.values(sel).sort((a, b) => a.orden - b.orden)
  const horaDe = (i: number) => (hora ? sumarMin(hora, i * intervalo) : null)

  const programar = useMutation({
    mutationFn: async () =>
      (await api.post<{ creados: number }>('/derrotero/programar', {
        partidos: elegidos.map((s, i) => ({
          local_id: s.local_id, visitante_id: s.visitante_id, fecha, hora: horaDe(i), cancha, jornada: s.jornada, fase: 'grupos',
        })),
      })).data,
    onSuccess: (r) => {
      setSel({})
      qc.invalidateQueries({ queryKey: ['derrotero'] })
      qc.invalidateQueries({ queryKey: ['partidos'] })
      toast.success(`${r.creados} partido${r.creados > 1 ? 's' : ''} programado${r.creados > 1 ? 's' : ''} el ${fmtFecha(fecha)}`)
    },
    onError: errorToast,
  })

  // Avisos: un equipo dos veces el mismo día (en lo escogido o con un partido que ya tenía esa fecha).
  const avisos: string[] = []
  const cuenta = new Map<string, number>()
  for (const s of elegidos) for (const n of [s.local, s.visitante]) cuenta.set(n, (cuenta.get(n) ?? 0) + 1)
  for (const [n, k] of cuenta) if (k > 1) avisos.push(`${n} quedaría con ${k} partidos ese día`)
  for (const s of elegidos) {
    for (const [id, n] of [[s.local_id, s.local], [s.visitante_id, s.visitante]] as const) {
      if (partidos.some((p) => p.fecha === fecha && (p.local_id === id || p.visitante_id === id)) && !avisos.some((a) => a.startsWith(`${n} ya`)))
        avisos.push(`${n} ya tiene un partido programado el ${fmtFecha(fecha)}`)
    }
  }

  const alternar = (c: CruceDerrotero, numero: number, orden: number) => {
    const k = clave(c)
    setSel((s) => {
      const n = { ...s }
      if (n[k]) delete n[k]
      else n[k] = { local_id: c.local_id, visitante_id: c.visitante_id, local: c.local, visitante: c.visitante, jornada: `Fecha ${numero}`, orden }
      return n
    })
  }

  const eqId = Number(equipo) || null
  const grupos = (data?.grupos ?? []).filter((g) => !eqId || g.equipos.some((e) => e.id === eqId))

  return (
    <div className={clsx('space-y-4', esAdmin && elegidos.length > 0 && 'pb-64 sm:pb-48')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Derrotero</h2>
        <div className="flex flex-wrap gap-2">
          {cat && (
            <Link to={`/derrotero/${cat}/reporte${equipo ? `?equipo=${equipo}` : ''}`} target="_blank" className="btn btn-sec">
              <FileDown size={16} /> Reporte PDF
            </Link>
          )}
          <Link to="/programacion/reporte" target="_blank" className="btn btn-sec">
            <CalendarDays size={16} /> Programación PDF
          </Link>
          <select className="input !w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.num_grupos > 1 ? ` (${c.num_grupos} grupos)` : ''}</option>)}
          </select>
          <select className="input !w-auto" value={equipo} onChange={(e) => setEquipo(e.target.value)}>
            <option value="">Todos los equipos</option>
            {(data?.grupos ?? []).flatMap((g) => g.equipos.map((e) => (
              <option key={e.id} value={e.id}>{e.nombre}{g.grupo ? ` · Grupo ${g.grupo}` : ''}</option>
            )))}
          </select>
        </div>
      </div>
      <p className="text-sm text-slate-600">
        Fase de grupos: todos contra todos dentro de cada grupo, repartido en fechas.
        {esAdmin && ' Marca los cruces que se juegan el mismo día, escoge la fecha abajo y pulsa Programar.'}
      </p>

      {!categorias.length && <div className="card py-8 text-center text-slate-500">Primero crea una categoría y registra sus equipos.</div>}
      {isLoading && <p className="text-slate-500">Cargando…</p>}

      {grupos.map((g, gi) => {
        const pendientesEq = eqId
          ? g.fechas.flatMap((f) => f.cruces).filter((c) => !c.partido && (c.local_id === eqId || c.visitante_id === eqId))
            .map((c) => (c.local_id === eqId ? c.visitante : c.local))
          : []
        return (
          <div key={g.grupo ?? 'unico'} className="card space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-lg font-bold">{g.grupo ? `Grupo ${g.grupo}` : data?.categoria}</h3>
              <span className="text-sm text-slate-500">{g.programados} de {g.total} partidos programados</span>
              <div className="h-2 min-w-[100px] flex-1 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-emerald-500" style={{ width: `${g.total ? (100 * g.programados) / g.total : 0}%` }} />
              </div>
            </div>
            {g.equipos.length < 2 && <p className="text-sm text-slate-500">Se necesitan al menos 2 equipos en el grupo.</p>}
            {eqId && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                {pendientesEq.length
                  ? <>Le falta jugar contra: <b>{pendientesEq.join(', ')}</b></>
                  : 'Ya tiene programados todos sus partidos del grupo.'}
              </p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {g.fechas.map((f) => {
                const cruces = f.cruces.filter((c) => !eqId || c.local_id === eqId || c.visitante_id === eqId)
                if (eqId && !cruces.length) return null
                const pend = cruces.filter((c) => !c.partido)
                const todas = pend.length > 0 && pend.every((c) => sel[clave(c)])
                return (
                  <div key={f.numero} className="rounded-xl border border-slate-200 p-3">
                    <div className="mb-2 flex items-center gap-2">
                      {esAdmin && pend.length > 0 && (
                        <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={todas} title="Marcar toda la fecha"
                          onChange={() => setSel((s) => {
                            const n = { ...s }
                            pend.forEach((c) => {
                              const orden = gi * 10000 + f.numero * 100 + f.cruces.indexOf(c)
                              if (todas) delete n[clave(c)]
                              else n[clave(c)] = { local_id: c.local_id, visitante_id: c.visitante_id, local: c.local, visitante: c.visitante, jornada: `Fecha ${f.numero}`, orden }
                            })
                            return n
                          })} />
                      )}
                      <b>Fecha {f.numero}</b>
                      {f.descansa && (!eqId || f.descansa_id === eqId) && <span className="ml-auto text-xs text-slate-500">Descansa: {f.descansa}</span>}
                    </div>
                    <ul className="space-y-1">
                      {cruces.map((c) => (
                        <li key={clave(c)} className={clsx('flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 text-sm', sel[clave(c)] ? 'bg-emerald-50 ring-1 ring-emerald-300' : 'bg-slate-50')}>
                          <label className="flex min-w-0 flex-1 items-center gap-2">
                            {esAdmin && !c.partido && (
                              <input type="checkbox" className="h-5 w-5 shrink-0 accent-emerald-600" checked={!!sel[clave(c)]}
                                onChange={() => alternar(c, f.numero, gi * 10000 + f.numero * 100 + f.cruces.indexOf(c))} />
                            )}
                            <span className={clsx('truncate', c.local_id === eqId && 'font-bold')}>{c.local}</span>
                            <span className="text-slate-400">vs</span>
                            <span className={clsx('truncate', c.visitante_id === eqId && 'font-bold')}>{c.visitante}</span>
                          </label>
                          <Estado c={c} />
                          {esAdmin && c.partido?.estado === 'programado' && (() => {
                            const p = c.partido
                            const [loc, vis] = p.local_id === c.local_id ? [c.local, c.visitante] : [c.visitante, c.local]
                            return (
                              <button type="button" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200" title="Reprogramar" aria-label={`Reprogramar ${loc} vs ${vis}`}
                                onClick={() => setReprogramar({ id: p.id, local: loc, visitante: vis, fecha: p.fecha, hora: p.hora, cancha: p.cancha, jornada: p.jornada, fase: 'grupos' })}>
                                <CalendarClock size={16} />
                              </button>
                            )
                          })()}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}

      {reprogramar && <ReprogramarPartido p={reprogramar} onClose={() => setReprogramar(null)} />}

      {esAdmin && elegidos.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 p-3 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto max-w-6xl space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="block"><span className="lbl">Día</span><input type="date" className="input" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
              <label className="block"><span className="lbl">Hora del 1.er partido</span><input type="time" className="input" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
              <label className="block"><span className="lbl">Minutos entre partidos</span><input type="number" min={0} max={600} className="input" value={intervalo} disabled={!hora} onChange={(e) => setIntervalo(Math.max(0, Number(e.target.value) || 0))} /></label>
              <label className="block"><span className="lbl">Cancha (opcional)</span><input className="input" value={cancha} onChange={(e) => setCancha(e.target.value)} /></label>
            </div>
            <ol className="max-h-24 overflow-y-auto text-xs text-slate-600">
              {elegidos.map((s, i) => (
                <li key={clave(s)}>{horaDe(i) && <b>{horaDe(i)} · </b>}{s.local} vs {s.visitante} <span className="text-slate-400">({s.jornada})</span></li>
              ))}
            </ol>
            {avisos.map((a) => <p key={a} className="flex items-center gap-1 text-xs font-semibold text-amber-700"><AlertTriangle size={14} /> {a}</p>)}
            <div className="flex justify-end gap-2">
              <button className="btn btn-sec" onClick={() => setSel({})}>Quitar selección</button>
              <button className="btn btn-pri" disabled={!fecha || programar.isPending} onClick={() => programar.mutate()}>
                <CalendarPlus size={18} /> Programar {elegidos.length} partido{elegidos.length > 1 ? 's' : ''} {fecha ? `el ${fmtFecha(fecha)}` : ''}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

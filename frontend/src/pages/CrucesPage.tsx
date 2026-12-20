import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Trophy } from 'lucide-react'
import clsx from 'clsx'
import { api, fmtFecha } from '../api/client'
import { useAuth } from '../auth'
import { useFiltroUrl } from '../filtroUrl'
import Compartir from '../components/Compartir'
import type { CrucesCategoria, LadoCruce } from '../types'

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
  const { user } = useAuth()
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
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

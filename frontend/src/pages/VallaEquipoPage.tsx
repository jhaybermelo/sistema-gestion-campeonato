import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Printer } from 'lucide-react'
import clsx from 'clsx'
import { api, fmtFecha } from '../api/client'
import { useAuth } from '../auth'
import type { GolesEnContra } from '../types'
import Compartir from '../components/Compartir'

/** A qué partidos corresponden los goles en contra de un equipo en la valla menos vencida. */
export default function VallaEquipoPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const volver = useNavigate()
  const { data, isLoading, isError } = useQuery({
    queryKey: ['valla-equipo', id, !!user],
    queryFn: async () => (await api.get<GolesEnContra>(user ? `/estadisticas/valla/${id}` : `/publico/estadisticas/valla/${id}`)).data,
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button className="btn btn-sec" onClick={() => (window.history.length > 1 ? volver(-1) : volver('/estadisticas'))}><ArrowLeft size={16} /> Valla</button>
        <button className="btn btn-sec" onClick={() => window.print()}><Printer size={16} /> Imprimir</button>
        <Compartir />
      </div>
      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {isError && <div className="card py-10 text-center text-slate-500">No se encontró el equipo. <Link to="/estadisticas" className="underline">Volver</Link></div>}
      {data && (
        <div className="card">
          <h2 className="text-xl font-bold">🧤 {data.equipo}</h2>
          <p className="text-sm text-slate-500">
            {data.categoria && `${data.categoria} · `}<b className="text-emerald-700">{data.gc} gol{data.gc === 1 ? '' : 'es'} en contra</b> en {data.pj} partido{data.pj === 1 ? '' : 's'} · promedio <b>{data.promedio.toFixed(2)}</b>
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr><th className="p-2">Día</th><th className="p-2">Rival</th><th className="hidden p-2 sm:table-cell">Fase</th><th className="p-2 text-center">Marcador</th><th className="p-2 text-center">En contra</th></tr>
              </thead>
              <tbody>
                {data.partidos.map((p) => (
                  <tr key={p.partido_id} className="border-t border-slate-100">
                    <td className="p-2 whitespace-nowrap">{fmtFecha(p.fecha)}{p.hora && <span className="text-xs text-slate-400"> {p.hora}</span>}</td>
                    <td className="p-2 font-medium">{p.rival}<div className="text-xs font-normal text-slate-500 sm:hidden">{p.fase_nombre}</div></td>
                    <td className="hidden p-2 text-slate-500 sm:table-cell">{p.fase_nombre}</td>
                    <td className="p-2 text-center font-semibold tabular-nums">{p.a_favor} - {p.en_contra}</td>
                    <td className={clsx('p-2 text-center text-base font-extrabold', p.en_contra === 0 ? 'text-emerald-700' : 'text-red-600')}>{p.en_contra}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.partidos.length === 0 && <p className="py-6 text-center text-slate-500">Todavía no ha jugado partidos.</p>}
          <p className="mt-2 text-xs text-slate-400">El marcador va primero con los goles de {data.equipo}. Cuentan todos sus partidos finalizados (no los ganados por W).</p>
        </div>
      )}
    </div>
  )
}

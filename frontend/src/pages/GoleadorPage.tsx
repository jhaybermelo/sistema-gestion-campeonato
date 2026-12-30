import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Printer } from 'lucide-react'
import { api, fmtFecha, fmtTiempo } from '../api/client'
import { useAuth } from '../auth'
import type { GolesJugador } from '../types'
import Compartir from '../components/Compartir'

/** De dónde salen los goles de un goleador: día, rival, fase y minuto de cada uno. */
export default function GoleadorPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const volver = useNavigate()
  const { data, isLoading, isError } = useQuery({
    queryKey: ['goles-jugador', id, !!user],
    queryFn: async () => (await api.get<GolesJugador>(user ? `/estadisticas/goleador/${id}` : `/publico/estadisticas/goleador/${id}`)).data,
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button className="btn btn-sec" onClick={() => (window.history.length > 1 ? volver(-1) : volver('/estadisticas'))}><ArrowLeft size={16} /> Goleadores</button>
        <button className="btn btn-sec" onClick={() => window.print()}><Printer size={16} /> Imprimir</button>
        <Compartir />
      </div>
      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {isError && <div className="card py-10 text-center text-slate-500">No se encontró al jugador. <Link to="/estadisticas" className="underline">Volver a goleadores</Link></div>}
      {data && (
        <div className="card">
          <h2 className="text-xl font-bold">⚽ {data.nombre}</h2>
          <p className="text-sm text-slate-500">
            {data.equipo}{data.categoria && ` · ${data.categoria}`} · <b className="text-emerald-700">{data.total} gol{data.total === 1 ? '' : 'es'}</b> (cuenta desde: {data.desde})
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr><th className="p-2">#</th><th className="p-2">Día</th><th className="p-2">Rival</th><th className="hidden p-2 sm:table-cell">Fase</th><th className="p-2 text-center">Minuto</th><th className="p-2 text-center">Marcador</th></tr>
              </thead>
              <tbody>
                {data.goles.map((g, i) => (
                  <tr key={g.evento_id} className="border-t border-slate-100">
                    <td className="p-2 text-slate-400">{i + 1}</td>
                    <td className="p-2 whitespace-nowrap">{fmtFecha(g.fecha)}{g.hora && <span className="text-xs text-slate-400"> {g.hora}</span>}</td>
                    <td className="p-2 font-medium">{g.rival}<div className="text-xs font-normal text-slate-500 sm:hidden">{g.fase_nombre}</div></td>
                    <td className="hidden p-2 text-slate-500 sm:table-cell">{g.fase_nombre}</td>
                    <td className="p-2 text-center whitespace-nowrap">{g.periodo}T {fmtTiempo(g.segundo)}</td>
                    <td className="p-2 text-center font-semibold tabular-nums">{g.marcador}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.goles.length === 0 && <p className="py-6 text-center text-slate-500">Sin goles en esta fase.</p>}
          <p className="mt-2 text-xs text-slate-400">El marcador es el resultado final del partido (primero los goles de su equipo).</p>
        </div>
      )}
    </div>
  )
}

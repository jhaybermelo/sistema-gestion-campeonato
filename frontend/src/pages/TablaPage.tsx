import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp } from 'lucide-react'
import toast from 'react-hot-toast'
import { api, errorToast } from '../api/client'
import { useCategorias } from '../api/hooks'
import { useAuth } from '../auth'
import type { FilaTabla } from '../types'
import { useFiltroUrl } from '../filtroUrl'
import Compartir from '../components/Compartir'
import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'

// En móvil se ocultan PG, PE y PP para que el equipo y los puntos siempre se vean.
const num = 'px-1.5 py-2 text-center sm:px-2'
const extra = `${num} hidden sm:table-cell`

function Tabla({ filas }: { filas: FilaTabla[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className={num}>#</th><th className="px-1.5 py-2 text-left sm:px-2">Equipo</th>
            <th className={num}>PJ</th><th className={extra}>PG</th><th className={extra}>PE</th><th className={extra}>PP</th>
            <th className={num}>GF</th><th className={num}>GC</th><th className={num}>DG</th><th className={num}>Pts</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r, i) => (
            <tr key={r.equipo_id} className="border-t border-slate-100">
              <td className={`${num} font-bold text-slate-400`}>{i + 1}</td>
              <td className="px-1.5 py-2 font-semibold sm:px-2">
                {r.equipo}
                {r.desempate && <div className={`text-[11px] font-normal ${r.empate_sin_resolver ? 'text-amber-700' : 'text-slate-400'}`}>Desempate: {r.desempate}</div>}
              </td>
              <td className={num}>{r.pj}</td><td className={extra}>{r.pg}</td><td className={extra}>{r.pe}</td><td className={extra}>{r.pp}</td>
              <td className={num}>{r.gf}</td><td className={num}>{r.gc}</td>
              <td className={num}>{r.dg > 0 ? `+${r.dg}` : r.dg}</td>
              <td className={`${num} text-base font-extrabold text-emerald-700`}>{r.pts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Solo administrador: registra el resultado del sorteo cuando equipos empatan en todos los criterios. */
function Sorteo({ filas }: { filas: FilaTabla[] }) {
  const qc = useQueryClient()
  const empatados = filas.filter((f) => f.empate_sin_resolver)
  const porPuntos = [...new Set(empatados.map((f) => f.pts))]
  const [orden, setOrden] = useState<Record<number, number[]>>({})
  const guardar = useMutation({
    mutationFn: async (ids: number[]) => (await api.put('/tabla/sorteo', { equipo_ids: ids })).data,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tabla'] }); toast.success('Sorteo registrado') },
    onError: errorToast,
  })
  if (!porPuntos.length) return null
  return (
    <div className="mt-3 space-y-3">
      {porPuntos.map((pts) => {
        const eq = empatados.filter((f) => f.pts === pts)
        const ids = orden[pts] ?? eq.map((f) => f.equipo_id)
        const mover = (i: number, d: number) => { const n = [...ids]; [n[i], n[i + d]] = [n[i + d], n[i]]; setOrden({ ...orden, [pts]: n }) }
        return (
          <div key={pts} className="rounded-xl bg-amber-50 p-3 ring-1 ring-amber-300">
            <b className="text-sm text-amber-900">Empate sin resolver ({pts} pts): {eq.length === 2 ? 'sorteo por lanzamiento de moneda' : 'sorteo por balotas'}</b>
            <p className="text-xs text-amber-800">Empatan en todos los criterios. Ordénalos según el resultado del sorteo (el de arriba queda mejor ubicado).</p>
            <ol className="mt-2 space-y-1">
              {ids.map((id, i) => (
                <li key={id} className="flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-sm">
                  <span className="w-5 font-bold text-slate-400">{i + 1}</span>
                  <span className="flex-1 font-semibold">{eq.find((f) => f.equipo_id === id)?.equipo}</span>
                  <button type="button" aria-label="Subir" className="btn btn-sec !p-2" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp size={16} /></button>
                  <button type="button" aria-label="Bajar" className="btn btn-sec !p-2" disabled={i === ids.length - 1} onClick={() => mover(i, 1)}><ArrowDown size={16} /></button>
                </li>
              ))}
            </ol>
            <button className="btn btn-pri mt-2" disabled={guardar.isPending} onClick={() => guardar.mutate(ids)}>Guardar resultado del sorteo</button>
          </div>
        )
      })}
    </div>
  )
}

export default function TablaPage() {
  const { esDelegado, esAdmin, user } = useAuth()
  const [cat, setCat] = useFiltroUrl('cat')
  const { data: categorias = [] } = useCategorias()
  // Un delegado ve una categoría concreta (la tabla mezclando categorías no tiene sentido).
  useEffect(() => {
    if (esDelegado && categorias.length && !categorias.some((c) => String(c.id) === cat)) setCat(String(categorias[0].id))
  }, [esDelegado, cat, categorias, setCat])
  const { data = [] } = useQuery({
    queryKey: ['tabla', cat],
    queryFn: async () => (await api.get<FilaTabla[]>(user ? '/tabla' : '/publico/tabla', { params: cat ? { categoria_id: cat } : {} })).data,
    enabled: !esDelegado || !!cat,
  })

  // Una tabla por cada grupo de cada categoría (si la categoría no tiene grupos, una sola).
  const secciones: { clave: string; categoria: string | null; grupo: string | null; filas: FilaTabla[] }[] = []
  for (const f of data) {
    const clave = `${f.categoria_id ?? 'x'}|${f.grupo ?? ''}`
    let s = secciones.find((x) => x.clave === clave)
    if (!s) { s = { clave, categoria: f.categoria, grupo: f.grupo, filas: [] }; secciones.push(s) }
    s.filas.push(f)
  }
  const verCategoria = !cat // con "Todas las categorías" cada tabla indica a cuál pertenece

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Tabla de posiciones</h2>
        <div className="flex flex-wrap gap-2">
        <select className="input !w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          {!esDelegado && <option value="">Todas las categorías</option>}
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.num_grupos > 1 ? ` (${c.num_grupos} grupos)` : ''}</option>)}
        </select>
        {esAdmin && <Link to={`/tabla/reporte${cat ? `?cat=${cat}` : ''}`} target="_blank" className="btn btn-sec"><FileText size={16} /> Reporte PDF</Link>}
        <Compartir />
        </div>
      </div>

      {secciones.length === 0 && <div className="card py-8 text-center text-slate-500">Registra equipos para ver la tabla.</div>}
      {secciones.map((s) => (
        <div key={s.clave} className="card">
          {(s.grupo || verCategoria) && (
            <h3 className="mb-2 text-lg font-bold">
              {verCategoria && s.categoria && <span className="mr-2 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{s.categoria}</span>}
              {s.grupo ? `Grupo ${s.grupo}` : !s.categoria ? 'Sin categoría' : ''}
            </h3>
          )}
          <Tabla filas={s.filas} />
          {esAdmin && <Sorteo filas={s.filas} />}
        </div>
      ))}
      <p className="text-xs text-slate-500">
        Solo cuentan los partidos finalizados de la fase de grupos, dentro de cada grupo. Desempate (reglamento 3.4): entre dos equipos, enfrentamiento directo, diferencia de goles, goles a favor, menos goles en contra, partidos ganados y sorteo;
        entre tres o más, lo mismo sin el enfrentamiento directo (sorteo por balotas).
        En pantalla ancha se muestran también PG, PE y PP.
      </p>
    </div>
  )
}

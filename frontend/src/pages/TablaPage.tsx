import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { useCategorias } from '../api/hooks'
import { useAuth } from '../auth'
import type { FilaTabla } from '../types'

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
              <td className="px-1.5 py-2 font-semibold sm:px-2">{r.equipo}</td>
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

export default function TablaPage() {
  const { esDelegado } = useAuth()
  const [cat, setCat] = useState('')
  const { data: categorias = [] } = useCategorias()
  // Un delegado ve una categoría concreta (la tabla mezclando categorías no tiene sentido).
  useEffect(() => {
    if (esDelegado && !cat && categorias.length) setCat(String(categorias[0].id))
  }, [esDelegado, cat, categorias])
  const { data = [] } = useQuery({
    queryKey: ['tabla', cat],
    queryFn: async () => (await api.get<FilaTabla[]>('/tabla', { params: cat ? { categoria_id: cat } : {} })).data,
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
        <select className="input !w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          {!esDelegado && <option value="">Todas las categorías</option>}
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.num_grupos > 1 ? ` (${c.num_grupos} grupos)` : ''}</option>)}
        </select>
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
        </div>
      ))}
      <p className="text-xs text-slate-500">
        Solo cuentan los partidos finalizados de la fase de grupos, dentro de cada grupo. Desempate: diferencia de gol, luego goles a favor.
        En pantalla ancha se muestran también PG, PE y PP.
      </p>
    </div>
  )
}

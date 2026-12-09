import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { api, fmtFecha } from '../api/client'
import { useCategorias } from '../api/hooks'
import { Encabezado } from '../components/ProgramacionDias'
import { useFiltroUrl } from '../filtroUrl'
import type { Config, FilaTabla } from '../types'

/** Tabla de posiciones para imprimir o guardar en PDF (administrador): una por cada grupo de cada categoría. */
export default function TablaReportePage() {
  const [cat, setCat] = useFiltroUrl('cat')
  const { data: categorias = [] } = useCategorias()
  const { data: filas, isError } = useQuery({
    queryKey: ['tabla', cat],
    queryFn: async () => (await api.get<FilaTabla[]>('/tabla', { params: cat ? { categoria_id: cat } : {} })).data,
  })
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  if (isError) return <p className="p-6 text-red-600">No se pudo cargar el reporte.</p>
  if (!filas) return <p className="p-6">Cargando reporte…</p>

  const secciones = new Map<string, FilaTabla[]>()
  for (const f of filas) {
    const clave = `${f.categoria_id ?? 'x'}|${f.grupo ?? ''}`
    secciones.set(clave, [...(secciones.get(clave) ?? []), f])
  }
  const titulo = cfg?.encabezado_derrotero?.trim() || cfg?.nombre || 'Campeonato'
  const catNombre = categorias.find((x) => String(x.id) === cat)?.nombre
  const c = 'border border-black px-1 py-1 text-center'

  return (
    <div className="mx-auto max-w-4xl bg-white p-4 text-black sm:p-6">
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-100 p-3 print:hidden">
        <div>
          <label className="lbl" htmlFor="rt-cat">Categoría</label>
          <select id="rt-cat" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas</option>
            {categorias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </div>
        <button className="btn btn-pri ml-auto" onClick={() => window.print()}><Printer size={16} /> Imprimir / Guardar PDF</button>
      </div>

      <Encabezado titulo={titulo} subtitulo={`Tabla de posiciones${catNombre ? ` · ${catNombre}` : ''}`} />
      {secciones.size === 0 && <p className="py-10 text-center text-slate-500">No hay equipos para mostrar.</p>}
      {[...secciones].map(([clave, s]) => (
        <section key={clave} className="mb-4 break-inside-avoid">
          <h2 className="mb-1 text-sm font-extrabold uppercase">{[s[0].categoria ?? 'Sin categoría', s[0].grupo && `Grupo ${s[0].grupo}`].filter(Boolean).join(' · ')}</h2>
          <table className="w-full border-collapse border-2 border-black text-xs sm:text-sm">
            <thead>
              <tr className="font-extrabold uppercase">
                <th className={c}>#</th><th className={`${c} !text-left`}>Equipo</th>
                {['PJ', 'PG', 'PE', 'PP', 'GF', 'GC', 'DG', 'Pts'].map((h) => <th key={h} className={c}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {s.map((r, i) => (
                <tr key={r.equipo_id}>
                  <td className={c}>{i + 1}</td>
                  <td className={`${c} break-words !text-left font-semibold`}>
                    {r.equipo}{r.desempate && <span className="block text-[10px] font-normal text-slate-600">Desempate: {r.desempate}</span>}
                  </td>
                  <td className={c}>{r.pj}</td><td className={c}>{r.pg}</td><td className={c}>{r.pe}</td><td className={c}>{r.pp}</td>
                  <td className={c}>{r.gf}</td><td className={c}>{r.gc}</td><td className={c}>{r.dg > 0 ? `+${r.dg}` : r.dg}</td>
                  <td className={`${c} font-extrabold`}>{r.pts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <p className="mt-2 text-xs text-slate-600">Solo cuentan los partidos finalizados de la fase de grupos · Generado el {fmtFecha(new Date().toLocaleDateString('en-CA'))}</p>
    </div>
  )
}

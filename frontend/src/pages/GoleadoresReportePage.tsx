import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { api, fmtFecha } from '../api/client'
import { useCategorias } from '../api/hooks'
import { Encabezado } from '../components/ProgramacionDias'
import { useFiltroUrl } from '../filtroUrl'
import type { Config, Estadisticas } from '../types'

/** Goleadores y valla menos vencida para imprimir o guardar en PDF (administrador). Con «Todas» sale una
 *  clasificación por categoría: mezclar categorías en un mismo ranking no tiene sentido. */
export default function GoleadoresReportePage() {
  const [cat, setCat] = useFiltroUrl('cat')
  const { data: categorias = [] } = useCategorias()
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  const elegidas = categorias.filter((x) => !cat || String(x.id) === cat)
  const { data: bloques, isError } = useQuery({
    queryKey: ['estadisticas', 'reporte', elegidas.map((x) => x.id)],
    enabled: categorias.length > 0,
    queryFn: () => Promise.all(elegidas.map(async (x) => ({
      categoria: x,
      datos: (await api.get<Estadisticas>('/estadisticas', { params: { categoria_id: x.id } })).data,
    }))),
  })
  if (isError) return <p className="p-6 text-red-600">No se pudo cargar el reporte.</p>
  if (!bloques) return <p className="p-6">Cargando reporte…</p>

  const titulo = cfg?.encabezado_derrotero?.trim() || cfg?.nombre || 'Campeonato'
  const catNombre = categorias.find((x) => String(x.id) === cat)?.nombre
  const conDatos = bloques.filter((b) => b.datos.goleadores.length || b.datos.valla.length)
  const c = 'border border-black px-1.5 py-1 text-center'

  return (
    <div className="mx-auto max-w-4xl bg-white p-4 text-black sm:p-6">
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-100 p-3 print:hidden">
        <div>
          <label className="lbl" htmlFor="rg-cat">Categoría</label>
          <select id="rg-cat" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas</option>
            {categorias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </div>
        <button className="btn btn-pri ml-auto" onClick={() => window.print()}><Printer size={16} /> Imprimir / Guardar PDF</button>
      </div>

      <Encabezado titulo={titulo} subtitulo={`Goleadores y valla menos vencida${catNombre ? ` · ${catNombre}` : ''}`} />
      {conDatos.length === 0 && <p className="py-10 text-center text-slate-500">Aún no hay goles ni partidos finalizados.</p>}
      {conDatos.map(({ categoria, datos }) => (
        <section key={categoria.id} className="mb-5">
          <h2 className="mb-1 text-sm font-extrabold uppercase">{categoria.nombre} · Goleadores</h2>
          {datos.goleadores.length ? (
            <table className="mb-3 w-full border-collapse border-2 border-black text-xs sm:text-sm">
              <thead>
                <tr className="font-extrabold uppercase">
                  <th className={c}>#</th><th className={`${c} !text-left`}>Jugador</th><th className={`${c} !text-left`}>Equipo</th><th className={c}>Goles</th><th className={c}>PJ equipo</th>
                </tr>
              </thead>
              <tbody>
                {datos.goleadores.map((g) => (
                  <tr key={g.jugador_id} className="break-inside-avoid">
                    <td className={c}>{g.posicion}{g.empatado && '='}</td>
                    <td className={`${c} !text-left font-semibold`}>{g.nombre}</td>
                    <td className={`${c} !text-left`}>{g.equipo}</td>
                    <td className={`${c} font-extrabold`}>{g.goles}</td>
                    <td className={c}>{g.pj}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="mb-3 text-xs text-slate-600">Sin goles todavía.</p>}

          {datos.valla.length === 0 && <p className="text-xs text-slate-600">Valla menos vencida: participan los equipos que lleguen a {datos.reglas.fase_valla}; aún no hay equipos en esa fase.</p>}
          {datos.valla.length > 0 && (
            <div className="break-inside-avoid">
              <h3 className="mb-1 text-xs font-extrabold uppercase">{categoria.nombre} · Valla menos vencida</h3>
              <table className="w-full border-collapse border-2 border-black text-xs sm:text-sm">
                <thead>
                  <tr className="font-extrabold uppercase">
                    <th className={c}>#</th><th className={`${c} !text-left`}>Equipo</th><th className={c}>Goles recibidos</th><th className={c}>PJ</th><th className={c}>Promedio</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.valla.map((v, i) => (
                    <tr key={v.equipo_id}>
                      <td className={c}>{i + 1}</td><td className={`${c} !text-left font-semibold`}>{v.equipo}</td>
                      <td className={c}>{v.gc}</td><td className={c}>{v.pj}</td><td className={`${c} font-extrabold`}>{v.promedio.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      <p className="mt-2 text-xs text-slate-600">
        Goleadores desde: {bloques[0]?.datos.reglas.fase_goleador} · Valla: equipos de {bloques[0]?.datos.reglas.fase_valla} en adelante, con todos sus partidos · Generado el {fmtFecha(new Date().toLocaleDateString('en-CA'))}
      </p>
    </div>
  )
}

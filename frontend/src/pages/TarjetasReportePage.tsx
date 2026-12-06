import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { api, fmtFecha, fmtMoneda } from '../api/client'
import { useCategorias } from '../api/hooks'
import { Encabezado } from '../components/ProgramacionDias'
import type { Config, TarjetaFila } from '../types'

type Estado = 'pendientes' | 'pagadas' | 'todas'
const TITULO: Record<Estado, string> = { pendientes: 'pendientes de pago', pagadas: 'pagadas', todas: 'todas' }

/** Reporte de tarjetas por jugador para imprimir/guardar en PDF o descargar en JSON (solo administradores). */
export default function TarjetasReportePage() {
  const [params, setParams] = useSearchParams()
  const estado = (params.get('estado') as Estado) || 'pendientes'
  const cat = params.get('cat') ?? ''
  const q = (params.get('q') ?? '').trim().toLowerCase()
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); n.set(k, v); setParams(n, { replace: true }) }

  const { data: filas, isError } = useQuery({
    queryKey: ['tarjetas', cat, estado],
    queryFn: async () => (await api.get<TarjetaFila[]>('/tarjetas', { params: { estado, ...(cat ? { categoria_id: cat } : {}) } })).data,
  })
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  const { data: categorias = [] } = useCategorias()
  if (isError) return <p className="p-6 text-red-600">No se pudo cargar el reporte.</p>
  if (!filas) return <p className="p-6">Cargando reporte…</p>

  const visibles = filas.filter((f) => !q || f.nombre.toLowerCase().includes(q) || f.equipo.toLowerCase().includes(q) || String(f.numero) === q)
  const porJugador = new Map<number, { nombre: string; numero: number | null; equipo: string; categoria: string | null; filas: TarjetaFila[] }>()
  for (const f of visibles) {
    const g = porJugador.get(f.jugador_id) ?? { nombre: f.nombre, numero: f.numero, equipo: f.equipo, categoria: f.categoria, filas: [] }
    g.filas.push(f)
    porJugador.set(f.jugador_id, g)
  }
  const jugadores = [...porJugador.values()]
    .sort((a, b) => a.equipo.localeCompare(b.equipo) || (a.numero ?? 9999) - (b.numero ?? 9999) || a.nombre.localeCompare(b.nombre))
    .map((g) => {
      const n = (t: string) => g.filas.filter((f) => f.tipo === t).length
      const debe = g.filas.filter((f) => !f.pagada).reduce((s, f) => s + f.valor, 0)
      return { ...g, amarillas: n('amarilla'), azules: n('azul'), rojas: n('roja'), total: g.filas.reduce((s, f) => s + f.valor, 0), debe }
    })
  const totalDebe = jugadores.reduce((s, j) => s + j.debe, 0)
  const totalPagado = jugadores.reduce((s, j) => s + j.total - j.debe, 0)
  const titulo = cfg?.encabezado_derrotero?.trim() || cfg?.nombre || 'Campeonato'
  const catNombre = categorias.find((c) => String(c.id) === cat)?.nombre

  const descargar = () => {
    const datos = {
      campeonato: titulo, tipo: 'tarjetas', estado, categoria: catNombre ?? 'Todas',
      total_por_cobrar: totalDebe, total_cobrado: totalPagado,
      jugadores: jugadores.map((j) => ({
        jugador: j.nombre, numero: j.numero, equipo: j.equipo, categoria: j.categoria ?? '',
        amarillas: j.amarillas, azules: j.azules, rojas: j.rojas, valor_total: j.total, debe: j.debe,
        al_dia: j.debe === 0,
        tarjetas: j.filas.map((f) => ({ fecha: f.fecha, tipo: f.tipo, rival: f.rival, valor: f.valor, pagada: f.pagada })),
      })),
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' }))
    a.download = `tarjetas-${estado}${catNombre ? `-${catNombre.toLowerCase().replace(/\s+/g, '-')}` : ''}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const c = 'border border-black px-1.5 py-1'

  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-black">
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-100 p-3 print:hidden">
        <div><label className="lbl">Categoría</label>
          <select className="input" value={cat} onChange={(e) => poner('cat', e.target.value)}>
            <option value="">Todas</option>
            {categorias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </div>
        <div><label className="lbl">Estado</label>
          <select className="input" value={estado} onChange={(e) => poner('estado', e.target.value)}>
            <option value="pendientes">Pendientes de pago</option>
            <option value="pagadas">Pagadas</option>
            <option value="todas">Todas</option>
          </select>
        </div>
        <button className="btn btn-sec ml-auto" disabled={!jugadores.length} onClick={descargar}><Download size={16} /> Descargar JSON</button>
        <button className="btn btn-pri" onClick={() => window.print()}><Printer size={16} /> Imprimir / Guardar PDF</button>
      </div>

      <Encabezado titulo={titulo} subtitulo={`Tarjetas ${TITULO[estado]}${catNombre ? ` · ${catNombre}` : ''}`} />
      {jugadores.length ? (
        <>
          <table className="w-full border-collapse border-2 border-black text-xs sm:text-sm">
            <thead>
              <tr className="font-extrabold uppercase">
                <th className={`${c} text-left`}>Jugador</th><th className={`${c} text-left`}>Equipo</th>
                <th className={c} title="Amarillas">🟨</th><th className={c} title="Azules">🟦</th><th className={c} title="Rojas">🟥</th>
                <th className={c}>Valor</th><th className={c}>Debe</th>
              </tr>
            </thead>
            <tbody>
              {jugadores.map((j, i) => (
                <tr key={i} className="break-inside-avoid">
                  <td className={`${c} font-semibold`}>{j.numero != null && `#${j.numero} `}{j.nombre}</td>
                  <td className={`${c} uppercase`}>{j.equipo}{j.categoria && <span className="block text-[10px] normal-case text-slate-600">{j.categoria}</span>}</td>
                  <td className={`${c} text-center`}>{j.amarillas || ''}</td>
                  <td className={`${c} text-center`}>{j.azules || ''}</td>
                  <td className={`${c} text-center`}>{j.rojas || ''}</td>
                  <td className={`${c} text-right`}>{j.total ? fmtMoneda(j.total) : '—'}</td>
                  <td className={`${c} text-right font-bold`}>{j.debe ? fmtMoneda(j.debe) : 'Al día'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-extrabold">
                <td className={c} colSpan={5}>Total · {jugadores.length} jugador{jugadores.length > 1 ? 'es' : ''}</td>
                <td className={`${c} text-right`}>{fmtMoneda(totalDebe + totalPagado)}</td>
                <td className={`${c} text-right`}>{fmtMoneda(totalDebe)}</td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-2 text-xs text-slate-600">Por cobrar: {fmtMoneda(totalDebe)} · Cobrado: {fmtMoneda(totalPagado)} · Generado el {fmtFecha(new Date().toLocaleDateString('en-CA'))}</p>
        </>
      ) : (
        <p className="py-10 text-center text-slate-500">No hay tarjetas con estos filtros.</p>
      )}
    </div>
  )
}

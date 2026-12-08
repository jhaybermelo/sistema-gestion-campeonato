import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { api, fmtFecha, fmtMoneda } from '../api/client'
import { Encabezado, fechaLarga } from '../components/ProgramacionDias'
import { METODO } from '../components/FormAbono'
import type { Caja, Config } from '../types'

/** Reporte de la caja para imprimir o guardar en PDF (administrador y ventas): resumen, detalle por día y fiados por cobrar. */
export default function CajaReportePage() {
  const [params, setParams] = useSearchParams()
  const desde = params.get('desde') ?? ''
  const hasta = params.get('hasta') ?? ''
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }

  const { data, isError } = useQuery({ queryKey: ['caja'], queryFn: async () => (await api.get<Caja>('/caja')).data })
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  if (isError) return <p className="p-6 text-red-600">No se pudo cargar el reporte.</p>
  if (!data) return <p className="p-6">Cargando reporte…</p>

  const dias = data.dias.filter((d) => (!desde || d.fecha >= desde) && (!hasta || d.fecha <= hasta)).sort((a, b) => a.fecha.localeCompare(b.fecha))
  const ventas = dias.reduce((s, d) => s + d.ventas, 0)
  const gastos = dias.reduce((s, d) => s + d.gastos, 0)
  const r = data.resumen
  const pendientes = data.fiados.filter((f) => !f.pagado)
  const titulo = cfg?.encabezado_derrotero?.trim() || cfg?.nombre || 'Campeonato'
  const rango = desde || hasta ? `${desde ? fmtFecha(desde) : 'inicio'} al ${hasta ? fmtFecha(hasta) : 'hoy'}` : 'todos los días'
  const c = 'border border-black px-1.5 py-1'

  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-black">
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-100 p-3 print:hidden">
        <div><label className="lbl" htmlFor="rc-desde">Desde</label><input id="rc-desde" className="input" type="date" value={desde} onChange={(e) => poner('desde', e.target.value)} /></div>
        <div><label className="lbl" htmlFor="rc-hasta">Hasta</label><input id="rc-hasta" className="input" type="date" value={hasta} onChange={(e) => poner('hasta', e.target.value)} /></div>
        <button className="btn btn-pri ml-auto" onClick={() => window.print()}><Printer size={16} /> Imprimir / Guardar PDF</button>
      </div>

      <Encabezado titulo={titulo} subtitulo={`Reporte de caja · ${rango}`} />

      <table className="mb-4 w-full border-collapse border-2 border-black text-sm">
        <thead><tr className="font-extrabold uppercase"><th className={`${c} text-left`} colSpan={2}>Resumen general a la fecha</th></tr></thead>
        <tbody>
          <tr><td className={c}>Inscripciones cobradas</td><td className={`${c} text-right`}>{fmtMoneda(r.inscripciones)}</td></tr>
          <tr><td className={c}>Puntos de venta (pagado)</td><td className={`${c} text-right`}>{fmtMoneda(r.puntos_venta)}</td></tr>
          <tr><td className={c}>Ventas</td><td className={`${c} text-right`}>{fmtMoneda(r.ventas)}</td></tr>
          <tr><td className={c}>Gastos</td><td className={`${c} text-right`}>− {fmtMoneda(r.gastos)}</td></tr>
          <tr className="font-extrabold"><td className={c}>Disponible (lo que va quedando)</td><td className={`${c} text-right`}>{fmtMoneda(r.disponible)}</td></tr>
          <tr><td className={c}>En efectivo</td><td className={`${c} text-right`}>{fmtMoneda(r.por_metodo.efectivo.disponible)}</td></tr>
          <tr><td className={c}>En Nequi</td><td className={`${c} text-right`}>{fmtMoneda(r.por_metodo.nequi.disponible)}</td></tr>
          {r.debemos_proveedores > 0 && <tr><td className={c}>Debemos a proveedores (aún no se ha restado)</td><td className={`${c} text-right`}>{fmtMoneda(r.debemos_proveedores)}</td></tr>}
          {r.fiados_por_cobrar > 0 && <tr><td className={c}>Fiados por cobrar (aún no cuentan)</td><td className={`${c} text-right`}>{fmtMoneda(r.fiados_por_cobrar)}</td></tr>}
        </tbody>
      </table>

      <h2 className="mb-1 text-sm font-extrabold uppercase">Detalle por día</h2>
      {dias.length ? (
        <table className="w-full border-collapse border-2 border-black text-xs sm:text-sm">
          <thead>
            <tr className="font-extrabold uppercase">
              <th className={`${c} text-left`}>Concepto</th><th className={c}>Medio</th><th className={c}>Ventas</th><th className={c}>Gastos</th>
            </tr>
          </thead>
          {dias.map((d) => (
            <tbody key={d.fecha} className="break-inside-avoid">
              <tr className="bg-slate-200 font-bold"><td className={c} colSpan={4}>{fechaLarga(d.fecha)}</td></tr>
              {d.movimientos.map((m) => {
                const pendiente = m.tipo === 'fiado' && !m.pagado
                const venta = m.tipo === 'venta' || m.cobro
                return (
                  <tr key={`${m.id}-${m.cobro}-${m.compra}`}>
                    <td className={c}>
                      {m.cobro ? 'Cobro de fiado' : m.tipo === 'fiado' ? 'Fiado' : ''}{m.tipo === 'fiado' ? ' · ' : ''}{m.concepto}{m.cantidad > 1 && m.valor_unitario > 0 && ` (${m.cantidad} × ${fmtMoneda(m.valor_unitario)})`}
                      {m.tipo === 'fiado' && <span className="block text-[10px] text-slate-600">a nombre de {m.persona}{m.cobro ? `, fiado del ${fmtFecha(m.fecha)}` : pendiente ? ' · por cobrar' : ' · pagado'}</span>}
                    </td>
                    <td className={`${c} text-center`}>{pendiente ? '—' : METODO[m.metodo]}</td>
                    <td className={`${c} text-right`}>{venta ? fmtMoneda(m.monto) : ''}</td>
                    <td className={`${c} text-right`}>{m.tipo === 'gasto' ? fmtMoneda(m.monto) : ''}</td>
                  </tr>
                )
              })}
              <tr className="font-bold">
                <td className={c} colSpan={2}>Del día: {fmtMoneda(d.neto)} · Acumulado: {fmtMoneda(d.acumulado)}</td>
                <td className={`${c} text-right`}>{fmtMoneda(d.ventas)}</td><td className={`${c} text-right`}>{fmtMoneda(d.gastos)}</td>
              </tr>
            </tbody>
          ))}
          <tfoot>
            <tr className="font-extrabold">
              <td className={c} colSpan={2}>Total del período · Neto {fmtMoneda(ventas - gastos)}</td>
              <td className={`${c} text-right`}>{fmtMoneda(ventas)}</td><td className={`${c} text-right`}>{fmtMoneda(gastos)}</td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <p className="py-6 text-center text-slate-500">No hay movimientos en este período.</p>
      )}

      {data.deudas.length > 0 && (
        <>
          <h2 className="mb-1 mt-4 text-sm font-extrabold uppercase">Deudas con proveedores</h2>
          <table className="w-full break-inside-avoid border-collapse border-2 border-black text-xs sm:text-sm">
            <thead><tr className="font-extrabold uppercase"><th className={`${c} text-left`}>Proveedor</th><th className={c}>Compra</th><th className={c}>Total</th><th className={c}>Abonado</th><th className={c}>Debemos</th></tr></thead>
            <tbody>
              {data.deudas.map((d) => (
                <tr key={d.id}><td className={`${c} font-semibold`}>{d.proveedor}</td><td className={`${c} text-center`}>{fmtFecha(d.fecha)}</td><td className={`${c} text-right`}>{fmtMoneda(d.total)}</td><td className={`${c} text-right`}>{fmtMoneda(d.abonado)}</td><td className={`${c} text-right font-bold`}>{fmtMoneda(d.saldo)}</td></tr>
              ))}
            </tbody>
            <tfoot><tr className="font-extrabold"><td className={c} colSpan={4}>Total que debemos</td><td className={`${c} text-right`}>{fmtMoneda(r.debemos_proveedores)}</td></tr></tfoot>
          </table>
        </>
      )}

      {pendientes.length > 0 && (
        <>
          <h2 className="mb-1 mt-4 text-sm font-extrabold uppercase">Fiados por cobrar</h2>
          <table className="w-full break-inside-avoid border-collapse border-2 border-black text-xs sm:text-sm">
            <thead><tr className="font-extrabold uppercase"><th className={`${c} text-left`}>A nombre de</th><th className={`${c} text-left`}>Concepto</th><th className={c}>Fecha</th><th className={c}>Valor</th></tr></thead>
            <tbody>
              {pendientes.map((f) => (
                <tr key={f.id}><td className={`${c} font-semibold`}>{f.persona}</td><td className={c}>{f.concepto}</td><td className={`${c} text-center`}>{fmtFecha(f.fecha)}</td><td className={`${c} text-right`}>{fmtMoneda(f.monto)}</td></tr>
              ))}
            </tbody>
            <tfoot><tr className="font-extrabold"><td className={c} colSpan={3}>Total por cobrar</td><td className={`${c} text-right`}>{fmtMoneda(r.fiados_por_cobrar)}</td></tr></tfoot>
          </table>
        </>
      )}
      <p className="mt-2 text-xs text-slate-600">Generado el {fmtFecha(new Date().toLocaleDateString('en-CA'))}</p>
    </div>
  )
}

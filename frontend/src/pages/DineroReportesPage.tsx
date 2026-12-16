import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { api, fmtFecha, fmtMoneda } from '../api/client'
import { METODO } from '../components/FormAbono'
import { useGastosFondo } from '../components/GastosFondo'
import { Encabezado } from '../components/ProgramacionDias'
import { useFiltroUrl } from '../filtroUrl'
import type { Compras, Config, GastosDeFondo, Inscripciones, PuntosVenta } from '../types'

/** Reportes de dinero para imprimir o guardar en PDF, uno por cada cosa (administrador y ventas). La caja menor va aparte. */

const C = 'border border-black px-1.5 py-1'
const N = `${C} text-right`
const TABLA = 'w-full border-collapse border-2 border-black text-xs sm:text-sm'

function Hoja({ subtitulo, children }: { subtitulo: string; children: React.ReactNode }) {
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  return (
    <div className="mx-auto max-w-4xl bg-white p-4 text-black sm:p-6">
      <div className="mb-4 flex justify-end rounded-lg bg-slate-100 p-3 print:hidden">
        <button className="btn btn-pri" onClick={() => window.print()}><Printer size={16} /> Imprimir / Guardar PDF</button>
      </div>
      <Encabezado titulo={cfg?.encabezado_derrotero?.trim() || cfg?.nombre || 'Campeonato'} subtitulo={subtitulo} />
      {children}
      <p className="mt-2 text-xs text-slate-600">Generado el {fmtFecha(new Date().toLocaleDateString('en-CA'))}</p>
    </div>
  )
}

function Gastos({ datos, recaudado }: { datos: GastosDeFondo; recaudado: number }) {
  return (
    <>
      {datos.gastos.length > 0 && (
        <section className="mb-4">
          <h2 className="mb-1 text-sm font-extrabold uppercase">En qué se gastó</h2>
          <table className={TABLA}>
            <thead><tr className="font-extrabold uppercase"><th className={C}>Fecha</th><th className={`${C} text-left`}>Concepto</th><th className={C}>Medio</th><th className={C}>Valor</th></tr></thead>
            <tbody>
              {[...datos.gastos].reverse().map((g) => (
                <tr key={g.id} className="break-inside-avoid">
                  <td className={`${C} text-center`}>{fmtFecha(g.fecha)}</td>
                  <td className={C}>{g.concepto}{g.cantidad > 1 && g.valor_unitario > 0 && ` (${g.cantidad} × ${fmtMoneda(g.valor_unitario)})`}</td>
                  <td className={`${C} text-center`}>{METODO[g.metodo]}</td>
                  <td className={N}>{fmtMoneda(g.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <Totales filas={[['Recaudado', recaudado], ['Gastado', datos.total], ['Queda', recaudado - datos.total]]} />
    </>
  )
}

function Totales({ filas }: { filas: [string, number][] }) {
  return (
    <table className={`${TABLA} mb-4 break-inside-avoid`}>
      <tbody>
        {filas.map(([t, v]) => <tr key={t} className="font-bold"><td className={C}>{t}</td><td className={N}>{fmtMoneda(v)}</td></tr>)}
      </tbody>
    </table>
  )
}

const cargando = (error: boolean) => <p className="p-6">{error ? 'No se pudo cargar el reporte.' : 'Cargando reporte…'}</p>

export function InscripcionesReportePage() {
  const [cat] = useFiltroUrl('cat')
  const { data: gastos } = useGastosFondo('inscripciones')
  const { data, isError } = useQuery({ queryKey: ['inscripciones'], queryFn: async () => (await api.get<Inscripciones>('/inscripciones')).data })
  if (!data || !gastos) return cargando(isError)

  const equipos = data.equipos.filter((e) => !cat || String(e.categoria_id) === cat)
  const categorias = [...new Set(equipos.map((e) => e.categoria ?? 'Sin categoría'))]
  const suma = (l: typeof equipos, k: 'valor' | 'abonado' | 'saldo') => l.reduce((s, e) => s + e[k], 0)
  const porMetodo = (m: 'nequi' | 'efectivo') => equipos.flatMap((e) => e.abonos).filter((a) => a.metodo === m).reduce((s, a) => s + a.monto, 0)

  return (
    <Hoja subtitulo="Inscripciones">
      {categorias.map((nombre) => {
        const lista = equipos.filter((e) => (e.categoria ?? 'Sin categoría') === nombre)
        return (
          <section key={nombre} className="mb-4 break-inside-avoid">
            <h2 className="mb-1 text-sm font-extrabold uppercase">{nombre}</h2>
            <table className={TABLA}>
              <thead><tr className="font-extrabold uppercase"><th className={`${C} text-left`}>Equipo</th><th className={C}>Inscripción</th><th className={C}>Abonado</th><th className={C}>Por pagar</th></tr></thead>
              <tbody>
                {lista.map((e) => (
                  <tr key={e.equipo_id}><td className={`${C} font-semibold`}>{e.equipo}</td><td className={N}>{fmtMoneda(e.valor)}</td><td className={N}>{fmtMoneda(e.abonado)}</td><td className={N}>{fmtMoneda(e.saldo)}</td></tr>
                ))}
                <tr className="font-extrabold"><td className={C}>Total</td><td className={N}>{fmtMoneda(suma(lista, 'valor'))}</td><td className={N}>{fmtMoneda(suma(lista, 'abonado'))}</td><td className={N}>{fmtMoneda(suma(lista, 'saldo'))}</td></tr>
              </tbody>
            </table>
          </section>
        )
      })}
      <Totales filas={[['Total recaudado', suma(equipos, 'abonado')], ['En efectivo', porMetodo('efectivo')], ['En Nequi', porMetodo('nequi')], ['Por cobrar', suma(equipos, 'saldo')]]} />
      {!cat && <Gastos datos={gastos} recaudado={data.total_abonado} />}
    </Hoja>
  )
}

export function PuntosVentaReportePage() {
  const { data: gastos } = useGastosFondo('puntos')
  const { data, isError } = useQuery({ queryKey: ['puntos-venta'], queryFn: async () => (await api.get<PuntosVenta>('/puntos-venta')).data })
  if (!data || !gastos) return cargando(isError)
  const puntos = data.puntos.filter((p) => p.activo || p.abonado > 0)

  return (
    <Hoja subtitulo="Puntos de venta">
      <table className={`${TABLA} mb-4`}>
        <thead><tr className="font-extrabold uppercase"><th className={`${C} text-left`}>Punto de venta</th><th className={C}>Debe pagar</th><th className={C}>Abonado</th><th className={C}>Por pagar</th></tr></thead>
        <tbody>
          {puntos.map((p) => (
            <tr key={p.id} className="break-inside-avoid">
              <td className={`${C} font-semibold`}>{p.nombre}{p.responsable && <span className="block text-[10px] font-normal text-slate-600">{p.responsable}</span>}</td>
              <td className={N}>{fmtMoneda(p.valor)}</td><td className={N}>{fmtMoneda(p.abonado)}</td><td className={N}>{p.activo ? fmtMoneda(p.saldo) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Totales filas={[['Total recaudado', data.total_abonado], ['En efectivo', data.por_metodo.efectivo], ['En Nequi', data.por_metodo.nequi], ['Por cobrar', data.total_saldo]]} />
      <Gastos datos={gastos} recaudado={data.total_abonado} />
    </Hoja>
  )
}

export function ComprasReportePage() {
  const { data, isError } = useQuery({ queryKey: ['compras'], queryFn: async () => (await api.get<Compras>('/compras')).data })
  if (!data) return cargando(isError)

  return (
    <Hoja subtitulo="Compras a proveedores">
      {data.compras.length === 0 && <p className="py-10 text-center text-slate-500">Aún no hay compras registradas.</p>}
      {data.compras.map((c) => (
        <section key={c.id} className="mb-4 break-inside-avoid">
          <h2 className="mb-1 text-sm font-extrabold uppercase">{c.proveedor} · {fmtFecha(c.fecha)}</h2>
          <table className={TABLA}>
            <thead><tr className="font-extrabold uppercase"><th className={`${C} text-left`}>Producto</th><th className={C}>Cantidad</th><th className={C}>Precio</th><th className={C}>Subtotal</th></tr></thead>
            <tbody>
              {c.items.map((i, n) => (
                <tr key={n}><td className={C}>{i.producto}</td><td className={`${C} text-center`}>{i.cantidad}</td><td className={N}>{fmtMoneda(i.precio)}</td><td className={N}>{fmtMoneda(i.subtotal)}</td></tr>
              ))}
              <tr className="font-extrabold"><td className={C} colSpan={3}>Total de la compra</td><td className={N}>{fmtMoneda(c.total)}</td></tr>
              {c.abonos.map((a) => (
                <tr key={a.id}><td className={C} colSpan={3}>Abono del {fmtFecha(a.fecha)} · {METODO[a.metodo]}{a.nota && ` · ${a.nota}`}</td><td className={N}>− {fmtMoneda(a.monto)}</td></tr>
              ))}
              <tr className="font-extrabold"><td className={C} colSpan={3}>Se debe</td><td className={N}>{fmtMoneda(c.saldo)}</td></tr>
            </tbody>
          </table>
        </section>
      ))}
      <Totales filas={[['Total comprado', data.total_compras], ['Total abonado', data.total_abonado], ['Total que debemos', data.total_saldo]]} />
    </Hoja>
  )
}

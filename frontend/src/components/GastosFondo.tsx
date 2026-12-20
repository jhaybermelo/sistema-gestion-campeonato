import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Plus, Smartphone, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha, fmtMoneda } from '../api/client'
import type { GastosDeFondo, Movimiento } from '../types'
import { hoy, METODO } from './FormAbono'
import Soporte, { ACEPTA, subirSoporte } from './Soporte'

export type Fondo = 'inscripciones' | 'puntos' | 'premiacion'
type PorMetodo = { nequi: number; efectivo: number }

export const useGastosFondo = (fondo: Fondo) =>
  useQuery({ queryKey: ['gastos', fondo], queryFn: async () => (await api.get<GastosDeFondo>('/gastos', { params: { fondo } })).data })

/** En qué se invierte el dinero recaudado en inscripciones o en puntos de venta: lo gastado y lo que queda. */
export default function GastosFondo({ fondo, recaudado, porMetodo }: { fondo: Fondo; recaudado: number; porMetodo: PorMetodo }) {
  const qc = useQueryClient()
  const { data } = useGastosFondo(fondo)
  const [verForm, setVerForm] = useState(false)
  const [concepto, setConcepto] = useState('')
  const [cantidad, setCantidad] = useState('1')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(hoy())
  const [metodo, setMetodo] = useState<Movimiento['metodo']>('efectivo')
  const [archivo, setArchivo] = useState<File | null>(null)
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['gastos', fondo] }); qc.invalidateQueries({ queryKey: ['caja'] }) }

  const registrar = useMutation({
    mutationFn: async () => {
      const nuevo = (await api.post<{ id: number }>('/caja', { fondo, tipo: 'gasto', fecha, concepto, cantidad: Number(cantidad), valor_unitario: Number(monto), metodo })).data
      if (archivo) {
        await subirSoporte(`/caja/${nuevo.id}/soporte`, archivo)
          .catch(() => toast.error('El gasto quedó registrado, pero el soporte no se subió. Súbelo desde el gasto.', { duration: 8000 }))
      }
      return nuevo
    },
    onSuccess: () => { refrescar(); toast.success('Gasto registrado'); setConcepto(''); setCantidad('1'); setMonto(''); setArchivo(null) },
    onError: errorToast,
  })
  const quitar = useMutation({
    mutationFn: (id: number) => api.delete(`/caja/${id}`),
    onSuccess: () => { refrescar(); toast.success('Gasto eliminado') },
    onError: errorToast,
  })

  const total = (Number(cantidad) || 0) * (Number(monto) || 0)
  const valido = concepto.trim() !== '' && Number(monto) > 0 && Number(cantidad) >= 1
  const gastado = data?.total ?? 0
  const queda = recaudado - gastado
  const id = (c: string) => `gf-${fondo}-${c}`

  return (
    <section className="card space-y-3" aria-label="Gastos de este dinero">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Gastos de este dinero</h3>
        <button className="btn btn-sec" onClick={() => setVerForm(!verForm)}><Plus size={15} /> {verForm ? 'Cerrar' : 'Registrar gasto'}</button>
      </div>
      <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-900 p-3 text-center text-white">
        <div><div className="text-xs text-slate-300">Recaudado</div><div className="font-extrabold sm:text-xl">{fmtMoneda(recaudado)}</div></div>
        <div><div className="text-xs text-slate-300">Gastado</div><div className="font-extrabold text-red-400 sm:text-xl">− {fmtMoneda(gastado)}</div></div>
        <div><div className="text-xs text-emerald-300">Queda</div><div className={clsx('font-extrabold sm:text-xl', queda < 0 && 'text-red-400')}>{fmtMoneda(queda)}</div></div>
        <div className="col-span-3 text-xs text-slate-300">
          Efectivo {fmtMoneda(porMetodo.efectivo - (data?.por_metodo.efectivo ?? 0))} · Nequi {fmtMoneda(porMetodo.nequi - (data?.por_metodo.nequi ?? 0))}
        </div>
      </div>

      {verForm && (
        <form className="space-y-3 rounded-lg bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); if (valido) registrar.mutate() }}>
          <div className="grid gap-3 sm:grid-cols-6">
            <div className="sm:col-span-3"><label className="lbl" htmlFor={id('concepto')}>En qué se gastó</label><input id={id('concepto')} className="input" maxLength={150} placeholder="Ej: premios, árbitros, balones" value={concepto} onChange={(e) => setConcepto(e.target.value)} /></div>
            <div><label className="lbl" htmlFor={id('cantidad')}>Cantidad</label><input id={id('cantidad')} className="input" type="number" min={1} step={1} inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value)} /></div>
            <div><label className="lbl" htmlFor={id('monto')}>Valor unitario ($)</label><input id={id('monto')} className="input" type="number" min={1} step={1} inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>
            <div><label className="lbl" htmlFor={id('fecha')}>Fecha</label><input id={id('fecha')} className="input" type="date" value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)} /></div>
          </div>
          <div>
            <label className="lbl" htmlFor={id('soporte')}>Soporte (opcional): foto o PDF del comprobante</label>
            <input key={archivo ? 'con' : 'sin'} id={id('soporte')} className="input" type="file" accept={ACEPTA} onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2" role="group" aria-label="Medio de pago del gasto">
              {(['efectivo', 'nequi'] as const).map((m) => (
                <button key={m} type="button" aria-pressed={metodo === m} onClick={() => setMetodo(m)} className={clsx('btn', metodo === m ? 'btn-pri' : 'btn-sec')}>
                  {m === 'nequi' ? <Smartphone size={15} /> : <Banknote size={15} />} {METODO[m]}
                </button>
              ))}
            </div>
            <span className="text-sm font-semibold">Total: <b>{fmtMoneda(total)}</b></span>
            <button className="btn btn-pri" disabled={!valido || registrar.isPending}>Guardar gasto</button>
          </div>
        </form>
      )}

      {data && data.gastos.length === 0 && <p className="text-center text-sm text-slate-500">Aún no hay gastos registrados.</p>}
      <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
        {data?.gastos.map((g) => (
          <div key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="w-20 text-slate-500">{fmtFecha(g.fecha)}</span>
            <span className="min-w-[120px] flex-1">{g.concepto}{g.cantidad > 1 && g.valor_unitario > 0 && <span className="block text-xs text-slate-500">{g.cantidad} × {fmtMoneda(g.valor_unitario)}</span>}</span>
            <span className="text-xs text-slate-500">{METODO[g.metodo]}</span>
            <span className="w-28 text-right font-semibold text-red-600">− {fmtMoneda(g.monto)}</span>
            <Soporte de="gasto" url={`/caja/${g.id}/soporte`} tiene={g.soporte} alCambiar={refrescar} />
            <button className="btn btn-sec btn-icon" title="Eliminar gasto" aria-label={`Eliminar gasto ${g.concepto}`} disabled={quitar.isPending}
              onClick={() => confirm(`¿Eliminar el gasto «${g.concepto}» de ${fmtMoneda(g.monto)}?`) && quitar.mutate(g.id)}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
    </section>
  )
}

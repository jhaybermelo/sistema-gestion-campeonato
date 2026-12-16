import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, FileText, Pencil, Plus, Smartphone, Trash2, Wallet, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha, fmtMoneda } from '../api/client'
import FormAbono, { hoy, METODO } from '../components/FormAbono'
import Soporte, { subirSoporte } from '../components/Soporte'
import type { Compra, Compras } from '../types'

type Linea = { producto: string; cantidad: string; precio: string }
const VACIA: Linea = { producto: '', cantidad: '', precio: '' }
const ESTADO = {
  pagada: { txt: 'Pagada', cls: 'bg-emerald-100 text-emerald-800' },
  abono: { txt: 'Con abonos', cls: 'bg-amber-100 text-amber-800' },
  pendiente: { txt: 'Sin pagar', cls: 'bg-red-100 text-red-700' },
} as const
const subtotal = (l: Linea) => (Number(l.cantidad) || 0) * (Number(l.precio) || 0)
const completa = (l: Linea) => l.producto.trim() !== '' && Number(l.cantidad) >= 1 && Number(l.precio) > 0
const enBlanco = (l: Linea) => !l.producto.trim() && !l.cantidad && !l.precio

/** Administrador y ventas: lo que se compra a proveedores para vender, con los abonos y lo que todavía se debe. */
export default function ComprasPage() {
  const qc = useQueryClient()
  const [verForm, setVerForm] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [proveedor, setProveedor] = useState('')
  const [fecha, setFecha] = useState(hoy())
  const [nota, setNota] = useState('')
  const [lineas, setLineas] = useState<Linea[]>([VACIA])
  const [abierto, setAbierto] = useState<number | null>(null)
  const [editando, setEditando] = useState<number | null>(null)

  const { data, isLoading } = useQuery({ queryKey: ['compras'], queryFn: async () => (await api.get<Compras>('/compras')).data })
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['compras'] }); qc.invalidateQueries({ queryKey: ['caja'] }) }
  const limpiar = () => { setEditId(null); setProveedor(''); setFecha(hoy()); setNota(''); setLineas([VACIA]); setVerForm(false) }

  const llenas = lineas.filter((l) => !enBlanco(l))
  const total = llenas.reduce((s, l) => s + subtotal(l), 0)
  const valido = proveedor.trim() !== '' && llenas.length > 0 && llenas.every(completa)

  const guardar = useMutation({
    mutationFn: async () => {
      const body = { proveedor, fecha, nota, items: llenas.map((l) => ({ producto: l.producto, cantidad: Number(l.cantidad), precio: Number(l.precio) })) }
      return editId ? api.put(`/compras/${editId}`, body) : api.post('/compras', body)
    },
    onSuccess: () => { toast.success(editId ? 'Compra actualizada' : 'Compra registrada'); limpiar(); refrescar() },
    onError: errorToast,
  })
  const borrar = useMutation({
    mutationFn: (id: number) => api.delete(`/compras/${id}`),
    onSuccess: () => { toast.success('Compra eliminada'); refrescar() },
    onError: errorToast,
  })
  const quitar = useMutation({
    mutationFn: async (id: number) => (await api.delete<Compra>(`/abonos-compra/${id}`)).data,
    onSuccess: (c) => { refrescar(); toast.success(`Abono eliminado. Debemos ${fmtMoneda(c.saldo)}`) },
    onError: errorToast,
  })
  const editar = (c: Compra) => {
    setEditId(c.id); setProveedor(c.proveedor); setFecha(c.fecha); setNota(c.nota)
    setLineas(c.items.map((i) => ({ producto: i.producto, cantidad: String(i.cantidad), precio: String(i.precio) })))
    setVerForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const cambiar = (i: number, k: keyof Linea, v: string) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold">Compras a proveedores</h2>
          <p className="text-sm text-slate-500">Lo que compramos para vender. Solo lo que se abona sale de la caja; el resto queda como deuda.</p>
          <Link to="/compras/reporte" className="btn btn-sec mt-2"><FileText size={16} /> Reporte PDF</Link>
        </div>
        <button className="btn btn-pri" onClick={() => (verForm ? limpiar() : setVerForm(true))}><Plus size={16} /> {verForm ? 'Cerrar' : 'Nueva compra'}</button>
      </div>

      {verForm && (
        <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); if (valido) guardar.mutate() }}>
          <h3 className="text-lg font-bold">{editId ? 'Editar compra' : 'Nueva compra'}</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="lbl" htmlFor="co-prov">Proveedor</label><input id="co-prov" className="input" maxLength={100} placeholder="A quién le compramos" value={proveedor} onChange={(e) => setProveedor(e.target.value)} /></div>
            <div><label className="lbl" htmlFor="co-fecha">Fecha</label><input id="co-fecha" className="input" type="date" value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)} /></div>
            <div><label className="lbl" htmlFor="co-nota">Nota (opcional)</label><input id="co-nota" className="input" maxLength={200} value={nota} onChange={(e) => setNota(e.target.value)} /></div>
          </div>

          <div className="space-y-2">
            {lineas.map((l, i) => (
              <div key={i} className="grid grid-cols-6 items-end gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-12">
                <div className="col-span-6 sm:col-span-5"><label className="lbl" htmlFor={`co-p${i}`}>Producto</label><input id={`co-p${i}`} className="input" maxLength={100} placeholder="Ej: Gatorade" value={l.producto} onChange={(e) => cambiar(i, 'producto', e.target.value)} /></div>
                <div className="col-span-2"><label className="lbl" htmlFor={`co-c${i}`}>Pacas</label><input id={`co-c${i}`} className="input" type="number" min={1} step={1} inputMode="numeric" value={l.cantidad} onChange={(e) => cambiar(i, 'cantidad', e.target.value)} /></div>
                <div className="col-span-3 sm:col-span-2"><label className="lbl" htmlFor={`co-v${i}`}>Precio paca</label><input id={`co-v${i}`} className="input" type="number" min={1} step={1} inputMode="numeric" value={l.precio} onChange={(e) => cambiar(i, 'precio', e.target.value)} /></div>
                <div className="col-span-5 text-right text-sm font-semibold sm:col-span-2 sm:pb-2">{fmtMoneda(subtotal(l))}</div>
                <button type="button" className="btn btn-sec btn-icon col-span-1 justify-self-end" aria-label={`Quitar producto ${i + 1}`} disabled={lineas.length === 1} onClick={() => setLineas(lineas.filter((_, j) => j !== i))}><X size={14} /></button>
              </div>
            ))}
            <button type="button" className="btn btn-sec" onClick={() => setLineas([...lineas, VACIA])}><Plus size={15} /> Agregar producto</button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm" aria-live="polite">{llenas.reduce((s, l) => s + (Number(l.cantidad) || 0), 0)} pacas · Total <b className="text-base">{fmtMoneda(total)}</b></p>
            <div className="flex gap-2">
              <button type="button" className="btn btn-sec" onClick={limpiar}>Cancelar</button>
              <button className="btn btn-pri" disabled={!valido || guardar.isPending}>{editId ? 'Guardar cambios' : 'Registrar compra'}</button>
            </div>
          </div>
        </form>
      )}

      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="card !p-3"><div className="text-xs text-slate-500">Comprado</div><div className="text-lg font-extrabold sm:text-2xl">{fmtMoneda(data?.total_compras ?? 0)}</div></div>
        <div className="card !p-3"><div className="text-xs text-slate-500">Pagado</div><div className="text-lg font-extrabold text-emerald-700 sm:text-2xl">{fmtMoneda(data?.total_abonado ?? 0)}</div></div>
        <div className="card !p-3"><div className="text-xs text-slate-500">Debemos</div><div className="text-lg font-extrabold text-red-600 sm:text-2xl">{fmtMoneda(data?.total_saldo ?? 0)}</div></div>
      </div>

      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {!isLoading && !data?.compras.length && <div className="card py-10 text-center text-slate-500">Aún no hay compras registradas.</div>}

      <div className="space-y-3">
        {data?.compras.map((c) => (
          <div key={c.id} className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{c.proveedor}</div>
                <div className="text-xs text-slate-500">{fmtFecha(c.fecha)}{c.nota && ` · ${c.nota}`}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-500">Total <b className="text-slate-800">{fmtMoneda(c.total)}</b></span>
                {c.abonado > 0 && <span className="text-slate-500">Pagado <b className="text-emerald-700">{fmtMoneda(c.abonado)}</b></span>}
                {c.saldo > 0 && <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">Debemos {fmtMoneda(c.saldo)}</span>}
                <span className={clsx('rounded px-2 py-0.5 text-xs font-bold', ESTADO[c.estado].cls)}>{ESTADO[c.estado].txt}</span>
                {c.saldo > 0 && <button className="btn btn-pri !py-2" onClick={() => setAbierto(abierto === c.id ? null : c.id)}><Wallet size={15} /> {abierto === c.id ? 'Cerrar' : 'Abonar'}</button>}
                <button className="btn btn-sec btn-icon" title="Editar compra" aria-label={`Editar compra de ${c.proveedor}`} onClick={() => editar(c)}><Pencil size={14} /></button>
                <button className="btn btn-sec btn-icon" title="Eliminar compra" aria-label={`Eliminar compra de ${c.proveedor}`} disabled={borrar.isPending}
                  onClick={() => confirm(`¿Eliminar la compra a ${c.proveedor} por ${fmtMoneda(c.total)}?`) && borrar.mutate(c.id)}><Trash2 size={14} /></button>
              </div>
            </div>

            <table className="mt-2 w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 font-medium">Producto</th><th className="text-right font-medium">Pacas</th><th className="text-right font-medium">Precio</th><th className="text-right font-medium">Subtotal</th></tr></thead>
              <tbody>
                {c.items.map((i, n) => (
                  <tr key={n} className="border-t border-slate-100"><td className="break-words py-1">{i.producto}</td><td className="text-right">{i.cantidad}</td><td className="text-right">{fmtMoneda(i.precio)}</td><td className="text-right font-semibold">{fmtMoneda(i.subtotal)}</td></tr>
                ))}
              </tbody>
            </table>

            {abierto === c.id && c.saldo > 0 && (
              <FormAbono id={`co${c.id}`} saldo={c.saldo} conSoporte enviar={async (d, archivo) => {
                const r = (await api.post<Compra>(`/compras/${c.id}/abonos`, d)).data
                if (archivo) {
                  // El abono ya quedó guardado: si falla el archivo se avisa, sin volver a registrar el abono
                  const nuevo = Math.max(...r.abonos.map((a) => a.id))
                  await subirSoporte(`/abonos-compra/${nuevo}/soporte`, archivo)
                    .catch(() => toast.error('El abono quedó registrado, pero el soporte no se subió. Súbelo desde el abono.', { duration: 8000 }))
                }
                return r
              }}
                alGuardar={(f) => { refrescar(); setAbierto(null); toast.success(f.saldo > 0 ? `Abono registrado. Debemos ${fmtMoneda(f.saldo)}` : 'Abono registrado. ¡Compra pagada completa!', { duration: 5000 }) }} />
            )}

            {c.abonos.length > 0 && (
              <div className="mt-2 divide-y divide-slate-100 border-t border-slate-200">
                <div className="pt-2 text-xs font-bold uppercase text-slate-500">Abonos</div>
                {c.abonos.map((a) => editando === a.id ? (
                  <FormAbono key={a.id} id={`eco${a.id}`} inicial={a} saldo={c.saldo + a.monto} cancelar={() => setEditando(null)}
                    enviar={async (d) => (await api.put<Compra>(`/abonos-compra/${a.id}`, d)).data}
                    alGuardar={(f) => { refrescar(); setEditando(null); toast.success(`Abono actualizado. Debemos ${fmtMoneda(f.saldo)}`) }} />
                ) : (
                  <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <span className="w-24 shrink-0 text-slate-500">{fmtFecha(a.fecha)}</span>
                    <span className="w-24 font-semibold">{fmtMoneda(a.monto)}</span>
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      {a.metodo === 'nequi' ? <Smartphone size={14} className="text-fuchsia-600" /> : <Banknote size={14} className="text-emerald-600" />} {METODO[a.metodo]}
                    </span>
                    <span className="min-w-[80px] flex-1 truncate text-xs text-slate-500">{a.nota}{a.registrado_por && ` · ${a.registrado_por}`}</span>
                    <Soporte url={`/abonos-compra/${a.id}/soporte`} tiene={a.soporte} alCambiar={refrescar} />
                    <button className="btn btn-sec btn-icon" title="Editar abono" aria-label="Editar abono" onClick={() => setEditando(a.id)}><Pencil size={14} /></button>
                    <button className="btn btn-sec btn-icon" title="Eliminar abono" aria-label="Eliminar abono" disabled={quitar.isPending}
                      onClick={() => confirm(`¿Eliminar el abono de ${fmtMoneda(a.monto)} (${METODO[a.metodo]}) a ${c.proveedor}?`) && quitar.mutate(a.id)}><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

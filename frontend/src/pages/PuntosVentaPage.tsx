import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, FileText, Pencil, Plus, Search, Smartphone, Trash2, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha, fmtMoneda } from '../api/client'
import FormAbono, { METODO } from '../components/FormAbono'
import GastosFondo from '../components/GastosFondo'
import type { PuntoVenta, PuntosVenta } from '../types'

type Filtro = 'todos' | 'pendientes' | 'pagados'
const ESTADO = {
  pagada: { txt: 'Pagado', cls: 'bg-emerald-100 text-emerald-800' },
  abono: { txt: 'Con abonos', cls: 'bg-amber-100 text-amber-800' },
  pendiente: { txt: 'Sin pagar', cls: 'bg-red-100 text-red-700' },
  sin_valor: { txt: 'Sin valor definido', cls: 'bg-slate-100 text-slate-600' },
} as const

/** Administrador y ventas: puestos de venta que pagan una cuota, con sus abonos en Nequi o efectivo. */
export default function PuntosVentaPage() {
  const qc = useQueryClient()
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState<number | null>(null)
  const [editando, setEditando] = useState<number | null>(null)
  const [editId, setEditId] = useState<number | null>(null)
  const [nombre, setNombre] = useState('')
  const [responsable, setResponsable] = useState('')
  const [telefono, setTelefono] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [valor, setValor] = useState('')
  const [activo, setActivo] = useState(true)
  const [verForm, setVerForm] = useState(false)

  const { data, isLoading } = useQuery({ queryKey: ['puntos-venta'], queryFn: async () => (await api.get<PuntosVenta>('/puntos-venta')).data })
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['puntos-venta'] }); qc.invalidateQueries({ queryKey: ['caja'] }) }
  const limpiar = () => { setEditId(null); setNombre(''); setResponsable(''); setTelefono(''); setDescripcion(''); setValor(''); setActivo(true); setVerForm(false) }

  const guardar = useMutation({
    mutationFn: async () => {
      const body = { nombre, responsable, telefono, descripcion, valor: Number(valor) || 0, activo }
      return editId ? api.put(`/puntos-venta/${editId}`, body) : api.post('/puntos-venta', body)
    },
    onSuccess: () => { toast.success(editId ? 'Punto de venta actualizado' : 'Punto de venta creado'); limpiar(); refrescar() },
    onError: errorToast,
  })
  const borrar = useMutation({
    mutationFn: (id: number) => api.delete(`/puntos-venta/${id}`),
    onSuccess: () => { toast.success('Punto de venta eliminado'); refrescar() },
    onError: errorToast,
  })
  const quitar = useMutation({
    mutationFn: async (id: number) => (await api.delete<PuntoVenta>(`/abonos-punto/${id}`)).data,
    onSuccess: (f) => { refrescar(); toast.success(`Abono eliminado. Queda por pagar ${fmtMoneda(f.saldo)}`) },
    onError: errorToast,
  })
  const editar = (p: PuntoVenta) => {
    setEditId(p.id); setNombre(p.nombre); setResponsable(p.responsable); setTelefono(p.telefono); setDescripcion(p.descripcion)
    setValor(p.valor ? String(p.valor) : ''); setActivo(p.activo); setVerForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const buscar = q.trim().toLowerCase()
  const puntos = (data?.puntos ?? []).filter((p) =>
    (filtro === 'todos' || (filtro === 'pagados' ? p.estado === 'pagada' : p.estado !== 'pagada' && p.activo)) &&
    (!buscar || p.nombre.toLowerCase().includes(buscar) || p.responsable.toLowerCase().includes(buscar)))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold">Puntos de venta</h2>
          <p className="text-sm text-slate-500">Los puestos que venden durante el campeonato también pagan. Registra cada punto con el valor acordado y sus abonos (Nequi o efectivo).</p>
          <Link to="/puntos-venta/reporte" className="btn btn-sec mt-2"><FileText size={16} /> Reporte PDF</Link>
        </div>
        <button className="btn btn-pri" onClick={() => (verForm ? limpiar() : setVerForm(true))}><Plus size={16} /> {verForm ? 'Cerrar' : 'Nuevo punto de venta'}</button>
      </div>

      {verForm && (
        <form className="card grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (nombre.trim()) guardar.mutate() }}>
          <h3 className="text-lg font-bold sm:col-span-2">{editId ? 'Editar punto de venta' : 'Nuevo punto de venta'}</h3>
          <div><label className="lbl" htmlFor="pv-nombre">Nombre del punto</label><input id="pv-nombre" className="input" placeholder="Ej: Fritos Doña Rosa" value={nombre} onChange={(e) => setNombre(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="pv-valor">Valor que debe pagar ($)</label><input id="pv-valor" className="input" type="number" min={0} step={1} inputMode="numeric" value={valor} onChange={(e) => setValor(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="pv-resp">Responsable</label><input id="pv-resp" className="input" value={responsable} onChange={(e) => setResponsable(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="pv-tel">Teléfono</label><input id="pv-tel" className="input" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} /></div>
          <div className="sm:col-span-2"><label className="lbl" htmlFor="pv-desc">Qué vende</label><input id="pv-desc" className="input" maxLength={200} placeholder="Ej: empanadas y gaseosas" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} /></div>
          {editId && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo (si ya no vende, desmárcalo)</label>}
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn btn-pri" disabled={!nombre.trim() || guardar.isPending}>{editId ? 'Guardar cambios' : 'Crear punto de venta'}</button>
            <button type="button" className="btn btn-sec" onClick={limpiar}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="card !p-3"><div className="text-xs text-slate-500">Total a pagar</div><div className="text-lg font-extrabold sm:text-2xl">{fmtMoneda(data?.total_valor ?? 0)}</div></div>
        <div className="card !p-3">
          <div className="text-xs text-slate-500">Recaudado</div><div className="text-lg font-extrabold text-emerald-700 sm:text-2xl">{fmtMoneda(data?.total_abonado ?? 0)}</div>
          <div className="text-[11px] text-slate-500">Nequi {fmtMoneda(data?.por_metodo.nequi ?? 0)} · Efectivo {fmtMoneda(data?.por_metodo.efectivo ?? 0)}</div>
        </div>
        <div className="card !p-3"><div className="text-xs text-slate-500">Por cobrar</div><div className="text-lg font-extrabold text-red-600 sm:text-2xl">{fmtMoneda(data?.total_saldo ?? 0)}</div></div>
      </div>

      {data && <GastosFondo fondo="puntos" recaudado={data.total_abonado} porMetodo={data.por_metodo} />}

      <div className="card grid gap-3 sm:grid-cols-3">
        <div>
          <label className="lbl">Estado</label>
          <select className="input" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)}>
            <option value="todos">Todos</option>
            <option value="pendientes">Con saldo por pagar</option>
            <option value="pagados">Pagados</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="lbl">Buscar</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input !pl-9" placeholder="Punto de venta o responsable" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </div>

      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {!isLoading && puntos.length === 0 && <div className="card py-10 text-center text-slate-500">{data?.puntos.length ? 'No hay puntos de venta con estos filtros.' : 'Aún no hay puntos de venta. Crea el primero.'}</div>}

      <div className="space-y-3">
        {puntos.map((p) => (
          <div key={p.id} className={clsx('card', !p.activo && 'opacity-70')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{p.nombre}{!p.activo && <span className="ml-2 text-xs font-normal text-slate-500">(inactivo)</span>}</div>
                <div className="text-xs text-slate-500">{[p.descripcion, p.responsable, p.telefono].filter(Boolean).join(' · ') || 'Sin más datos'}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {p.valor > 0 && <span className="text-slate-500">Debe pagar <b className="text-slate-800">{fmtMoneda(p.valor)}</b></span>}
                {p.abonado > 0 && <span className="text-slate-500">Abonado <b className="text-emerald-700">{fmtMoneda(p.abonado)}</b></span>}
                {p.valor > 0 && p.saldo > 0 && <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">Queda por pagar {fmtMoneda(p.saldo)}</span>}
                <span className={clsx('rounded px-2 py-0.5 text-xs font-bold', ESTADO[p.estado].cls)}>{ESTADO[p.estado].txt}</span>
                {p.saldo > 0 && p.activo && (
                  <button className="btn btn-pri !py-2" onClick={() => setAbierto(abierto === p.id ? null : p.id)}><Wallet size={15} /> {abierto === p.id ? 'Cerrar' : 'Abonar'}</button>
                )}
                <button className="btn btn-sec btn-icon" title="Editar" aria-label={`Editar ${p.nombre}`} onClick={() => editar(p)}><Pencil size={14} /></button>
                <button className="btn btn-sec btn-icon" title="Eliminar" aria-label={`Eliminar ${p.nombre}`} disabled={borrar.isPending}
                  onClick={() => confirm(`¿Eliminar el punto de venta ${p.nombre}?`) && borrar.mutate(p.id)}><Trash2 size={14} /></button>
              </div>
            </div>

            {abierto === p.id && p.saldo > 0 && (
              <FormAbono id={`pv${p.id}`} saldo={p.saldo} enviar={async (d) => (await api.post<PuntoVenta>(`/puntos-venta/${p.id}/abonos`, d)).data}
                alGuardar={(f) => {
                  refrescar()
                  toast.success(f.saldo > 0 ? `Abono registrado. Queda por pagar ${fmtMoneda(f.saldo)}` : 'Abono registrado. ¡Punto de venta al día!', { duration: 5000 })
                  setAbierto(null)
                }} />
            )}
            {p.valor <= 0 && <p className="mt-2 text-xs text-slate-500">Edita el punto y escribe el valor que debe pagar para poder registrar abonos.</p>}

            {p.abonos.length > 0 && (
              <div className="mt-2 divide-y divide-slate-100">
                {p.abonos.map((a) => editando === a.id ? (
                  <FormAbono key={a.id} id={`ed${a.id}`} inicial={a} saldo={p.saldo + a.monto} cancelar={() => setEditando(null)}
                    enviar={async (d) => (await api.put<PuntoVenta>(`/abonos-punto/${a.id}`, d)).data}
                    alGuardar={(f) => { refrescar(); setEditando(null); toast.success(f.saldo > 0 ? `Abono actualizado. Queda por pagar ${fmtMoneda(f.saldo)}` : 'Abono actualizado. Quedó pagado completo') }} />
                ) : (
                  <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <span className="w-24 shrink-0 text-slate-500">{fmtFecha(a.fecha)}</span>
                    <span className="w-24 font-semibold">{fmtMoneda(a.monto)}</span>
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      {a.metodo === 'nequi' ? <Smartphone size={14} className="text-fuchsia-600" /> : <Banknote size={14} className="text-emerald-600" />} {METODO[a.metodo]}
                    </span>
                    <span className="min-w-[80px] flex-1 truncate text-xs text-slate-500">{a.nota}{a.registrado_por && ` · ${a.registrado_por}`}</span>
                    <button className="btn btn-sec btn-icon" title="Editar abono" aria-label="Editar abono" onClick={() => setEditando(a.id)}><Pencil size={14} /></button>
                    <button className="btn btn-sec btn-icon" title="Eliminar abono" aria-label="Eliminar abono" disabled={quitar.isPending}
                      onClick={() => confirm(`¿Eliminar el abono de ${fmtMoneda(a.monto)} (${METODO[a.metodo]}) de ${p.nombre}?`) && quitar.mutate(a.id)}><Trash2 size={14} /></button>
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

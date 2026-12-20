import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Banknote, Check, FileText, Smartphone, Trash2, Truck, Undo2 } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtMoneda } from '../api/client'
import { useAuth } from '../auth'
import { fechaLarga } from '../components/ProgramacionDias'
import { hoy, METODO } from '../components/FormAbono'
import Soporte, { ACEPTA, subirSoporte } from '../components/Soporte'
import type { Caja, Movimiento } from '../types'

type Tipo = Movimiento['tipo']

/** Administrador y ventas: ventas y gastos de cada día, con lo que va quedando. */
export default function CajaPage() {
  const qc = useQueryClient()
  const { esAdmin } = useAuth()
  const [tipo, setTipo] = useState<Tipo>('venta')
  const [fecha, setFecha] = useState(hoy())
  const [concepto, setConcepto] = useState('')
  const [monto, setMonto] = useState('')
  const [cantidad, setCantidad] = useState('1')
  const [metodo, setMetodo] = useState<Movimiento['metodo']>('efectivo')
  const [persona, setPersona] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [dia, setDia] = useState('')
  const [verFiados, setVerFiados] = useState<'pendientes' | 'pagados'>('pendientes')

  const { data, isLoading } = useQuery({ queryKey: ['caja'], queryFn: async () => (await api.get<Caja>('/caja')).data })
  const registrar = useMutation({
    mutationFn: async () => {
      const nuevo = (await api.post<{ id: number }>('/caja', { fecha, tipo, concepto, cantidad: Number(cantidad), valor_unitario: Number(monto), metodo, persona })).data
      if (tipo === 'gasto' && archivo) {
        await subirSoporte(`/caja/${nuevo.id}/soporte`, archivo)
          .catch(() => toast.error('El gasto quedó registrado, pero el soporte no se subió. Súbelo desde el gasto.', { duration: 8000 }))
      }
      return nuevo
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['caja'] })
      toast.success(tipo === 'venta' ? 'Venta registrada' : tipo === 'gasto' ? 'Gasto registrado' : 'Fiado registrado')
      setConcepto(''); setMonto(''); setCantidad('1'); setPersona(''); setArchivo(null)
    },
    onError: errorToast,
  })
  const pagar = useMutation({
    mutationFn: async ({ id, metodo }: { id: number; metodo: Movimiento['metodo'] }) => (await api.put(`/caja/${id}/pagar`, { metodo, fecha: hoy() })).data,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['caja'] }); toast.success('Fiado pagado: entró a la caja') },
    onError: errorToast,
  })
  const deshacer = useMutation({
    mutationFn: async (id: number) => (await api.put(`/caja/${id}/deshacer-pago`)).data,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['caja'] }); toast.success('Pago deshecho: vuelve a quedar por cobrar') },
    onError: errorToast,
  })
  const quitar = useMutation({
    mutationFn: (id: number) => api.delete(`/caja/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['caja'] }); toast.success('Movimiento eliminado') },
    onError: errorToast,
  })

  const r = data?.resumen
  const dias = (data?.dias ?? []).filter((d) => !dia || d.fecha === dia)
  const valido = concepto.trim() && Number(monto) > 0 && Number(cantidad) >= 1 && (tipo !== 'fiado' || persona.trim())
  const fiados = (data?.fiados ?? []).filter((f) => (verFiados === 'pagados') === f.pagado)
  const total = (Number(cantidad) || 0) * (Number(monto) || 0)
  const etiqueta = { venta: 'Venta', gasto: 'Gasto', fiado: 'Fiado' } as const
  const color = { venta: 'bg-emerald-100 text-emerald-800', gasto: 'bg-red-100 text-red-700', fiado: 'bg-amber-100 text-amber-800' } as const

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold">Caja diaria</h2>
        <p className="text-sm text-slate-500">Registra las ventas y los gastos de cada día para saber cuánto va quedando.</p>
        <Link to={dia ? `/caja/reporte?desde=${dia}&hasta=${dia}` : '/caja/reporte'} className="btn btn-sec mt-2"><FileText size={16} /> Reporte PDF{dia ? ' del día' : ''}</Link>
      </div>

      {r && (
        <div className="card space-y-3">
          <div className="grid grid-cols-2 gap-3 text-center">
            <div><div className="text-xs text-slate-500">Ventas</div><div className="text-lg font-extrabold text-emerald-700">{fmtMoneda(r.ventas)}</div></div>
            <div><div className="text-xs text-slate-500">Gastos</div><div className="text-lg font-extrabold text-red-600">− {fmtMoneda(r.gastos)}</div></div>
          </div>
          <div className="rounded-xl bg-slate-900 p-3 text-center text-white">
            <div className="text-xs tracking-widest text-emerald-300">CAJA MENOR</div>
            <div className={clsx('text-3xl font-extrabold tabular-nums', r.disponible < 0 && 'text-red-400')}>{fmtMoneda(r.disponible)}</div>
            <div className="mt-1 flex flex-wrap justify-center gap-x-4 text-xs text-slate-300">
              <span>Efectivo {fmtMoneda(r.por_metodo.efectivo.disponible)}</span>
              <span>Nequi {fmtMoneda(r.por_metodo.nequi.disponible)}</span>
            </div>
          </div>
          {r.fiados_por_cobrar > 0 && (
            <p className="text-center text-sm text-amber-700">Fiados por cobrar: <b>{fmtMoneda(r.fiados_por_cobrar)}</b> (aún no cuentan en la caja)</p>
          )}
          {r.debemos_proveedores > 0 && (
            <p className="text-center text-sm text-red-600">Debemos a proveedores: <b>{fmtMoneda(r.debemos_proveedores)}</b> · <Link to="/compras" className="underline">ver compras</Link></p>
          )}
          <p className="text-center text-[11px] text-slate-400">Ventas − gastos, según lo registrado.</p>
          {esAdmin && (
            <p className="border-t border-slate-100 pt-2 text-center text-sm text-slate-600">
              Total general: <b>{fmtMoneda(r.total_general)}</b> (efectivo {fmtMoneda(r.por_metodo.efectivo.general)} · Nequi {fmtMoneda(r.por_metodo.nequi.general)})
              <span className="block text-[11px] text-slate-400">Caja menor + <Link to="/inscripciones" className="underline">inscripciones</Link> {fmtMoneda(r.inscripciones)} + <Link to="/puntos-venta" className="underline">puntos de venta</Link> {fmtMoneda(r.puntos_venta)} + <Link to="/aportes" className="underline">aportes premiación</Link> {fmtMoneda(r.aportes)}{r.gastos_fondos > 0 && ` − gastos de esos fondos ${fmtMoneda(r.gastos_fondos)}`}</span>
            </p>
          )}
        </div>
      )}

      <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); if (valido) registrar.mutate() }}>
        <div className="flex gap-2" role="group" aria-label="Tipo de movimiento">
          {(['venta', 'gasto', 'fiado'] as const).map((t) => (
            <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)}
              className={clsx('btn flex-1', tipo === t ? (t === 'gasto' ? 'btn-del' : 'btn-pri') : 'btn-sec')}>
              {etiqueta[t]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-6">
          <div className="sm:col-span-3">
            <label className="lbl" htmlFor="caja-concepto">{tipo === 'gasto' ? 'En qué se gastó' : 'Qué se vendió'}</label>
            <input id="caja-concepto" className="input" maxLength={150} placeholder={tipo === 'gasto' ? 'Ej: árbitros, balones, sonido' : 'Ej: boletas, bebidas, camisetas'} value={concepto} onChange={(e) => setConcepto(e.target.value)} />
          </div>
          <div><label className="lbl" htmlFor="caja-cantidad">Cantidad</label><input id="caja-cantidad" className="input" type="number" min={1} step={1} inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="caja-monto">Valor unitario ($)</label><input id="caja-monto" className="input" type="number" min={1} step={1} inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="caja-fecha">Fecha</label><input id="caja-fecha" className="input" type="date" value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)} /></div>
        </div>
        <p className="text-right text-sm font-semibold text-slate-700" aria-live="polite">
          {Number(cantidad) > 1 && Number(monto) > 0 ? `${cantidad} × ${fmtMoneda(Number(monto))} = ` : 'Total: '}<span className="text-base font-extrabold">{fmtMoneda(total)}</span>
        </p>
        {tipo === 'gasto' && (
          <div>
            <label className="lbl" htmlFor="caja-soporte">Soporte (opcional): foto o PDF del comprobante</label>
            <input key={archivo ? 'con' : 'sin'} id="caja-soporte" className="input" type="file" accept={ACEPTA} onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
          </div>
        )}
        {tipo === 'fiado' && (
          <div>
            <label className="lbl" htmlFor="caja-persona">A nombre de quién</label>
            <input id="caja-persona" className="input" maxLength={100} placeholder="Nombre de quien debe" value={persona} onChange={(e) => setPersona(e.target.value)} />
            <p className="mt-1 text-xs text-slate-500">No entra a la caja hasta que pague; ahí eliges si pagó en efectivo o Nequi.</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {tipo !== 'fiado' ? <div className="flex gap-2" role="group" aria-label="Medio de pago">
            {(['efectivo', 'nequi'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={metodo === m} onClick={() => setMetodo(m)} className={clsx('btn', metodo === m ? 'btn-pri' : 'btn-sec')}>
                {m === 'nequi' ? <Smartphone size={15} /> : <Banknote size={15} />} {METODO[m]}
              </button>
            ))}
          </div> : <span />}
          <button className="btn btn-pri" disabled={!valido || registrar.isPending}>Registrar {tipo}</button>
        </div>
      </form>

      {(data?.fiados.length ?? 0) > 0 && (
        <div className="card space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Fiados</h3>
            <div className="flex gap-2" role="group" aria-label="Estado de los fiados">
              {(['pendientes', 'pagados'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={verFiados === v} onClick={() => setVerFiados(v)} className={clsx('btn', verFiados === v ? 'btn-pri' : 'btn-sec')}>
                  {v === 'pendientes' ? 'Por cobrar' : 'Pagados'}
                </button>
              ))}
            </div>
          </div>
          {fiados.length === 0 && <p className="py-3 text-center text-sm text-slate-500">{verFiados === 'pendientes' ? 'No hay fiados por cobrar.' : 'Aún no hay fiados pagados.'}</p>}
          <div className="divide-y divide-slate-100">
            {fiados.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <div className="min-w-[140px] flex-1">
                  <div className="font-semibold">{f.persona}</div>
                  <div className="text-xs text-slate-500">{f.concepto} · {fechaLarga(f.fecha)}{f.pagado && f.fecha_pago && ` · pagó el ${fechaLarga(f.fecha_pago)} (${METODO[f.metodo]})`}</div>
                </div>
                <span className="w-28 text-right font-semibold">{fmtMoneda(f.monto)}</span>
                {f.pagado ? (
                  <button className="btn btn-sec" disabled={deshacer.isPending} onClick={() => confirm(`¿Deshacer el pago de ${f.persona}? Volverá a quedar por cobrar.`) && deshacer.mutate(f.id)}><Undo2 size={14} /> Deshacer</button>
                ) : (
                  <div className="flex gap-1">
                    {(['efectivo', 'nequi'] as const).map((m) => (
                      <button key={m} className="btn btn-pri" disabled={pagar.isPending} title={`Pagó en ${METODO[m].toLowerCase()}`} onClick={() => pagar.mutate({ id: f.id, metodo: m })}>
                        <Check size={14} /> {METODO[m]}
                      </button>
                    ))}
                  </div>
                )}
                <button className="btn btn-sec btn-icon" title="Eliminar" aria-label={`Eliminar fiado de ${f.persona}`} disabled={quitar.isPending}
                  onClick={() => confirm(`¿Eliminar el fiado de ${f.persona} por ${fmtMoneda(f.monto)}?`) && quitar.mutate(f.id)}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div><label className="lbl" htmlFor="caja-dia">Ver un día</label><input id="caja-dia" className="input" type="date" value={dia} onChange={(e) => setDia(e.target.value)} /></div>
        {dia && <button className="btn btn-sec" onClick={() => setDia('')}>Ver todos los días</button>}
      </div>

      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {!isLoading && dias.length === 0 && <div className="card py-10 text-center text-slate-500">{dia ? 'No hay movimientos ese día.' : 'Aún no hay ventas ni gastos registrados.'}</div>}

      <div className="space-y-3">
        {dias.map((d) => (
          <div key={d.fecha} className="card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <h3 className="font-bold">{fechaLarga(d.fecha)}</h3>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span>Ventas <b className="text-emerald-700">{fmtMoneda(d.ventas)}</b></span>
                <span>Gastos <b className="text-red-600">{fmtMoneda(d.gastos)}</b></span>
                <span>Del día <b className={d.neto < 0 ? 'text-red-600' : ''}>{fmtMoneda(d.neto)}</b></span>
                <span className="text-slate-500">Acumulado <b className="text-slate-800">{fmtMoneda(d.acumulado)}</b></span>
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {d.movimientos.map((m) => (
                <div key={`${m.id}-${m.cobro}-${m.compra}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <span className={clsx('w-16 rounded px-2 py-0.5 text-center text-xs font-bold', m.cobro ? color.venta : color[m.tipo])}>{m.cobro ? 'Cobro' : etiqueta[m.tipo]}</span>
                  <span className="min-w-[120px] flex-1">{m.concepto}{m.cantidad > 1 && m.valor_unitario > 0 && <span className="block text-xs text-slate-500">{m.cantidad} × {fmtMoneda(m.valor_unitario)}</span>}{m.tipo === 'fiado' && <span className="block text-xs text-slate-500">{m.cobro ? `Fiado de ${m.persona}, del ${fechaLarga(m.fecha)}` : `a nombre de ${m.persona} · ${m.pagado ? 'pagado' : 'por cobrar'}`}</span>}</span>
                  {(m.tipo !== 'fiado' || m.pagado) && <span className="inline-flex items-center gap-1 text-xs text-slate-500">{m.metodo === 'nequi' ? <Smartphone size={13} /> : <Banknote size={13} />} {METODO[m.metodo]}</span>}
                  <span className={clsx('w-28 text-right font-semibold', m.tipo === 'gasto' && 'text-red-600', m.tipo === 'fiado' && !m.pagado && 'text-amber-700')}>{m.tipo === 'gasto' && '− '}{fmtMoneda(m.monto)}</span>
                  {m.tipo === 'gasto' && !m.cobro && (
                    <Soporte de="gasto" url={m.compra ? `/abonos-compra/${m.id}/soporte` : `/caja/${m.id}/soporte`} tiene={m.soporte} alCambiar={() => qc.invalidateQueries({ queryKey: ['caja'] })} />
                  )}
                  {m.compra ? (
                    <Link to="/compras" className="btn btn-sec btn-icon" title="Editar en Compras" aria-label="Editar en Compras"><Truck size={14} /></Link>
                  ) : !m.cobro ? (
                    <button className="btn btn-sec btn-icon" title="Eliminar" aria-label={`Eliminar ${m.concepto}`} disabled={quitar.isPending}
                      onClick={() => confirm(`¿Eliminar ${m.tipo === 'gasto' ? 'el gasto' : m.tipo === 'fiado' ? 'el fiado' : 'la venta'} «${m.concepto}» de ${fmtMoneda(m.monto)}?`) && quitar.mutate(m.id)}><Trash2 size={14} /></button>
                  ) : <span className="w-9" />}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

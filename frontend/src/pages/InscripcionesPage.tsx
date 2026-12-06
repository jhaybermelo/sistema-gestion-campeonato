import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Search, Smartphone, Trash2, Wallet } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha, fmtMoneda } from '../api/client'
import { useCategorias } from '../api/hooks'
import type { Abono, InscripcionEquipo, Inscripciones } from '../types'

type Filtro = 'todos' | 'pendientes' | 'pagadas'
const METODO: Record<Abono['metodo'], string> = { nequi: 'Nequi', efectivo: 'Efectivo' }
const ESTADO = {
  pagada: { txt: 'Pagada', cls: 'bg-emerald-100 text-emerald-800' },
  abono: { txt: 'Con abonos', cls: 'bg-amber-100 text-amber-800' },
  pendiente: { txt: 'Sin pagar', cls: 'bg-red-100 text-red-700' },
  sin_valor: { txt: 'Sin valor definido', cls: 'bg-slate-100 text-slate-600' },
} as const

const hoy = () => new Date().toLocaleDateString('en-CA')

/** Solo administradores: inscripción por equipo según el valor de su categoría, con abonos en Nequi o efectivo. */
export default function InscripcionesPage() {
  const qc = useQueryClient()
  const { data: categorias = [] } = useCategorias()
  const [cat, setCat] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState<number | null>(null)

  const { data, isLoading } = useQuery({ queryKey: ['inscripciones'], queryFn: async () => (await api.get<Inscripciones>('/inscripciones')).data })
  const refrescar = () => qc.invalidateQueries({ queryKey: ['inscripciones'] })

  const quitar = useMutation({
    mutationFn: async (id: number) => (await api.delete<InscripcionEquipo>(`/abonos/${id}`)).data,
    onSuccess: (f) => { refrescar(); toast.success(`Abono eliminado. Queda por pagar ${fmtMoneda(f.saldo)}`) },
    onError: errorToast,
  })

  const buscar = q.trim().toLowerCase()
  const equipos = (data?.equipos ?? []).filter((e) =>
    (!cat || String(e.categoria_id) === cat) &&
    (filtro === 'todos' || (filtro === 'pagadas' ? e.estado === 'pagada' : e.estado !== 'pagada')) &&
    (!buscar || e.equipo.toLowerCase().includes(buscar)))
  const sumar = (k: 'valor' | 'abonado' | 'saldo') => equipos.reduce((s, e) => s + e[k], 0)
  const porMetodo = (m: Abono['metodo']) => equipos.reduce((s, e) => s + e.abonos.filter((a) => a.metodo === m).reduce((t, a) => t + a.monto, 0), 0)

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold">Inscripciones</h2>
        <p className="text-sm text-slate-500">
          Cada equipo paga la inscripción de su categoría. Registra cada abono con su medio de pago y el sistema calcula cuánto queda por pagar.
          El valor se define en <b>Categorías</b>.
        </p>
      </div>

      <div className="card grid gap-3 sm:grid-cols-4">
        <div>
          <label className="lbl">Categoría</label>
          <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <div>
          <label className="lbl">Estado</label>
          <select className="input" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)}>
            <option value="todos">Todos</option>
            <option value="pendientes">Con saldo por pagar</option>
            <option value="pagadas">Pagadas</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="lbl">Buscar equipo</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input !pl-9" placeholder="Nombre del equipo" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="card !p-3"><div className="text-xs text-slate-500">Total inscripciones</div><div className="text-lg font-extrabold sm:text-2xl">{fmtMoneda(sumar('valor'))}</div></div>
        <div className="card !p-3">
          <div className="text-xs text-slate-500">Recaudado</div><div className="text-lg font-extrabold text-emerald-700 sm:text-2xl">{fmtMoneda(sumar('abonado'))}</div>
          <div className="text-[11px] text-slate-500">Nequi {fmtMoneda(porMetodo('nequi'))} · Efectivo {fmtMoneda(porMetodo('efectivo'))}</div>
        </div>
        <div className="card !p-3"><div className="text-xs text-slate-500">Por cobrar</div><div className="text-lg font-extrabold text-red-600 sm:text-2xl">{fmtMoneda(sumar('saldo'))}</div></div>
      </div>

      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {!isLoading && equipos.length === 0 && <div className="card py-10 text-center text-slate-500">No hay equipos con estos filtros.</div>}

      <div className="space-y-3">
        {equipos.map((e) => (
          <div key={e.equipo_id} className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">{e.equipo}</div>
                <div className="text-xs text-slate-500">{e.categoria ?? 'Sin categoría'}{e.grupo && ` · Grupo ${e.grupo}`}{!e.activo && ' · Inactivo'}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {e.valor > 0 && <span className="text-slate-500">Inscripción <b className="text-slate-800">{fmtMoneda(e.valor)}</b></span>}
                {e.abonado > 0 && <span className="text-slate-500">Abonado <b className="text-emerald-700">{fmtMoneda(e.abonado)}</b></span>}
                {e.valor > 0 && e.saldo > 0 && <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">Queda por pagar {fmtMoneda(e.saldo)}</span>}
                <span className={clsx('rounded px-2 py-0.5 text-xs font-bold', ESTADO[e.estado].cls)}>{ESTADO[e.estado].txt}</span>
                {e.saldo > 0 && (
                  <button className="btn btn-pri !py-2" onClick={() => setAbierto(abierto === e.equipo_id ? null : e.equipo_id)}>
                    <Wallet size={15} /> {abierto === e.equipo_id ? 'Cerrar' : 'Abonar'}
                  </button>
                )}
              </div>
            </div>

            {abierto === e.equipo_id && e.saldo > 0 && <FormAbono equipo={e} alGuardar={(f) => {
              refrescar()
              toast.success(f.saldo > 0 ? `Abono registrado. Queda por pagar ${fmtMoneda(f.saldo)}` : 'Abono registrado. ¡Inscripción pagada completa!', { duration: 5000 })
              setAbierto(null)
            }} />}
            {e.valor <= 0 && <p className="mt-2 text-xs text-slate-500">Define el valor de inscripción de la categoría en el menú Categorías para poder registrar abonos.</p>}

            {e.abonos.length > 0 && (
              <div className="mt-2 divide-y divide-slate-100">
                {e.abonos.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <span className="w-24 shrink-0 text-slate-500">{fmtFecha(a.fecha)}</span>
                    <span className="w-24 font-semibold">{fmtMoneda(a.monto)}</span>
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      {a.metodo === 'nequi' ? <Smartphone size={14} className="text-fuchsia-600" /> : <Banknote size={14} className="text-emerald-600" />} {METODO[a.metodo]}
                    </span>
                    <span className="min-w-[80px] flex-1 truncate text-xs text-slate-500">{a.nota}{a.registrado_por && ` · ${a.registrado_por}`}</span>
                    <button className="btn btn-sec btn-icon" title="Eliminar abono" aria-label="Eliminar abono" disabled={quitar.isPending}
                      onClick={() => confirm(`¿Eliminar el abono de ${fmtMoneda(a.monto)} (${METODO[a.metodo]}) de ${e.equipo}?`) && quitar.mutate(a.id)}>
                      <Trash2 size={14} />
                    </button>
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

function FormAbono({ equipo, alGuardar }: { equipo: InscripcionEquipo; alGuardar: (f: InscripcionEquipo) => void }) {
  const [monto, setMonto] = useState('')
  const [metodo, setMetodo] = useState<Abono['metodo']>('efectivo')
  const [fecha, setFecha] = useState(hoy())
  const [nota, setNota] = useState('')
  const valor = Number(monto) || 0
  const excede = valor > equipo.saldo

  const guardar = useMutation({
    mutationFn: async () => (await api.post<InscripcionEquipo>(`/equipos/${equipo.equipo_id}/abonos`, { monto: valor, metodo, fecha, nota })).data,
    onSuccess: alGuardar,
    onError: errorToast,
  })

  return (
    <form className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3" onSubmit={(ev) => { ev.preventDefault(); if (valor > 0 && !excede) guardar.mutate() }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="lbl" htmlFor={`monto-${equipo.equipo_id}`}>Valor del abono ($)</label>
          <input id={`monto-${equipo.equipo_id}`} className="input" type="number" min={1} step={1} inputMode="numeric" value={monto} onChange={(ev) => setMonto(ev.target.value)} autoFocus />
          <button type="button" className="mt-1 text-xs font-medium text-emerald-700 underline" onClick={() => setMonto(String(equipo.saldo))}>Pagar todo lo que falta ({fmtMoneda(equipo.saldo)})</button>
        </div>
        <div>
          <span className="lbl">Medio de pago</span>
          <div className="flex gap-2" role="group" aria-label="Medio de pago">
            {(['efectivo', 'nequi'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={metodo === m} onClick={() => setMetodo(m)} className={clsx('btn flex-1', metodo === m ? 'btn-pri' : 'btn-sec')}>
                {m === 'nequi' ? <Smartphone size={15} /> : <Banknote size={15} />} {METODO[m]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="lbl" htmlFor={`fecha-${equipo.equipo_id}`}>Fecha</label>
          <input id={`fecha-${equipo.equipo_id}`} className="input" type="date" value={fecha} max={hoy()} onChange={(ev) => setFecha(ev.target.value)} />
        </div>
      </div>
      <div>
        <label className="lbl" htmlFor={`nota-${equipo.equipo_id}`}>Nota (opcional)</label>
        <input id={`nota-${equipo.equipo_id}`} className="input" maxLength={200} placeholder="Ej: lo pagó el delegado" value={nota} onChange={(ev) => setNota(ev.target.value)} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={clsx('text-sm font-semibold', excede ? 'text-red-600' : 'text-slate-700')} aria-live="polite">
          {excede
            ? `El abono supera lo que falta por pagar (${fmtMoneda(equipo.saldo)})`
            : valor > 0 ? `Con este abono quedará por pagar ${fmtMoneda(equipo.saldo - valor)}` : `Falta por pagar ${fmtMoneda(equipo.saldo)}`}
        </p>
        <button className="btn btn-pri" disabled={valor <= 0 || excede || guardar.isPending}>Registrar abono</button>
      </div>
    </form>
  )
}

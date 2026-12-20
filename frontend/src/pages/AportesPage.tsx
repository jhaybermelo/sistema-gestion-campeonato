import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Gift, Pencil, Plus, Smartphone, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha, fmtMoneda } from '../api/client'
import GastosFondo from '../components/GastosFondo'
import { hoy, METODO } from '../components/FormAbono'
import type { Aporte, Aportes } from '../types'

type Datos = { aportante: string; monto: number; metodo: Aporte['metodo']; fecha: string; nota: string }

function FormAporte({ inicial, cancelar, alGuardar }: { inicial?: Aporte; cancelar?: () => void; alGuardar: () => void }) {
  const [aportante, setAportante] = useState(inicial?.aportante ?? '')
  const [monto, setMonto] = useState(inicial ? String(inicial.monto) : '')
  const [metodo, setMetodo] = useState<Aporte['metodo']>(inicial?.metodo ?? 'efectivo')
  const [fecha, setFecha] = useState(inicial?.fecha ?? hoy())
  const [nota, setNota] = useState(inicial?.nota ?? '')
  const id = (c: string) => `ap-${inicial?.id ?? 'nuevo'}-${c}`
  const valido = aportante.trim() !== '' && Number(monto) > 0

  const guardar = useMutation({
    mutationFn: async () => {
      const d: Datos = { aportante, monto: Number(monto), metodo, fecha, nota }
      return inicial ? (await api.put(`/aportes/${inicial.id}`, d)).data : (await api.post('/aportes', d)).data
    },
    onSuccess: () => {
      toast.success(inicial ? 'Aporte actualizado' : 'Aporte registrado')
      if (!inicial) { setAportante(''); setMonto(''); setNota('') }
      alGuardar()
    },
    onError: errorToast,
  })

  return (
    <form className="space-y-3 rounded-xl bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); if (valido) guardar.mutate() }}>
      <div className="grid gap-3 sm:grid-cols-6">
        <div className="sm:col-span-3">
          <label className="lbl" htmlFor={id('aportante')}>Quién aporta</label>
          <input id={id('aportante')} className="input" maxLength={100} placeholder="Persona o empresa" value={aportante} onChange={(e) => setAportante(e.target.value)} autoFocus={!!inicial} />
        </div>
        <div className="sm:col-span-2">
          <label className="lbl" htmlFor={id('monto')}>Valor ($)</label>
          <input id={id('monto')} className="input" type="number" min={1} step={1} inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} />
        </div>
        <div>
          <label className="lbl" htmlFor={id('fecha')}>Fecha</label>
          <input id={id('fecha')} className="input" type="date" value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)} />
        </div>
      </div>
      <div>
        <label className="lbl" htmlFor={id('nota')}>Nota (opcional)</label>
        <input id={id('nota')} className="input" maxLength={200} placeholder="Ej: para el trofeo del campeón" value={nota} onChange={(e) => setNota(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2" role="group" aria-label="Medio de pago del aporte">
          {(['efectivo', 'nequi'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={metodo === m} onClick={() => setMetodo(m)} className={clsx('btn', metodo === m ? 'btn-pri' : 'btn-sec')}>
              {m === 'nequi' ? <Smartphone size={15} /> : <Banknote size={15} />} {METODO[m]}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          {cancelar && <button type="button" className="btn btn-sec" onClick={cancelar}>Cancelar</button>}
          <button className="btn btn-pri" disabled={!valido || guardar.isPending}>{inicial ? 'Guardar cambios' : 'Registrar aporte'}</button>
        </div>
      </div>
    </form>
  )
}

/** Administrador y ventas: aportes de personas o empresas para la premiación del evento, y en qué se gastan. */
export default function AportesPage() {
  const qc = useQueryClient()
  const [nuevo, setNuevo] = useState(false)
  const [editando, setEditando] = useState<number | null>(null)
  const { data, isLoading } = useQuery({ queryKey: ['aportes'], queryFn: async () => (await api.get<Aportes>('/aportes')).data })
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['aportes'] }); qc.invalidateQueries({ queryKey: ['caja'] }) }

  const quitar = useMutation({
    mutationFn: (id: number) => api.delete(`/aportes/${id}`),
    onSuccess: () => { refrescar(); toast.success('Aporte eliminado') },
    onError: errorToast,
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold"><Gift size={22} /> Aportes para la premiación</h2>
          <p className="text-sm text-slate-500">Dinero que aportan personas o empresas para los premios del evento. Va aparte de la caja menor.</p>
        </div>
        <button className="btn btn-pri" onClick={() => setNuevo(!nuevo)}><Plus size={16} /> {nuevo ? 'Cerrar' : 'Registrar aporte'}</button>
      </div>

      {nuevo && <div className="card"><FormAporte alGuardar={refrescar} /></div>}

      <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-900 p-3 text-center text-white">
        <div><div className="text-xs text-slate-300">Aportado</div><div className="font-extrabold sm:text-xl">{fmtMoneda(data?.total ?? 0)}</div></div>
        <div><div className="text-xs text-slate-300">Efectivo</div><div className="font-extrabold sm:text-xl">{fmtMoneda(data?.por_metodo.efectivo ?? 0)}</div></div>
        <div><div className="text-xs text-slate-300">Nequi</div><div className="font-extrabold sm:text-xl">{fmtMoneda(data?.por_metodo.nequi ?? 0)}</div></div>
      </div>

      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {data && data.aportes.length === 0 && <div className="card py-10 text-center text-slate-500">Aún no hay aportes registrados.</div>}
      {data && data.aportes.length > 0 && (
        <div className="card divide-y divide-slate-100">
          {data.aportes.map((a) => editando === a.id ? (
            <div key={a.id} className="py-2"><FormAporte inicial={a} cancelar={() => setEditando(null)} alGuardar={() => { setEditando(null); refrescar() }} /></div>
          ) : (
            <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="w-20 text-slate-500">{fmtFecha(a.fecha)}</span>
              <span className="min-w-[140px] flex-1">
                <span className="font-semibold">{a.aportante}</span>
                {a.nota && <span className="block text-xs text-slate-500">{a.nota}</span>}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">{a.metodo === 'nequi' ? <Smartphone size={13} /> : <Banknote size={13} />} {METODO[a.metodo]}</span>
              <span className="w-28 text-right font-semibold text-emerald-700">{fmtMoneda(a.monto)}</span>
              <button className="btn btn-sec btn-icon" title="Editar" aria-label={`Editar aporte de ${a.aportante}`} onClick={() => setEditando(a.id)}><Pencil size={14} /></button>
              <button className="btn btn-sec btn-icon" title="Eliminar" aria-label={`Eliminar aporte de ${a.aportante}`} disabled={quitar.isPending}
                onClick={() => confirm(`¿Eliminar el aporte de ${a.aportante} por ${fmtMoneda(a.monto)}?`) && quitar.mutate(a.id)}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}

      {data && <GastosFondo fondo="premiacion" recaudado={data.total} porMetodo={data.por_metodo} />}
    </div>
  )
}

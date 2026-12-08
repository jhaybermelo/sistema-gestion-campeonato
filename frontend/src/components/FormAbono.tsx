import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Banknote, Smartphone } from 'lucide-react'
import clsx from 'clsx'
import { errorToast, fmtMoneda } from '../api/client'
import { ACEPTA } from './Soporte'
import type { Abono } from '../types'

export const METODO: Record<Abono['metodo'], string> = { nequi: 'Nequi', efectivo: 'Efectivo' }
export const hoy = () => new Date().toLocaleDateString('en-CA')

/** Formulario de abono (valor, medio de pago, fecha, nota) que anticipa cuánto quedará por pagar. */
export default function FormAbono({ id, saldo, enviar, alGuardar, inicial, cancelar, conSoporte }: {
  id: number | string
  saldo: number  // lo máximo que se puede abonar (al editar, incluye el valor del propio abono)
  inicial?: Abono  // si viene, se está editando ese abono
  cancelar?: () => void
  conSoporte?: boolean  // permite adjuntar el comprobante al registrar
  enviar: (d: { monto: number; metodo: Abono['metodo']; fecha: string; nota: string }, soporte: File | null) => Promise<{ saldo: number }>
  alGuardar: (r: { saldo: number }) => void
}) {
  const [monto, setMonto] = useState(inicial ? String(inicial.monto) : '')
  const [metodo, setMetodo] = useState<Abono['metodo']>(inicial?.metodo ?? 'efectivo')
  const [fecha, setFecha] = useState(inicial?.fecha ?? hoy())
  const [nota, setNota] = useState(inicial?.nota ?? '')
  const [soporte, setSoporte] = useState<File | null>(null)
  const valor = Number(monto) || 0
  const excede = valor > saldo

  const guardar = useMutation({
    mutationFn: () => enviar({ monto: valor, metodo, fecha, nota }, soporte),
    onSuccess: alGuardar,
    onError: errorToast,
  })

  return (
    <form className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3" onSubmit={(ev) => { ev.preventDefault(); if (valor > 0 && !excede) guardar.mutate() }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="lbl" htmlFor={`monto-${id}`}>Valor del abono ($)</label>
          <input id={`monto-${id}`} className="input" type="number" min={1} step={1} inputMode="numeric" value={monto} onChange={(ev) => setMonto(ev.target.value)} autoFocus />
          <button type="button" className="mt-1 text-xs font-medium text-emerald-700 underline" onClick={() => setMonto(String(saldo))}>Pagar todo lo que falta ({fmtMoneda(saldo)})</button>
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
          <label className="lbl" htmlFor={`fecha-${id}`}>Fecha</label>
          <input id={`fecha-${id}`} className="input" type="date" value={fecha} max={hoy()} onChange={(ev) => setFecha(ev.target.value)} />
        </div>
      </div>
      <div>
        <label className="lbl" htmlFor={`nota-${id}`}>Nota (opcional)</label>
        <input id={`nota-${id}`} className="input" maxLength={200} placeholder="Ej: lo pagó el delegado" value={nota} onChange={(ev) => setNota(ev.target.value)} />
      </div>
      {conSoporte && (
        <div>
          <label className="lbl" htmlFor={`soporte-${id}`}>Soporte (opcional): foto o PDF del comprobante</label>
          <input id={`soporte-${id}`} className="input" type="file" accept={ACEPTA} onChange={(ev) => setSoporte(ev.target.files?.[0] ?? null)} />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={clsx('text-sm font-semibold', excede ? 'text-red-600' : 'text-slate-700')} aria-live="polite">
          {excede
            ? `El abono supera lo que falta por pagar (${fmtMoneda(saldo)})`
            : valor > 0 ? `Con este abono quedará por pagar ${fmtMoneda(saldo - valor)}` : `Falta por pagar ${fmtMoneda(saldo)}`}
        </p>
        <div className="flex gap-2">
          {cancelar && <button type="button" className="btn btn-sec" onClick={cancelar}>Cancelar</button>}
          <button className="btn btn-pri" disabled={valor <= 0 || excede || guardar.isPending}>{inicial ? 'Guardar cambios' : 'Registrar abono'}</button>
        </div>
      </div>
    </form>
  )
}

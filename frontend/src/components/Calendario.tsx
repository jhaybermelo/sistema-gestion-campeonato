import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import clsx from 'clsx'

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const SEMANA = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** Botón que despliega un calendario; los días con partidos se marcan con su cantidad. */
export default function Calendario({ valor, onElegir, cuenta }: { valor: string; onElegir: (iso: string) => void; cuenta: Map<string, number> }) {
  const hoy = new Date().toLocaleDateString('en-CA')
  const base = valor || hoy
  const [abierto, setAbierto] = useState(false)
  const [anio, setAnio] = useState(Number(base.slice(0, 4)))
  const [mes, setMes] = useState(Number(base.slice(5, 7)) - 1)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierto) return
    const fuera = (ev: PointerEvent) => { if (!ref.current?.contains(ev.target as Node)) setAbierto(false) }
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAbierto(false) }
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', tecla) }
  }, [abierto])

  const mover = (delta: number) => {
    const f = new Date(anio, mes + delta, 1)
    setAnio(f.getFullYear()); setMes(f.getMonth())
  }
  const abrir = () => {
    if (!abierto) { setAnio(Number(base.slice(0, 4))); setMes(Number(base.slice(5, 7)) - 1) }
    setAbierto(!abierto)
  }
  const primero = (new Date(anio, mes, 1).getDay() + 6) % 7 // semana desde el lunes
  const dias = new Date(anio, mes + 1, 0).getDate()
  const etiqueta = valor
    ? new Date(`${valor}T12:00:00`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' })
    : 'Elegir día'

  return (
    <div ref={ref} className="sm:relative">
      <button type="button" onClick={abrir} aria-haspopup="dialog" aria-expanded={abierto} className={clsx('btn !py-1.5', valor ? 'btn-pri' : 'btn-sec')}>
        <CalendarDays size={16} /> {etiqueta}
      </button>
      {abierto && (
        <div role="dialog" aria-label="Calendario de partidos" className="absolute inset-x-0 top-full z-30 mt-1 rounded-xl sm:inset-x-auto sm:left-0 sm:w-76 bg-white p-3 shadow-lg ring-1 ring-slate-200">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="Mes anterior" onClick={() => mover(-1)} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-slate-100"><ChevronLeft size={18} /></button>
            <b className="text-sm">{MESES[mes]} {anio}</b>
            <button type="button" aria-label="Mes siguiente" onClick={() => mover(1)} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-slate-100"><ChevronRight size={18} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-slate-400">
            {SEMANA.map((d, i) => <span key={i} className="py-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: primero }, (_, i) => <span key={`v${i}`} />)}
            {Array.from({ length: dias }, (_, i) => {
              const d = i + 1, f = iso(anio, mes, d), n = cuenta.get(f) ?? 0
              return (
                <button
                  key={f}
                  type="button"
                  aria-label={`${d} de ${MESES[mes]}${n ? `, ${n} partido${n > 1 ? 's' : ''}` : ''}`}
                  onClick={() => { onElegir(f); setAbierto(false) }}
                  className={clsx(
                    'relative flex h-10 flex-col items-center justify-center rounded-lg text-sm',
                    f === valor ? 'bg-emerald-600 font-bold text-white' : n ? 'bg-emerald-50 font-semibold text-emerald-900 hover:bg-emerald-100' : 'text-slate-500 hover:bg-slate-100',
                    f === hoy && f !== valor && 'ring-1 ring-slate-400',
                  )}
                >
                  {d}
                  {n > 0 && <span className={clsx('absolute bottom-0.5 text-[10px] leading-none', f === valor ? 'text-white/90' : 'text-emerald-700')}>{n}</span>}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-center text-xs text-slate-500">Los días en verde tienen partidos (el número indica cuántos).</p>
        </div>
      )}
    </div>
  )
}

import type { Categoria } from '../types'

/** Un partido en la programación impresa. */
export interface FilaProgramacion {
  id: number
  fecha: string // YYYY-MM-DD
  hora: string | null // HH:MM
  local: string
  visitante: string
  categoria: string | null
  rama: Categoria['rama'] | null
  grupo: string // letra del grupo o la fase (Semifinal, Final…)
  cancha: string
}

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const RAMA: Record<string, string> = { masculina: 'MASC.', femenina: 'FEM.', mixta: 'MIXTA' }

/** «LUNES 14 DE NOVIEMBRE DE 2022» */
export function fechaLarga(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`.toUpperCase()
}

/** «18:45» → «6:45 P.M.» */
export function hora12(h: string | null): string {
  if (!h) return 'Por definir'
  const [hh, mm] = h.split(':').map(Number)
  return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'A.M.' : 'P.M.'}`
}

const RAMA_TXT: Record<string, string> = { masculina: 'Masculina', femenina: 'Femenina', mixta: 'Mixta' }

/** Descarga la programación en JSON (un bloque por día), pensado para pasarlo a una IA y generar el flyer. */
export function descargarJson(campeonato: string, filas: FilaProgramacion[], nombre = 'programacion') {
  const orden = [...filas].sort((a, b) => `${a.fecha} ${a.hora ?? '99'}`.localeCompare(`${b.fecha} ${b.hora ?? '99'}`) || a.id - b.id)
  const dias = [...new Set(orden.map((f) => f.fecha))].map((fecha) => ({
    fecha,
    dia: fechaLarga(fecha),
    partidos: orden.filter((f) => f.fecha === fecha).map((f) => ({
      hora: hora12(f.hora),
      hora_24h: f.hora,
      equipo_local: f.local,
      equipo_visitante: f.visitante,
      rama: f.rama ? RAMA_TXT[f.rama] : '',
      categoria: f.categoria ?? '',
      grupo_o_fase: f.grupo,
      cancha: f.cancha,
    })),
  }))
  const blob = new Blob([JSON.stringify({ campeonato, tipo: 'programacion', dias }, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${nombre}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

/** Encabezado de los reportes: el definido en Ajustes o, si está vacío, el nombre del campeonato. */
export function Encabezado({ titulo, subtitulo }: { titulo: string; subtitulo?: string }) {
  return (
    <header className="mb-4 text-center">
      <h1 className="text-xl font-extrabold uppercase tracking-wide">{titulo}</h1>
      {subtitulo && <p className="text-base font-semibold uppercase">{subtitulo}</p>}
    </header>
  )
}

/** Programación agrupada por día, con el formato HORA · EQUIPO · Vs · EQUIPO · RAMA · CATEG. · GRUPO. */
export default function ProgramacionDias({ filas }: { filas: FilaProgramacion[] }) {
  const orden = [...filas].sort((a, b) => `${a.fecha} ${a.hora ?? '99'}`.localeCompare(`${b.fecha} ${b.hora ?? '99'}`) || a.id - b.id)
  const dias = [...new Set(orden.map((f) => f.fecha))]
  const conRama = filas.some((f) => f.rama)
  const conCancha = filas.some((f) => f.cancha)
  const cols = 6 + (conRama ? 1 : 0) + (conCancha ? 1 : 0)
  const c = 'border border-black px-1.5 py-1 break-words'
  const th = `${c} font-extrabold uppercase`

  const detalle = (f: FilaProgramacion) =>
    [f.rama ? RAMA[f.rama] : '', f.categoria ?? '', f.grupo && (f.grupo.length === 1 ? `Grupo ${f.grupo}` : f.grupo), f.cancha].filter(Boolean).join(' · ')

  return (
    <div className="space-y-4">
      {dias.map((d) => (
        <div key={d} className="break-inside-avoid">
          {/* Celular: una tarjeta por partido (la tabla de 7 columnas no cabe). Al imprimir siempre sale la tabla. */}
          <div className="overflow-hidden rounded-lg border-2 border-black sm:hidden print:hidden">
            <h3 className="border-b-2 border-black px-2 py-1.5 text-center text-sm font-extrabold">{fechaLarga(d)}</h3>
            {orden.filter((f) => f.fecha === d).map((f) => (
              <div key={f.id} className="flex gap-3 border-b border-black px-3 py-2 last:border-b-0">
                <div className="w-16 shrink-0 text-sm font-bold">{hora12(f.hora)}</div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold uppercase">{f.local} <span className="font-bold normal-case">Vs</span> {f.visitante}</p>
                  <p className="text-xs uppercase text-slate-600">{detalle(f)}</p>
                </div>
              </div>
            ))}
          </div>

          <table className="hidden w-full table-fixed border-collapse border-2 border-black text-xs sm:table print:table">
            <colgroup>
              <col className="w-20" /><col /><col className="w-10" /><col />
              {conRama && <col className="w-16" />}<col className="w-28" /><col className="w-16" />{conCancha && <col className="w-28" />}
            </colgroup>
            <thead>
              <tr><th colSpan={cols} className={`${c} border-b-2 text-sm font-extrabold`}>{fechaLarga(d)}</th></tr>
              <tr>
                <th className={`${th} text-left`}>Hora</th>
                <th className={`${th} text-left`}>Equipo</th>
                <th className={th} />
                <th className={`${th} text-left`}>Equipo</th>
                {conRama && <th className={th}>Rama</th>}
                <th className={th}>Categ.</th>
                <th className={th}>Grupo</th>
                {conCancha && <th className={th}>Cancha</th>}
              </tr>
            </thead>
            <tbody>
              {orden.filter((f) => f.fecha === d).map((f) => (
                <tr key={f.id}>
                  <td className={`${c} whitespace-nowrap font-semibold`}>{hora12(f.hora)}</td>
                  <td className={`${c} font-semibold uppercase`}>{f.local}</td>
                  <td className={`${c} text-center font-bold`}>Vs</td>
                  <td className={`${c} font-semibold uppercase`}>{f.visitante}</td>
                  {conRama && <td className={`${c} text-center uppercase`}>{f.rama ? RAMA[f.rama] : ''}</td>}
                  <td className={`${c} text-center uppercase`}>{f.categoria ?? ''}</td>
                  <td className={`${c} text-center uppercase`}>{f.grupo}</td>
                  {conCancha && <td className={`${c} text-center`}>{f.cancha}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

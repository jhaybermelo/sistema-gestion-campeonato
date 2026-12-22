import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { api, fmtFecha } from '../api/client'
import { useCategorias } from '../api/hooks'
import ProgramacionDias, { descargarJson, Encabezado, type FilaProgramacion } from '../components/ProgramacionDias'
import type { Config, LlaveReservada, PartidoResumen } from '../types'

/** Programación de todas las categorías por día, lista para imprimir o guardar en PDF. */
export default function ProgramacionReportePage() {
  const [params, setParams] = useSearchParams()
  const hoy = new Date().toLocaleDateString('en-CA')
  const desde = params.get('desde') ?? hoy
  const hasta = params.get('hasta') ?? ''
  const cat = params.get('cat') ?? ''
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); n.set(k, v); setParams(n, { replace: true }) }

  const { data: partidos, isError } = useQuery({ queryKey: ['partidos'], queryFn: async () => (await api.get<PartidoResumen[]>('/partidos')).data })
  // Llaves de eliminación directa con horario pero sin equipos todavía («Ganador llave 1 vs Ganador llave 2»)
  const { data: llaves = [] } = useQuery({ queryKey: ['cruces-programacion'], queryFn: async () => (await api.get<LlaveReservada[]>('/cruces/programacion')).data })
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  const { data: categorias = [] } = useCategorias()
  if (isError) return <p className="p-6 text-red-600">No se pudo cargar la programación.</p>
  if (!partidos) return <p className="p-6">Cargando programación…</p>

  const ramaDe = new Map(categorias.map((c) => [c.id, c.rama]))
  const filas: FilaProgramacion[] = partidos
    .filter((p) => (!desde || p.fecha >= desde) && (!hasta || p.fecha <= hasta) && (!cat || String(p.categoria_id) === cat))
    .map((p) => ({
      id: p.id, fecha: p.fecha, hora: p.hora, local: p.local, visitante: p.visitante, cancha: p.cancha,
      categoria: p.categoria, rama: p.categoria_id ? ramaDe.get(p.categoria_id) ?? null : null,
      grupo: p.grupo ?? (p.fase === 'grupos' ? '' : p.fase_nombre),
    }))
  filas.push(...llaves
    .filter((l) => (!desde || l.fecha >= desde) && (!hasta || l.fecha <= hasta) && (!cat || String(l.categoria_id) === cat))
    .map((l) => ({
      id: -l.reserva_id, fecha: l.fecha, hora: l.hora, local: l.local, visitante: l.visitante, cancha: l.cancha,
      categoria: l.categoria, rama: ramaDe.get(l.categoria_id) ?? null, grupo: l.fase_nombre,
    })))
  const titulo = cfg?.encabezado_derrotero?.trim() || cfg?.nombre || 'Campeonato'
  const catNombre = categorias.find((c) => String(c.id) === cat)?.nombre

  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-black">
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg bg-slate-100 p-3 print:hidden">
        <div><label className="lbl">Desde</label><input type="date" className="input" value={desde} onChange={(e) => poner('desde', e.target.value)} /></div>
        <div><label className="lbl">Hasta</label><input type="date" className="input" value={hasta} onChange={(e) => poner('hasta', e.target.value)} /></div>
        <div><label className="lbl">Categoría</label>
          <select className="input" value={cat} onChange={(e) => poner('cat', e.target.value)}>
            <option value="">Todas</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <button className="btn btn-sec ml-auto" disabled={!filas.length} onClick={() => descargarJson(titulo, filas, `programacion-${desde || 'todo'}${hasta && hasta !== desde ? `_a_${hasta}` : ''}`)}><Download size={16} /> Descargar JSON</button>
        <button className="btn btn-pri" onClick={() => window.print()}><Printer size={16} /> Imprimir / Guardar PDF</button>
      </div>

      <Encabezado titulo={titulo} subtitulo={`Programación${catNombre ? ` · ${catNombre}` : ''}`} />
      {filas.length ? (
        <ProgramacionDias filas={filas} />
      ) : (
        <p className="py-10 text-center text-slate-500">
          No hay partidos {desde || hasta ? `entre el ${desde ? fmtFecha(desde) : 'inicio'} y el ${hasta ? fmtFecha(hasta) : 'final'}` : 'programados'}.
        </p>
      )}
    </div>
  )
}

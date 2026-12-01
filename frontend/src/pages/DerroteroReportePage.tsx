import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { api, fmtFecha } from '../api/client'
import type { Config, CruceDerrotero, Derrotero } from '../types'

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const diaSemana = (iso: string) => DIAS[new Date(`${iso}T12:00:00`).getDay()]

/** Local y visitante como quedaron en el partido (pudo crearse invertido respecto al derrotero). */
function lados(c: CruceDerrotero): [string, string] {
  return c.partido && c.partido.local_id !== c.local_id ? [c.visitante, c.local] : [c.local, c.visitante]
}

function resultado(c: CruceDerrotero): string {
  const p = c.partido
  if (!p) return ''
  if (p.estado === 'finalizado') return `${p.goles_local} - ${p.goles_visitante}`
  return p.estado === 'en_juego' ? 'En juego' : ''
}

/** Reporte imprimible del derrotero (se guarda como PDF desde el diálogo de impresión). */
export default function DerroteroReportePage() {
  const cat = useParams().cat
  const [params] = useSearchParams()
  const eqId = Number(params.get('equipo')) || null
  const { data, isError } = useQuery({ queryKey: ['derrotero', cat], queryFn: async () => (await api.get<Derrotero>(`/derrotero/${cat}`)).data, retry: false })
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  if (isError) return <p className="p-6 text-red-600">No se pudo abrir el derrotero: la categoría no existe o no es de tus equipos.</p>
  if (!data) return <p className="p-6">Cargando derrotero…</p>

  const delEquipo = (c: CruceDerrotero) => !eqId || c.local_id === eqId || c.visitante_id === eqId
  const nombreEquipo = data.grupos.flatMap((g) => g.equipos).find((e) => e.id === eqId)?.nombre
  const grupos = data.grupos.filter((g) => !eqId || g.equipos.some((e) => e.id === eqId))

  // Partidos programados, por día y hora
  const programados = grupos.flatMap((g) => g.fechas.flatMap((f) => f.cruces.filter((c) => c.partido && delEquipo(c)).map((c) => ({ c, g: g.grupo, f: f.numero }))))
    .sort((a, b) => `${a.c.partido!.fecha} ${a.c.partido!.hora ?? '99'}`.localeCompare(`${b.c.partido!.fecha} ${b.c.partido!.hora ?? '99'}`))
  const dias = [...new Set(programados.map((x) => x.c.partido!.fecha))]

  const celda = 'border border-black px-2 py-1'
  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-black">
      <div className="mb-4 flex justify-end print:hidden">
        <button className="btn btn-pri" onClick={() => window.print()}><Printer size={16} /> Imprimir / Guardar PDF</button>
      </div>
      <h1 className="text-center text-xl font-bold uppercase">{cfg?.nombre ?? 'Campeonato'}</h1>
      <h2 className="text-center text-lg font-semibold">Derrotero — Fase de grupos</h2>
      <p className="mb-4 text-center text-sm">
        Categoría: <b>{data.categoria}</b>{nombreEquipo && <> · Equipo: <b>{nombreEquipo}</b></>} · Generado el {fmtFecha(new Date().toLocaleDateString('en-CA'))}
      </p>

      {grupos.map((g) => (
        <section key={g.grupo ?? 'unico'} className="mb-6">
          <h3 className="mb-1 text-base font-bold">
            {g.grupo ? `Grupo ${g.grupo}` : data.categoria}{' '}
            <span className="ml-2 text-sm font-normal">({g.programados} de {g.total} partidos programados)</span>
          </h3>
          {!nombreEquipo && <p className="mb-1 text-xs">Equipos: {g.equipos.map((e) => e.nombre).join(', ')}</p>}
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100">
                <th className={`${celda} w-12`}>Fecha</th><th className={`${celda} text-left`}>Partido</th><th className={`${celda} w-36`}>Día</th>
                <th className={`${celda} w-14`}>Hora</th><th className={`${celda} w-28 text-left`}>Cancha</th><th className={`${celda} w-20`}>Resultado</th>
              </tr>
            </thead>
            {g.fechas.map((f) => {
              const cruces = f.cruces.filter(delEquipo)
              const descansa = f.descansa && (!eqId || f.descansa_id === eqId) ? f.descansa : null
              if (!cruces.length && !descansa) return null
              const filas = cruces.length + (descansa ? 1 : 0)
              return (
                <tbody key={f.numero} className="break-inside-avoid">
                  {cruces.map((c, i) => {
                    const [loc, vis] = lados(c)
                    const p = c.partido
                    return (
                      <tr key={`${c.local_id}-${c.visitante_id}`}>
                        {i === 0 && <td rowSpan={filas} className={`${celda} text-center font-bold`}>{f.numero}</td>}
                        <td className={celda}>{loc} <span className="text-slate-500">vs</span> {vis}</td>
                        <td className={`${celda} text-center`}>{p ? `${diaSemana(p.fecha)} ${fmtFecha(p.fecha)}` : <i className="text-slate-500">Por programar</i>}</td>
                        <td className={`${celda} text-center`}>{p?.hora ?? ''}</td>
                        <td className={celda}>{p?.cancha ?? ''}</td>
                        <td className={`${celda} text-center font-bold`}>{resultado(c)}</td>
                      </tr>
                    )
                  })}
                  {descansa && (
                    <tr>
                      {!cruces.length && <td className={`${celda} text-center font-bold`}>{f.numero}</td>}
                      <td colSpan={5} className={`${celda} italic`}>Descansa: {descansa}</td>
                    </tr>
                  )}
                </tbody>
              )
            })}
          </table>
        </section>
      ))}

      {dias.length > 0 && (
        <section className="break-before-page">
          <h3 className="mb-2 text-base font-bold">Programación por día</h3>
          {dias.map((d) => (
            <div key={d} className="mb-4 break-inside-avoid">
              <h4 className="mb-1 text-sm font-bold">{diaSemana(d)} {fmtFecha(d)}</h4>
              <table className="w-full table-fixed border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100">
                    <th className={`${celda} w-14`}>Hora</th><th className={`${celda} text-left`}>Partido</th>
                    {data.num_grupos > 1 && <th className={`${celda} w-14`}>Grupo</th>}<th className={`${celda} w-14`}>Fecha</th>
                    <th className={`${celda} w-28 text-left`}>Cancha</th><th className={`${celda} w-20`}>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {programados.filter((x) => x.c.partido!.fecha === d).map(({ c, g, f }) => {
                    const [loc, vis] = lados(c)
                    return (
                      <tr key={c.partido!.id}>
                        <td className={`${celda} text-center`}>{c.partido!.hora ?? '—'}</td>
                        <td className={celda}>{loc} <span className="text-slate-500">vs</span> {vis}</td>
                        {data.num_grupos > 1 && <td className={`${celda} text-center`}>{g}</td>}
                        <td className={`${celda} text-center`}>{f}</td>
                        <td className={celda}>{c.partido!.cancha}</td>
                        <td className={`${celda} text-center font-bold`}>{resultado(c)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

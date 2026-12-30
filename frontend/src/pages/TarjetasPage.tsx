import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, Search, Undo2 } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast, fmtFecha, fmtMoneda, fmtTiempo } from '../api/client'
import { useCategorias } from '../api/hooks'
import { useAuth } from '../auth'
import { MOTIVO } from '../eventos'
import type { TarjetaFila } from '../types'
import { useFiltroUrl } from '../filtroUrl'
import Compartir from '../components/Compartir'

type Estado = 'pendientes' | 'pagadas' | 'todas'

interface Grupo { jugadorId: number; numero: number | null; nombre: string; equipo: string; categoria: string | null; filas: TarjetaFila[] }

/** Jugadores con tarjetas amarillas, azules y rojas. El administrador registra los pagos; los demás (con o sin usuario) solo consultan. */
export default function TarjetasPage() {
  const qc = useQueryClient()
  const { esAdmin } = useAuth()
  const { data: categorias = [] } = useCategorias()
  const [cat, setCat] = useFiltroUrl('cat')
  const [estado, setEstado] = useFiltroUrl('estado', 'pendientes') as [Estado, (v: string) => void]
  const [q, setQ] = useFiltroUrl('q')
  const [eq, setEq] = useFiltroUrl('eq')

  const { data: filas = [], isLoading } = useQuery({
    queryKey: ['tarjetas', cat, estado, esAdmin],
    queryFn: async () => (await api.get<TarjetaFila[]>(esAdmin ? '/tarjetas' : '/publico/tarjetas', { params: { estado, ...(cat ? { categoria_id: cat } : {}) } })).data,
  })
  const marcar = useMutation({
    mutationFn: async (v: { ids: number[]; pagada: boolean }) => (await api.post('/tarjetas/marcar', v)).data,
    onSuccess: (_, v) => {
      qc.invalidateQueries({ queryKey: ['tarjetas'] })
      qc.invalidateQueries({ queryKey: ['tarjetas-pendientes'] })
      toast.success(v.pagada ? (v.ids.length > 1 ? 'Tarjetas marcadas como pagadas' : 'Tarjeta marcada como pagada') : 'Pago quitado: el jugador vuelve a quedar bloqueado')
    },
    onError: errorToast,
  })

  const buscar = q.trim().toLowerCase()
  const equipos = [...new Map(filas.map((f) => [f.equipo_id, f.equipo])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const visibles = filas.filter((f) => (!eq || String(f.equipo_id) === eq) && (!buscar || f.nombre.toLowerCase().includes(buscar) || f.equipo.toLowerCase().includes(buscar) || String(f.numero) === buscar))
  const grupos = new Map<number, Grupo>()
  for (const f of visibles) {
    const g = grupos.get(f.jugador_id) ?? { jugadorId: f.jugador_id, numero: f.numero, nombre: f.nombre, equipo: f.equipo, categoria: f.categoria, filas: [] }
    g.filas.push(f)
    grupos.set(f.jugador_id, g)
  }
  const lista = [...grupos.values()].sort((a, b) => a.equipo.localeCompare(b.equipo) || a.nombre.localeCompare(b.nombre))

  const pendiente = visibles.filter((f) => !f.pagada).reduce((s, f) => s + f.valor, 0)
  const pagado = visibles.filter((f) => f.pagada).reduce((s, f) => s + f.valor, 0)
  const bloqueados = new Set(visibles.filter((f) => !f.pagada).map((f) => f.jugador_id)).size

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between gap-2"><h2 className="text-xl font-bold">Tarjetas</h2><Compartir /></div>
        <p className="text-sm text-slate-500">
          Jugadores con tarjetas amarillas, azules y rojas. Mientras una tarjeta no esté pagada, el jugador no puede jugar su siguiente partido.
          {esAdmin && <> El valor de cada tarjeta se define en <b>Ajustes</b>.</>}
        </p>
      </div>

      <div className="card grid gap-3 sm:grid-cols-4">
        <div>
          <label className="lbl">Categoría</label>
          <select className="input" value={cat} onChange={(e) => { setCat(e.target.value); setEq('') }}>
            <option value="">Todas</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <div>
          <label className="lbl">Estado</label>
          <select className="input" value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="pendientes">Pendientes de pago</option>
            <option value="pagadas">Pagadas</option>
            <option value="todas">Todas</option>
          </select>
        </div>
        <div>
          <label className="lbl">Equipo</label>
          <select className="input" value={eq} onChange={(e) => setEq(e.target.value)}>
            <option value="">Todos</option>
            {equipos.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </div>
        <div className="sm:col-span-4">
          <label className="lbl">Buscar jugador o equipo</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input !pl-9" placeholder={esAdmin ? 'Nombre, número o equipo' : 'Nombre o equipo'} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </div>

      <div className={clsx('grid gap-3 text-center', esAdmin ? 'grid-cols-3' : 'grid-cols-1')}>
        {esAdmin && <>
        <div className="card !p-3"><div className="text-xs text-slate-500">Por cobrar</div><div className="text-lg font-extrabold text-red-600 sm:text-2xl">{fmtMoneda(pendiente)}</div></div>
        <div className="card !p-3"><div className="text-xs text-slate-500">Cobrado</div><div className="text-lg font-extrabold text-emerald-700 sm:text-2xl">{fmtMoneda(pagado)}</div></div>
        </>}
        <div className="card !p-3"><div className="text-xs text-slate-500">Jugadores bloqueados</div><div className="text-lg font-extrabold sm:text-2xl">{bloqueados}</div></div>
      </div>

      {isLoading && <p className="text-slate-500">Cargando…</p>}
      {!isLoading && lista.length === 0 && (
        <div className="card py-10 text-center text-slate-500">
          {estado === 'pendientes' ? 'No hay tarjetas pendientes de pago.' : 'No hay tarjetas con estos filtros.'}
        </div>
      )}

      {esAdmin && lista.length > 0 && (
        <Link to={`/tarjetas/reporte?estado=${estado}${cat ? `&cat=${cat}` : ''}${eq ? `&eq=${eq}` : ''}${buscar ? `&q=${encodeURIComponent(q.trim())}` : ''}`} target="_blank" className="btn btn-sec w-fit">
          <FileText size={16} /> Reporte (PDF / JSON)
        </Link>
      )}
      <div className="space-y-3">
        {lista.map((g) => {
          const pend = g.filas.filter((f) => !f.pagada)
          const am = g.filas.filter((f) => f.tipo === 'amarilla').length
          const az = g.filas.filter((f) => f.tipo === 'azul').length
          const ro = g.filas.filter((f) => f.tipo === 'roja').length
          return (
            <div key={g.jugadorId} className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{g.nombre}</div>
                  <div className="text-xs text-slate-500">{g.equipo}{g.categoria && ` · ${g.categoria}`}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {am > 0 && <span className="rounded bg-yellow-300 px-2 py-0.5 text-xs font-bold text-yellow-900">🟨 {am}</span>}
                  {az > 0 && <span className="rounded bg-blue-500 px-2 py-0.5 text-xs font-bold text-white">🟦 {az}</span>}
                  {ro > 0 && <span className="rounded bg-red-600 px-2 py-0.5 text-xs font-bold text-white">🟥 {ro}</span>}
                  {pend.length > 0
                    ? <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">No puede jugar{esAdmin && ` · debe ${fmtMoneda(pend.reduce((s, f) => s + f.valor, 0))}`}</span>
                    : <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">Al día</span>}
                  {esAdmin && pend.length > 1 && (
                    <button className="btn btn-pri !py-2" disabled={marcar.isPending} onClick={() => marcar.mutate({ ids: pend.map((f) => f.id), pagada: true })}>
                      <Check size={16} /> Pagar todas
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-2 divide-y divide-slate-100">
                {g.filas.map((f) => (
                  <div key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <span className="w-24 shrink-0 text-slate-500">{fmtFecha(f.fecha)}</span>
                    <span className="min-w-[140px] flex-1">
                      {f.tipo === 'amarilla' ? '🟨 Amarilla' : f.tipo === 'azul' ? '🟦 Azul' : '🟥 Roja'}
                      {f.motivo && <span className="ml-1 text-xs text-slate-500">({MOTIVO[f.motivo]})</span>}
                      <span className="text-slate-400"> · vs {f.rival} · {f.periodo}T {fmtTiempo(f.segundo)}</span>
                    </span>
                    {esAdmin && <span className="w-24 text-right font-semibold">{f.valor > 0 ? fmtMoneda(f.valor) : 'Sin costo'}</span>}
                    {(esAdmin ? f.valor === 0 : f.sin_costo) ? <span className="w-28 text-center text-xs text-slate-400">—</span> : f.pagada ? (
                      <span className="w-28 text-center text-xs text-emerald-700" title={f.pagada_por ? `Marcada por ${f.pagada_por}` : ''}>
                        Pagada{f.pagada_en && ` · ${fmtFecha(f.pagada_en.slice(0, 10))}`}
                      </span>
                    ) : <span className="w-28 text-center text-xs font-bold text-red-600">Pendiente</span>}
                    {esAdmin && f.valor > 0 && (
                      <button
                        className={clsx('btn !py-2', f.pagada ? 'btn-sec' : 'btn-pri')} disabled={marcar.isPending}
                        onClick={() => marcar.mutate({ ids: [f.id], pagada: !f.pagada })}
                      >
                        {f.pagada ? <><Undo2 size={15} /> Quitar pago</> : <><Check size={15} /> Marcar pagada</>}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

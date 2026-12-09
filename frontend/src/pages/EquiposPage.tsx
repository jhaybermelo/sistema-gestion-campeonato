import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, ChevronDown, Lock, Pencil, Plus, Search, Trash2, UserPlus, X } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { api, errorToast } from '../api/client'
import { useCategorias } from '../api/hooks'
import { useAuth } from '../auth'
import type { Equipo, Jugador } from '../types'
import type { Usuario } from '../auth'
import { partidoOrdinal } from '../texto'
import { useFiltroUrl } from '../filtroUrl'

function FilaJugador({ j, puedeEditar, onChange }: { j: Jugador; puedeEditar: boolean; onChange: () => void }) {
  const [edit, setEdit] = useState(false)
  const [nombre, setNombre] = useState(j.nombre)
  const [documento, setDocumento] = useState(j.documento)
  const [anio, setAnio] = useState(j.anio_nacimiento ? String(j.anio_nacimiento) : '')
  const guardar = useMutation({
    mutationFn: () => api.put(`/jugadores/${j.id}`, { nombre, documento, anio_nacimiento: anio ? Number(anio) : null }),
    onSuccess: () => { setEdit(false); onChange() },
    onError: errorToast,
  })
  const borrar = useMutation({
    mutationFn: () => api.delete(`/jugadores/${j.id}`),
    onSuccess: onChange,
    onError: errorToast,
  })

  if (edit)
    return (
      <tr className="bg-amber-50">
        <td colSpan={4} className="p-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[160px] flex-1"><label className="lbl">Nombre</label><input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} /></div>
            <div className="w-24"><label className="lbl">Año nac.</label><input className="input" type="number" placeholder="Año" value={anio} onChange={(e) => setAnio(e.target.value)} /></div>
            <div className="min-w-[120px] flex-1"><label className="lbl">Documento</label><input className="input" value={documento} onChange={(e) => setDocumento(e.target.value)} /></div>
            <button className="btn btn-pri btn-icon" title="Guardar" onClick={() => guardar.mutate()}><Check size={16} /></button>
            <button className="btn btn-sec btn-icon" title="Cancelar" onClick={() => setEdit(false)}><X size={16} /></button>
          </div>
        </td>
      </tr>
    )
  return (
    <tr className="border-t border-slate-100">
      <td className="p-2">
        {j.nombre}
        <div className="text-xs text-slate-500 sm:hidden">{j.anio_nacimiento ?? '—'}{j.documento && ` · ${j.documento}`}</div>
      </td>
      <td className="hidden p-2 text-slate-500 sm:table-cell">{j.anio_nacimiento ?? '—'}</td>
      <td className="hidden p-2 text-slate-500 sm:table-cell">{j.documento}</td>
      <td className="whitespace-nowrap p-2 text-right">
        {puedeEditar && (
          <>
            <button className="btn btn-sec btn-icon" title="Editar" onClick={() => setEdit(true)}><Pencil size={14} /></button>{' '}
            <button className="btn btn-sec btn-icon" title="Quitar" onClick={() => confirm(`¿Quitar a ${j.nombre} de la planilla?`) && borrar.mutate()}><Trash2 size={14} /></button>
          </>
        )}
      </td>
    </tr>
  )
}

const USUARIO_OK = /^[A-Za-z0-9._-]{3,30}$/

/** Delegados del equipo: son usuarios del sistema que pueden ingresar y ver todo lo de su equipo. */
function DelegadosEquipo({ e, onChange }: { e: Equipo; onChange: () => void }) {
  const { data: usuarios = [] } = useQuery({
    queryKey: ['usuarios'],
    queryFn: async () => (await api.get<Usuario[]>('/usuarios')).data,
  })
  const [modo, setModo] = useState<null | 'existente' | 'nuevo'>(null)
  const [uid, setUid] = useState('')
  const [nombre, setNombre] = useState(e.delegados.length ? '' : e.delegado_texto)
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const libres = usuarios.filter((u) => u.rol === 'delegado' && u.activo && !e.delegados.some((d) => d.id === u.id))
  const cerrar = () => { setModo(null); setUid(''); setNombre(''); setUsuario(''); setClave('') }

  const asignar = useMutation({
    mutationFn: () => api.post(`/equipos/${e.id}/delegados/${uid}`),
    onSuccess: () => { toast.success('Delegado asignado'); cerrar(); onChange() },
    onError: errorToast,
  })
  const crear = useMutation({
    mutationFn: () => api.post(`/equipos/${e.id}/delegados/nuevo`, { usuario, nombre, password: clave }),
    onSuccess: () => { toast.success('Usuario del delegado creado: ya puede ingresar'); cerrar(); onChange(); },
    onError: errorToast,
  })
  const quitar = useMutation({
    mutationFn: (id: number) => api.delete(`/equipos/${e.id}/delegados/${id}`),
    onSuccess: onChange,
    onError: errorToast,
  })
  const validoNuevo = nombre.trim() && USUARIO_OK.test(usuario) && clave.length >= 8

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Delegado del equipo</h3>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sec !py-1.5" onClick={() => setModo(modo === 'nuevo' ? null : 'nuevo')}><UserPlus size={14} /> Crear usuario</button>
          <button className="btn btn-sec !py-1.5" disabled={libres.length === 0} title={libres.length === 0 ? 'No hay otros delegados creados' : ''} onClick={() => setModo(modo === 'existente' ? null : 'existente')}>Asignar existente</button>
        </div>
      </div>

      {e.delegados.length === 0 ? (
        <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">
          Este equipo <b>no tiene un usuario de delegado</b>, así que nadie puede ingresar a ver su equipo.
          {e.delegado_texto && <> Delegado registrado antes como texto: <b>{e.delegado_texto}</b>.</>}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {e.delegados.map((d) => (
            <li key={d.id} className={clsx('flex items-center gap-2 py-1.5 text-sm', !d.activo && 'opacity-50')}>
              <span className="flex-1"><b>{d.nombre}</b> <span className="text-slate-400">@{d.usuario}{!d.activo && ' · desactivado'}</span></span>
              <button className="btn btn-sec btn-icon" title="Quitar del equipo" onClick={() => confirm(`¿Quitar a ${d.nombre} como delegado de ${e.nombre}? Su usuario se conserva.`) && quitar.mutate(d.id)}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}

      {modo === 'existente' && (
        <div className="flex flex-wrap items-end gap-2 rounded bg-slate-50 p-2">
          <div className="min-w-[200px] flex-1"><label className="lbl">Delegado existente</label>
            <select className="input" value={uid} onChange={(x) => setUid(x.target.value)}>
              <option value="">Seleccionar…</option>
              {libres.map((u) => <option key={u.id} value={u.id}>{u.nombre} (@{u.usuario})</option>)}
            </select>
          </div>
          <button className="btn btn-pri" disabled={!uid || asignar.isPending} onClick={() => asignar.mutate()}>Asignar</button>
        </div>
      )}
      {modo === 'nuevo' && (
        <form className="flex flex-wrap items-end gap-2 rounded bg-slate-50 p-2" onSubmit={(ev) => { ev.preventDefault(); if (validoNuevo) crear.mutate() }}>
          <div className="min-w-[160px] flex-1"><label className="lbl">Nombre del delegado</label><input className="input" value={nombre} onChange={(x) => setNombre(x.target.value)} /></div>
          <div className="w-40"><label className="lbl">Usuario (para entrar)</label><input className="input" autoComplete="off" placeholder="ej: carlos.r" value={usuario} onChange={(x) => setUsuario(x.target.value)} /></div>
          <div className="w-44"><label className="lbl">Contraseña (mín. 8)</label><input className="input" type="password" autoComplete="new-password" value={clave} onChange={(x) => setClave(x.target.value)} /></div>
          <button className="btn btn-pri" disabled={!validoNuevo || crear.isPending}>Crear y asignar</button>
          <p className="w-full text-xs text-slate-500">Entrégale al delegado su usuario y contraseña; él puede cambiarla en «Mi cuenta».</p>
        </form>
      )}
    </div>
  )
}

function Detalle({ id, onDeleted }: { id: number; onDeleted: () => void }) {
  const qc = useQueryClient()
  const { esAdmin, esDelegado } = useAuth()
  const { data: e } = useQuery({
    queryKey: ['equipo', id],
    queryFn: async () => (await api.get<Equipo>(`/equipos/${id}`)).data,
  })
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['equipo', id] })
    qc.invalidateQueries({ queryKey: ['equipos'] })
  }
  const [nombre, setNombre] = useState('')
  const [documento, setDocumento] = useState('')
  const [anio, setAnio] = useState('')
  const [editEq, setEditEq] = useState(false)
  const [eq, setEq] = useState({ nombre: '', delegado: '', telefono: '', categoria_id: '', grupo: '' })
  const { data: categorias = [] } = useCategorias()

  const addJ = useMutation({
    mutationFn: () => api.post(`/equipos/${id}/jugadores`, { nombre, documento, anio_nacimiento: anio ? Number(anio) : null }),
    onSuccess: () => { setNombre(''); setDocumento(''); setAnio(''); refrescar(); document.getElementById('jug-nombre')?.focus() },
    onError: errorToast,
  })
  const saveEq = useMutation({
    mutationFn: () => api.put(`/equipos/${id}`, { ...eq, categoria_id: eq.categoria_id ? Number(eq.categoria_id) : null, grupo: eq.grupo || null, activo: e?.activo ?? true }),
    onSuccess: () => { setEditEq(false); refrescar(); toast.success('Equipo actualizado') },
    onError: errorToast,
  })
  const toggleActivo = useMutation({
    mutationFn: () => api.put(`/equipos/${id}`, { nombre: e!.nombre, delegado: e!.delegado_texto, telefono: e!.telefono, categoria_id: e!.categoria_id, grupo: e!.grupo, activo: !e!.activo }),
    onSuccess: refrescar,
    onError: errorToast,
  })
  const delEq = useMutation({
    mutationFn: () => api.delete(`/equipos/${id}`),
    onSuccess: () => { refrescar(); onDeleted() },
    onError: errorToast,
  })

  if (!e) return <div className="card">Cargando…</div>
  const jugadores = e.jugadores ?? []
  const maximo = e.max_jugadores ?? 12
  const minimo = e.min_jugadores ?? 0
  const cierre = e.cierre_planilla_partido ?? 1
  const lleno = jugadores.length >= maximo
  const puedeEditar = !!e.puede_editar_plantel

  return (
    <div className="card space-y-4">
      {editEq ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <div><label className="lbl">Nombre</label><input className="input" value={eq.nombre} onChange={(x) => setEq({ ...eq, nombre: x.target.value })} /></div>
          <div><label className="lbl">Teléfono</label><input className="input" value={eq.telefono} onChange={(x) => setEq({ ...eq, telefono: x.target.value })} /></div>
          <div><label className="lbl">Categoría</label>
            <select className="input" value={eq.categoria_id} onChange={(x) => setEq({ ...eq, categoria_id: x.target.value, grupo: '' })}>
              <option value="">Sin categoría</option>
              {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          {(categorias.find((c) => String(c.id) === eq.categoria_id)?.num_grupos ?? 1) > 1 && (
            <div><label className="lbl">Grupo</label>
              <select className="input" value={eq.grupo} onChange={(x) => setEq({ ...eq, grupo: x.target.value })}>
                <option value="">Seleccionar grupo…</option>
                {categorias.find((c) => String(c.id) === eq.categoria_id)?.grupos.map((g) => <option key={g} value={g}>Grupo {g}</option>)}
              </select>
            </div>
          )}
          <div className="flex gap-2 sm:col-span-3">
            <button className="btn btn-pri" disabled={(categorias.find((c) => String(c.id) === eq.categoria_id)?.num_grupos ?? 1) > 1 && !eq.grupo} onClick={() => saveEq.mutate()}>Guardar</button>
            <button className="btn btn-sec" onClick={() => setEditEq(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold">{e.nombre} {!e.activo && <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs">Inactivo</span>}</h2>
            <p className="text-sm text-slate-500">
              <span className="mr-2 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{e.categoria ?? 'Sin categoría'}{e.grupo && ` · Grupo ${e.grupo}`}</span>
              Delegado: {e.delegado || '—'}{esAdmin && ` · Tel: ${e.telefono || '—'}`}
            </p>
          </div>
          {esAdmin && (
            <div className="flex gap-2">
              <button className="btn btn-sec" onClick={() => { setEq({ nombre: e.nombre, delegado: e.delegado_texto, telefono: e.telefono, categoria_id: e.categoria_id ? String(e.categoria_id) : '', grupo: e.grupo ?? '' }); setEditEq(true) }}><Pencil size={14} /> Editar</button>
              <button className="btn btn-sec" onClick={() => toggleActivo.mutate()}>{e.activo ? 'Desactivar' : 'Activar'}</button>
              <button className="btn btn-sec btn-icon" title="Eliminar equipo" onClick={() => confirm(`¿Eliminar ${e.nombre}?`) && delEq.mutate()}><Trash2 size={14} /></button>
            </div>
          )}
        </div>
      )}

      {esAdmin && !editEq && <DelegadosEquipo key={e.delegados.map((d) => d.id).join('-')} e={e} onChange={refrescar} />}

      {/* Estado de la planilla */}
      <div className={clsx('flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm', e.planilla_cerrada ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50 text-emerald-900')}>
        <span className="font-bold">Planilla: {jugadores.length}/{maximo} jugadores</span>
        {minimo > 0 && (
          <span className={clsx('rounded px-2 py-0.5 text-xs font-semibold', jugadores.length < minimo ? 'bg-amber-200 text-amber-900' : 'bg-emerald-200 text-emerald-900')}>
            {jugadores.length < minimo ? `Faltan ${minimo - jugadores.length} para el mínimo (${minimo})` : `Mínimo ${minimo} cumplido`}
          </span>
        )}
        {esDelegado && !e.es_propio ? (
          <span className="flex items-center gap-1">{e.planilla_cerrada && <Lock size={14} />} Solo lectura: es un equipo rival de tu categoría{e.planilla_cerrada ? ' (planilla cerrada).' : '.'}</span>
        ) : e.planilla_cerrada ? (
          <span className="flex items-center gap-1"><Lock size={14} /> Cerrada: el equipo ya inició su {partidoOrdinal(cierre)}{esDelegado ? ' y no puedes modificarla.' : '.'}</span>
        ) : (
          <span>{cierre > 0 ? `Abierta: se cierra cuando el equipo inicie su ${partidoOrdinal(cierre)}.` : 'Abierta: no se cierra automáticamente.'}</span>
        )}
      </div>

      {puedeEditar && !lleno && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-lg bg-emerald-50 p-3"
          onSubmit={(ev) => { ev.preventDefault(); if (nombre) addJ.mutate() }}
        >
          <div className="min-w-[160px] flex-1"><label className="lbl">Nombre del jugador</label>
            <input id="jug-nombre" className="input" value={nombre} onChange={(x) => setNombre(x.target.value)} />
          </div>
          <div className="w-28"><label className="lbl">Año de nacimiento{e.limita_anio && ' *'}</label>
            <input className="input" type="number" min={1900} max={2100} placeholder={e.limita_anio ? `≤ ${e.anio_minimo}` : 'Año'} value={anio} onChange={(x) => setAnio(x.target.value)} />
          </div>
          <div className="w-36"><label className="lbl">Documento</label>
            <input className="input" value={documento} onChange={(x) => setDocumento(x.target.value)} />
          </div>
          <button className="btn btn-pri" disabled={!nombre || (e.limita_anio && !anio) || addJ.isPending}><UserPlus size={16} /> Agregar</button>
          {e.limita_anio && (
            <p className="w-full text-xs text-emerald-800">Categoría {e.categoria}: solo nacidos en <b>{e.anio_minimo}</b> o antes. El año de nacimiento es obligatorio.</p>
          )}
        </form>
      )}
      {puedeEditar && lleno && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          La planilla está completa ({maximo}/{maximo}). Para inscribir a otro jugador primero da de baja a uno.
        </p>
      )}

      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr><th className="p-2">Jugador</th><th className="hidden p-2 sm:table-cell">Año nac.</th><th className="hidden p-2 sm:table-cell">Documento</th><th /></tr>
        </thead>
        <tbody>
          {jugadores.map((j) => <FilaJugador key={j.id} j={j} puedeEditar={puedeEditar} onChange={refrescar} />)}
        </tbody>
      </table>
      {jugadores.length === 0 && <p className="py-4 text-center text-sm text-slate-500">Este equipo aún no tiene jugadores.</p>}
    </div>
  )
}

const normalizar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function ItemEquipo({ e, sel, onSel }: { e: Equipo; sel: boolean; onSel: () => void }) {
  return (
    <button
      onClick={onSel}
      className={clsx('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-slate-50', sel && '!bg-emerald-50 ring-1 ring-emerald-300', !e.activo && 'opacity-50')}
    >
      <span>
        <span className="font-medium">{e.nombre}</span>
        <span className="block text-xs text-slate-400">{e.categoria ?? 'Sin categoría'}{e.grupo && ` · Grupo ${e.grupo}`}</span>
      </span>
      <span className="flex items-center gap-1 text-xs text-slate-500">
        {e.planilla_cerrada && <Lock size={12} />}
        {e.num_jugadores}/{e.max_jugadores ?? 12}
      </span>
    </button>
  )
}

export default function EquiposPage() {
  const qc = useQueryClient()
  const { esAdmin, esDelegado } = useAuth()
  // El equipo elegido va en la dirección (?equipo=…): así el botón «atrás» del celular vuelve a la lista.
  const [params, setParams] = useSearchParams()
  const sel = Number(params.get('equipo')) || null
  const setSel = (id: number | null) => {
    const n = new URLSearchParams(window.location.search) // conserva los filtros
    if (id) n.set('equipo', String(id))
    else n.delete('equipo')
    setParams(n, { replace: !!sel })
  }
  useEffect(() => { window.scrollTo({ top: 0 }) }, [sel])
  const [formAbierto, setFormAbierto] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [fCat, setFCat] = useFiltroUrl('cat')
  const [fGrupo, setFGrupo] = useFiltroUrl('grupo')
  const [nombre, setNombre] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [grupoNuevo, setGrupoNuevo] = useState('')
  const [conDelegado, setConDelegado] = useState(false)
  const [dNombre, setDNombre] = useState('')
  const [dUsuario, setDUsuario] = useState('')
  const [dClave, setDClave] = useState('')
  const { data: categorias = [] } = useCategorias()
  const { data: equipos = [] } = useQuery({
    queryKey: ['equipos'],
    queryFn: async () => (await api.get<Equipo[]>('/equipos')).data,
  })
  const crear = useMutation({
    mutationFn: async () => (await api.post<Equipo>('/equipos', {
      nombre, categoria_id: categoriaId ? Number(categoriaId) : null, grupo: grupoNuevo || null,
      delegado: conDelegado ? dNombre : '',
      usuario_delegado: conDelegado ? { usuario: dUsuario, nombre: dNombre, password: dClave } : undefined,
    })).data,
    onSuccess: (e) => {
      qc.invalidateQueries({ queryKey: ['equipos'] }); qc.invalidateQueries({ queryKey: ['usuarios'] })
      setNombre(''); setCategoriaId(''); setGrupoNuevo(''); setConDelegado(false); setDNombre(''); setDUsuario(''); setDClave(''); setSel(e.id)
      toast.success(conDelegado ? 'Equipo y usuario del delegado creados.' : 'Equipo creado. Ahora agrega sus jugadores.')
    },
    onError: errorToast,
  })

  const catElegida = categorias.find((c) => String(c.id) === categoriaId)
  // Filtros de la lista: texto (sin tildes ni mayúsculas), categoría y grupo.
  const catsLista = [...new Map(equipos.map((e) => [String(e.categoria_id ?? ''), e.categoria ?? 'Sin categoría'])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
  const gruposLista = fCat ? [...new Set(equipos.filter((e) => String(e.categoria_id ?? '') === fCat && e.grupo).map((e) => e.grupo!))].sort() : []
  const q = normalizar(buscar.trim())
  const visibles = equipos.filter((e) =>
    (!q || normalizar(e.nombre).includes(q)) &&
    (!fCat || String(e.categoria_id ?? '') === fCat) &&
    (!fGrupo || e.grupo === fGrupo))
  const filtrando = !!(q || fCat || fGrupo)
  const mios = visibles.filter((e) => e.es_propio)
  const otros = visibles.filter((e) => !e.es_propio)
  const sinResultados = filtrando && visibles.length === 0 && (
    <p className="p-3 text-sm text-slate-500">Ningún equipo coincide con el filtro.{' '}
      <button type="button" className="font-medium text-emerald-700 underline" onClick={() => { setBuscar(''); setFCat(''); setFGrupo('') }}>Quitar filtros</button>
    </p>
  )

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[320px_minmax(0,1fr)]">
      {/* En móvil, con un equipo elegido se ve solo su ficha; la lista vuelve con «← Equipos» o el botón atrás. */}
      <div className={clsx('space-y-3', sel && 'hidden md:block')}>
        {esAdmin && (
          <form className="card space-y-2" onSubmit={(e) => { e.preventDefault(); if (nombre) crear.mutate() }}>
            <button type="button" onClick={() => setFormAbierto(!formAbierto)} aria-expanded={formAbierto} className="flex min-h-10 w-full items-center justify-between font-bold md:hidden">
              <span className="flex items-center gap-2"><Plus size={16} /> Nuevo equipo</span>
              <ChevronDown size={18} className={clsx('transition', formAbierto && 'rotate-180')} />
            </button>
            <h2 className="hidden font-bold md:block">Nuevo equipo</h2>
            <div className={clsx('space-y-2', !formAbierto && 'hidden md:block')}>
            <input className="input" placeholder="Nombre del equipo" value={nombre} onChange={(e) => setNombre(e.target.value)} />
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={conDelegado} onChange={(e) => setConDelegado(e.target.checked)} />
              Crear el usuario del delegado ahora
            </label>
            {conDelegado && (
              <div className="space-y-2 rounded-lg bg-slate-50 p-2">
                <input className="input" placeholder="Nombre del delegado" value={dNombre} onChange={(e) => setDNombre(e.target.value)} />
                <input className="input" placeholder="Usuario para entrar (ej: carlos.r)" autoComplete="off" value={dUsuario} onChange={(e) => setDUsuario(e.target.value)} />
                <input className="input" type="password" placeholder="Contraseña (mínimo 8)" autoComplete="new-password" value={dClave} onChange={(e) => setDClave(e.target.value)} />
              </div>
            )}
            <div>
              <label className="lbl">Categoría</label>
              <select className="input" value={categoriaId} onChange={(e) => { setCategoriaId(e.target.value); setGrupoNuevo('') }}>
                <option value="">{categorias.length ? 'Seleccionar categoría…' : 'Sin categorías creadas'}</option>
                {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.limita_anio ? ` (desde ${c.anio_minimo})` : ''}{c.num_grupos > 1 ? ` · ${c.num_grupos} grupos` : ''}</option>)}
              </select>
              {(catElegida?.num_grupos ?? 1) > 1 && (
                <div className="mt-2">
                  <label className="lbl">Grupo</label>
                  <select className="input" value={grupoNuevo} onChange={(e) => setGrupoNuevo(e.target.value)}>
                    <option value="">Seleccionar grupo…</option>
                    {catElegida?.grupos.map((g) => <option key={g} value={g}>Grupo {g}</option>)}
                  </select>
                </div>
              )}
              <Link to="/categorias" className="mt-1 inline-block py-2 text-sm font-medium text-emerald-700 underline">+ Crear o editar categorías</Link>
            </div>
            <button className="btn btn-pri w-full" disabled={!nombre || (categorias.length > 0 && !categoriaId) || ((catElegida?.num_grupos ?? 1) > 1 && !grupoNuevo) || (conDelegado && (!dNombre.trim() || !USUARIO_OK.test(dUsuario) || dClave.length < 8)) || crear.isPending}><Plus size={16} /> Registrar equipo</button>
            </div>
          </form>
        )}
        <div className="card !p-2">
          {equipos.length > 4 && (
            <div className="space-y-2 border-b border-slate-100 p-2 pb-3">
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input className="input !pl-9" type="search" placeholder="Buscar equipo…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
              </div>
              {catsLista.length > 1 && (
                <div className="flex gap-2">
                  <select className="input" value={fCat} onChange={(e) => { setFCat(e.target.value); setFGrupo('') }} aria-label="Filtrar por categoría">
                    <option value="">Todas las categorías</option>
                    {catsLista.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                  </select>
                  {gruposLista.length > 1 && (
                    <select className="input !w-auto" value={fGrupo} onChange={(e) => setFGrupo(e.target.value)} aria-label="Filtrar por grupo">
                      <option value="">Grupos</option>
                      {gruposLista.map((g) => <option key={g} value={g}>Grupo {g}</option>)}
                    </select>
                  )}
                </div>
              )}
            </div>
          )}
          {esDelegado ? (
            <>
              <h2 className="p-2 font-bold">Mis equipos ({mios.length})</h2>
              {mios.map((e) => <ItemEquipo key={e.id} e={e} sel={sel === e.id} onSel={() => setSel(e.id)} />)}
              {mios.length === 0 && <p className="p-3 text-sm text-slate-500">Aún no tienes equipos asignados. Pídele al administrador que te asigne uno.</p>}
              <h2 className="mt-2 border-t border-slate-100 p-2 pt-3 font-bold">Otros equipos de mis categorías ({otros.length})</h2>
              {otros.map((e) => <ItemEquipo key={e.id} e={e} sel={sel === e.id} onSel={() => setSel(e.id)} />)}
              {sinResultados}
            </>
          ) : (
            <>
              <h2 className="p-2 font-bold">Equipos ({filtrando ? `${visibles.length} de ${equipos.length}` : equipos.length})</h2>
              {visibles.map((e) => <ItemEquipo key={e.id} e={e} sel={sel === e.id} onSel={() => setSel(e.id)} />)}
              {sinResultados}
              {equipos.length === 0 && <p className="p-3 text-sm text-slate-500">Aún no hay equipos.</p>}
            </>
          )}
        </div>
      </div>
      {sel ? (
        <div className="space-y-2">
          <button type="button" onClick={() => setSel(null)} className="btn btn-sec md:hidden"><ArrowLeft size={16} /> Equipos</button>
          <Detalle key={sel} id={sel} onDeleted={() => setSel(null)} />
        </div>
      ) : (
        <div className="card hidden items-center justify-center md:flex py-16 text-center text-slate-500">
          {esDelegado ? 'Selecciona un equipo para ver o inscribir su planilla' : 'Selecciona un equipo para ver y registrar sus jugadores'}
        </div>
      )}
    </div>
  )
}

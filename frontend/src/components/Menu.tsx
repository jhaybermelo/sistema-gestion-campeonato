import { useEffect, useRef, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation } from 'react-router-dom'
import {
  BarChart3, CalendarDays, ChevronDown, CreditCard, Gift, GitMerge, LayoutDashboard, Layers, ListOrdered, LogOut, Menu as MenuIcon,
  Receipt, Settings, Shield, Store, Trophy, Truck, UserCircle, Users, Wallet, X,
} from 'lucide-react'
import clsx from 'clsx'
import type { Usuario } from '../auth'

type Rol = Usuario['rol']
type Icono = ComponentType<{ size?: number; className?: string }>
interface Item { to: string; label: string; icon: Icono; roles: Rol[] }
interface Grupo { label: string; icon: Icono; items: Item[] }
type Entrada = Item | Grupo

const TODOS: Rol[] = ['admin', 'planillero', 'delegado', 'ventas']
const DINERO: Rol[] = ['admin', 'ventas']

// El planillero no ve Equipos; el delegado sí (sus planillas y las de su categoría).
const MENU: Entrada[] = [
  { to: '/mi-equipo', label: 'Mi equipo', icon: LayoutDashboard, roles: ['delegado'] },
  {
    label: 'Calendario', icon: CalendarDays, items: [
      { to: '/partidos', label: 'Partidos', icon: CalendarDays, roles: TODOS },
      { to: '/derrotero', label: 'Derrotero', icon: ListOrdered, roles: TODOS },
    ],
  },
  {
    label: 'Estadísticas', icon: Trophy, items: [
      { to: '/tabla', label: 'Tabla', icon: Trophy, roles: TODOS },
      { to: '/cruces', label: 'Cruces', icon: GitMerge, roles: TODOS },
      { to: '/estadisticas', label: 'Goleadores', icon: BarChart3, roles: TODOS },
      { to: '/tarjetas', label: 'Tarjetas', icon: CreditCard, roles: TODOS },
    ],
  },
  {
    label: 'Finanzas', icon: Wallet, items: [
      { to: '/caja', label: 'Caja diaria', icon: Receipt, roles: DINERO },
      { to: '/compras', label: 'Compras', icon: Truck, roles: DINERO },
      { to: '/inscripciones', label: 'Inscripciones', icon: Wallet, roles: DINERO },
      { to: '/puntos-venta', label: 'Puntos de venta', icon: Store, roles: DINERO },
      { to: '/aportes', label: 'Aportes premiación', icon: Gift, roles: DINERO },
    ],
  },
  {
    label: 'Administración', icon: Settings, items: [
      { to: '/categorias', label: 'Categorías', icon: Layers, roles: ['admin'] },
      { to: '/equipos', label: 'Equipos', icon: Shield, roles: ['admin', 'delegado'] },
      { to: '/usuarios', label: 'Usuarios', icon: Users, roles: ['admin'] },
      { to: '/config', label: 'Ajustes', icon: Settings, roles: ['admin'] },
    ],
  },
]

const esGrupo = (e: Entrada): e is Grupo => 'items' in e

/** Menú según el rol: quita lo que no ve y, si un grupo queda con una sola opción, la muestra suelta. */
function menuDe(rol: Rol): Entrada[] {
  const out: Entrada[] = []
  for (const e of MENU) {
    if (!esGrupo(e)) { if (e.roles.includes(rol)) out.push(e); continue }
    const items = e.items.filter((i) => i.roles.includes(rol))
    if (items.length === 1) out.push(items[0])
    else if (items.length > 1) out.push({ ...e, items })
  }
  return out
}

const activa = (pathname: string, to: string) => pathname === to || pathname.startsWith(to + '/')

/** Menú de escritorio: opciones sueltas y grupos que se despliegan en un submenú. */
function MenuEscritorio({ entradas }: { entradas: Entrada[] }) {
  const { pathname } = useLocation()
  const [abierto, setAbierto] = useState<string | null>(null)
  const ref = useRef<HTMLElement>(null)

  useEffect(() => setAbierto(null), [pathname])
  useEffect(() => {
    if (!abierto) return
    const fuera = (ev: PointerEvent) => { if (!ref.current?.contains(ev.target as Node)) setAbierto(null) }
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAbierto(null) }
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', tecla) }
  }, [abierto])

  const claseBoton = (on: boolean) =>
    clsx('flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition',
      on ? 'bg-emerald-500 text-slate-900' : 'text-slate-300 hover:bg-slate-800')

  return (
    <nav ref={ref} className="hidden items-center gap-1 md:flex">
      {entradas.map((e) => {
        if (!esGrupo(e)) {
          const Icon = e.icon
          return (
            <NavLink key={e.to} to={e.to} className={({ isActive }) => claseBoton(isActive)}>
              <Icon size={16} /> {e.label}
            </NavLink>
          )
        }
        const Icon = e.icon
        const on = e.items.some((i) => activa(pathname, i.to))
        const open = abierto === e.label
        return (
          <div key={e.label} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setAbierto(open ? null : e.label)}
              className={claseBoton(on)}
            >
              <Icon size={16} /> {e.label}
              <ChevronDown size={14} className={clsx('transition', open && 'rotate-180')} />
            </button>
            <div
              role="menu"
              className={clsx(
                'absolute right-0 top-full z-30 mt-1 min-w-48 rounded-xl bg-white p-1.5 text-slate-700 shadow-lg ring-1 ring-slate-200',
                !open && 'hidden',
              )}
            >
              {e.items.map(({ to, label, icon: I }) => (
                <NavLink
                  key={to}
                  to={to}
                  role="menuitem"
                  onClick={() => setAbierto(null)}
                  className={({ isActive }) =>
                    clsx('flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium',
                      isActive ? 'bg-emerald-50 text-emerald-700' : 'hover:bg-slate-100')
                  }
                >
                  <I size={16} /> {label}
                </NavLink>
              ))}
            </div>
          </div>
        )
      })}
    </nav>
  )
}

/** Menú móvil: botón hamburguesa que abre un panel lateral con las opciones agrupadas. */
function MenuMovil({ entradas, titulo, user, logout }: { entradas: Entrada[]; titulo: string; user: Usuario; logout: () => void }) {
  const { pathname } = useLocation()
  const [abierto, setAbierto] = useState(false)

  useEffect(() => setAbierto(false), [pathname])
  useEffect(() => {
    if (!abierto) return
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAbierto(false) }
    document.addEventListener('keydown', tecla)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', tecla); document.body.style.overflow = overflow }
  }, [abierto])

  const enlace = ({ to, label, icon: Icon }: Item) => (
    <NavLink
      key={to}
      to={to}
      onClick={() => setAbierto(false)}
      className={({ isActive }) =>
        clsx('flex min-h-11 items-center gap-3 rounded-lg px-3 text-base font-medium',
          isActive ? 'bg-emerald-500 text-slate-900' : 'text-slate-200 hover:bg-slate-800')
      }
    >
      <Icon size={18} /> {label}
    </NavLink>
  )

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Abrir menú"
        aria-expanded={abierto}
        className="-ml-2 flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800 md:hidden"
      >
        <MenuIcon size={22} />
      </button>

      {createPortal(<div className={clsx('fixed inset-0 z-40 transition-[visibility] md:hidden', !abierto && 'pointer-events-none invisible')} aria-hidden={!abierto}>
        <div
          onClick={() => setAbierto(false)}
          className={clsx('absolute inset-0 bg-slate-950/60 transition-opacity', abierto ? 'opacity-100' : 'opacity-0')}
        />
        <aside
          className={clsx(
            'absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-slate-900 text-white transition-transform',
            abierto ? 'translate-x-0 shadow-xl' : '-translate-x-full',
          )}
        >
          <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
            <span className="min-w-0 flex-1 truncate font-bold">⚽ {titulo}</span>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              aria-label="Cerrar menú"
              className="flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
            >
              <X size={20} />
            </button>
          </div>
          <nav aria-label="Menú principal" className="flex-1 space-y-4 overflow-y-auto p-3">
            {entradas.map((e) =>
              esGrupo(e) ? (
                <div key={e.label}>
                  <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{e.label}</p>
                  <div className="space-y-1">{e.items.map(enlace)}</div>
                </div>
              ) : (
                <div key={e.to}>{enlace(e)}</div>
              ),
            )}
          </nav>
          <div className="space-y-1 border-t border-slate-800 p-3">
            {enlace({ to: '/cuenta', label: user.nombre, icon: UserCircle, roles: TODOS })}
            <button
              type="button"
              onClick={logout}
              className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-base font-medium text-slate-200 hover:bg-slate-800"
            >
              <LogOut size={18} /> Cerrar sesión
            </button>
          </div>
        </aside>
      </div>, document.body)}
    </>
  )
}

/** Encabezado con el menú: hamburguesa en móvil, menús agrupados en escritorio. */
export default function Encabezado({ titulo, user, logout }: { titulo: string; user: Usuario; logout: () => void }) {
  const entradas = menuDe(user.rol)
  return (
    <header className="sticky top-0 z-20 bg-slate-900 text-white shadow">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2">
        <MenuMovil entradas={entradas} titulo={titulo} user={user} logout={logout} />
        <h1 className="min-w-0 flex-1 truncate text-base font-bold sm:text-lg">⚽ {titulo}</h1>
        <MenuEscritorio entradas={entradas} />
        <div className="flex shrink-0 items-center">
          <NavLink
            to="/cuenta"
            title="Mi cuenta"
            className={({ isActive }) => clsx('flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm', isActive ? 'bg-slate-700' : 'text-slate-300 hover:bg-slate-800')}
          >
            <UserCircle size={18} /> <span className="hidden max-w-[10rem] truncate lg:inline">{user.nombre}</span>
          </NavLink>
          <button onClick={logout} title="Cerrar sesión" className="flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800">
            <LogOut size={18} />
          </button>
        </div>
      </div>
    </header>
  )
}

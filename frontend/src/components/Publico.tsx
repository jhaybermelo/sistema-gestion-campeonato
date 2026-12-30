import { Link, NavLink, Outlet, Route, Routes, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { LogIn } from 'lucide-react'
import clsx from 'clsx'
import { api } from '../api/client'
import LoginPage from '../pages/LoginPage'
import TablaPage from '../pages/TablaPage'
import EstadisticasPage from '../pages/EstadisticasPage'
import GoleadorPage from '../pages/GoleadorPage'
import VallaEquipoPage from '../pages/VallaEquipoPage'
import TarjetasPage from '../pages/TarjetasPage'
import CrucesPage from '../pages/CrucesPage'

const ENLACES = [['/tabla', 'Tabla'], ['/cruces', 'Cruces'], ['/estadisticas', 'Goleadores'], ['/tarjetas', 'Tarjetas']] as const

function Marco() {
  const cat = useSearchParams()[0].get('cat')
  const { data: cfg } = useQuery({ queryKey: ['publico-config'], queryFn: async () => (await api.get<{ nombre: string }>('/publico/config')).data })
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 bg-slate-900 text-white shadow">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 pt-2">
          <h1 className="min-w-0 flex-1 truncate text-base font-bold sm:text-lg">⚽ {cfg?.nombre ?? 'Campeonato'}</h1>
          <Link to="/login" className="flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm text-slate-300 hover:bg-slate-800">
            <LogIn size={16} /> Ingresar
          </Link>
        </div>
        <nav aria-label="Consultas" className="mx-auto flex max-w-6xl gap-1 px-3 pb-2">
          {ENLACES.map(([to, texto]) => (
            <NavLink key={to} to={cat ? `${to}?cat=${encodeURIComponent(cat)}` : to} className={({ isActive }) => clsx('flex min-h-10 flex-1 items-center justify-center rounded-lg px-3 text-sm font-medium sm:flex-none', isActive ? 'bg-emerald-500 text-slate-900' : 'text-slate-300 hover:bg-slate-800')}>
              {texto}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl p-3 sm:p-4"><Outlet /></main>
    </div>
  )
}

/** Sin usuario: la tabla, los goleadores y las tarjetas se consultan sin iniciar sesión; todo lo demás pide ingresar. */
export default function Publico() {
  return (
    <Routes>
      <Route element={<Marco />}>
        <Route path="/tabla" element={<TablaPage />} />
        <Route path="/estadisticas" element={<EstadisticasPage />} />
        <Route path="/goleador/:id" element={<GoleadorPage />} />
        <Route path="/valla/:id" element={<VallaEquipoPage />} />
        <Route path="/tarjetas" element={<TarjetasPage />} />
        <Route path="/cruces" element={<CrucesPage />} />
      </Route>
      <Route path="*" element={<LoginPage />} />
    </Routes>
  )
}

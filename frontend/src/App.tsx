import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from './api/client'
import { useAuth } from './auth'
import type { Config } from './types'
import Encabezado from './components/Menu'
import Publico from './components/Publico'
import MiEquipoPage from './pages/MiEquipoPage'
import PartidosPage from './pages/PartidosPage'
import DerroteroPage from './pages/DerroteroPage'
import DerroteroReportePage from './pages/DerroteroReportePage'
import TarjetasReportePage from './pages/TarjetasReportePage'
import TablaReportePage from './pages/TablaReportePage'
import GoleadoresReportePage from './pages/GoleadoresReportePage'
import ComprasPage from './pages/ComprasPage'
import CajaReportePage from './pages/CajaReportePage'
import { ComprasReportePage, InscripcionesReportePage, PuntosVentaReportePage } from './pages/DineroReportesPage'
import ProgramacionReportePage from './pages/ProgramacionReportePage'
import PartidoLivePage from './pages/PartidoLivePage'
import ActaPage from './pages/ActaPage'
import EquiposPage from './pages/EquiposPage'
import CategoriasPage from './pages/CategoriasPage'
import TablaPage from './pages/TablaPage'
import EstadisticasPage from './pages/EstadisticasPage'
import GoleadorPage from './pages/GoleadorPage'
import VallaEquipoPage from './pages/VallaEquipoPage'
import ConfigPage from './pages/ConfigPage'
import UsuariosPage from './pages/UsuariosPage'
import TarjetasPage from './pages/TarjetasPage'
import InscripcionesPage from './pages/InscripcionesPage'
import PuntosVentaPage from './pages/PuntosVentaPage'
import AportesPage from './pages/AportesPage'
import CrucesPage from './pages/CrucesPage'
import CajaPage from './pages/CajaPage'
import CuentaPage from './pages/CuentaPage'

function Layout() {
  const { user, logout } = useAuth()
  const { data: cfg } = useQuery({ queryKey: ['config'], queryFn: async () => (await api.get<Config>('/config')).data })
  return (
    <div className="min-h-screen">
      {user && <Encabezado titulo={cfg?.nombre ?? 'Campeonato'} user={user} logout={logout} />}
      <main className="mx-auto max-w-6xl p-3 sm:p-4">
        <Outlet />
      </main>
    </div>
  )
}

/** Pantalla de inicio: el delegado entra a «Mi equipo»; los demás a Partidos. */
function Inicio() {
  const { esDelegado, user } = useAuth()
  return <Navigate to={esDelegado ? '/mi-equipo' : user?.rol === 'ventas' ? '/caja' : '/partidos'} replace />
}

/** Dinero: administrador y rol ventas. */
function SoloFinanzas({ children }: { children: React.ReactNode }) {
  const { esFinanzas } = useAuth()
  return esFinanzas ? <>{children}</> : <Navigate to="/partidos" replace />
}

/** Páginas solo para administradores: un planillero que escriba la dirección vuelve a Partidos. */
function SoloAdmin({ children }: { children: React.ReactNode }) {
  const { esAdmin } = useAuth()
  return esAdmin ? <>{children}</> : <Navigate to="/partidos" replace />
}

export default function App() {
  const { user } = useAuth()
  if (user === undefined) return <div className="p-8 text-center text-slate-500">Cargando…</div>
  if (user === null) return <Publico />
  return (
    <Routes>
      <Route path="/partidos/:id/acta" element={<ActaPage />} />
      <Route path="/derrotero/:cat/reporte" element={<DerroteroReportePage />} />
      <Route path="/programacion/reporte" element={<ProgramacionReportePage />} />
      <Route path="/inscripciones/reporte" element={<SoloFinanzas><InscripcionesReportePage /></SoloFinanzas>} />
      <Route path="/puntos-venta/reporte" element={<SoloFinanzas><PuntosVentaReportePage /></SoloFinanzas>} />
      <Route path="/compras/reporte" element={<SoloFinanzas><ComprasReportePage /></SoloFinanzas>} />
      <Route path="/caja/reporte" element={<SoloFinanzas><CajaReportePage /></SoloFinanzas>} />
      <Route path="/tabla/reporte" element={<SoloAdmin><TablaReportePage /></SoloAdmin>} />
      <Route path="/estadisticas/reporte" element={<SoloAdmin><GoleadoresReportePage /></SoloAdmin>} />
      <Route path="/tarjetas/reporte" element={<SoloAdmin><TarjetasReportePage /></SoloAdmin>} />
      <Route element={<Layout />}>
        <Route path="/mi-equipo" element={<MiEquipoPage />} />
        <Route path="/partidos" element={<PartidosPage />} />
        <Route path="/partidos/:id" element={<PartidoLivePage />} />
        <Route path="/derrotero" element={<DerroteroPage />} />
        <Route path="/tabla" element={<TablaPage />} />
        <Route path="/cruces" element={<CrucesPage />} />
        <Route path="/estadisticas" element={<EstadisticasPage />} />
        <Route path="/goleador/:id" element={<GoleadorPage />} />
        <Route path="/valla/:id" element={<VallaEquipoPage />} />
        <Route path="/cuenta" element={<CuentaPage />} />
        <Route path="/categorias" element={<SoloAdmin><CategoriasPage /></SoloAdmin>} />
        <Route path="/equipos" element={<EquiposPage />} />
        <Route path="/tarjetas" element={<TarjetasPage />} />
        <Route path="/inscripciones" element={<SoloFinanzas><InscripcionesPage /></SoloFinanzas>} />
        <Route path="/puntos-venta" element={<SoloFinanzas><PuntosVentaPage /></SoloFinanzas>} />
        <Route path="/aportes" element={<SoloFinanzas><AportesPage /></SoloFinanzas>} />
        <Route path="/compras" element={<SoloFinanzas><ComprasPage /></SoloFinanzas>} />
        <Route path="/caja" element={<SoloFinanzas><CajaPage /></SoloFinanzas>} />
        <Route path="/usuarios" element={<SoloAdmin><UsuariosPage /></SoloAdmin>} />
        <Route path="/config" element={<SoloAdmin><ConfigPage /></SoloAdmin>} />
        <Route path="*" element={<Inicio />} />
      </Route>
    </Routes>
  )
}

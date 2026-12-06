import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import axios from 'axios'
import { useQueryClient } from '@tanstack/react-query'
import { api, TOKEN_KEY } from './api/client'

const USUARIO_KEY = 'pitazo_usuario'

export interface Usuario {
  id: number
  usuario: string
  nombre: string
  rol: 'admin' | 'planillero' | 'delegado' | 'ventas'
  activo: boolean
  equipo_ids: number[]
}

interface AuthCtx {
  user: Usuario | null | undefined // undefined = comprobando sesión
  esAdmin: boolean
  esDelegado: boolean
  esFinanzas: boolean // admin y ventas: inscripciones, puntos de venta y caja
  puedeOperar: boolean // admin y planillero operan partidos; delegado y ventas solo consultan
  login: (usuario: string, password: string) => Promise<void>
  logout: () => void
}

const Ctx = createContext<AuthCtx>(null!)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [user, setUser] = useState<Usuario | null | undefined>(undefined)

  const logout = useCallback(() => {
    try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USUARIO_KEY) } catch { /* sin almacenamiento */ }
    qc.clear()
    setUser(null)
  }, [qc])

  useEffect(() => {
    let token: string | null = null
    try { token = localStorage.getItem(TOKEN_KEY) } catch { /* sin almacenamiento */ }
    if (!token) { setUser(null); return }
    api.get<Usuario>('/auth/me')
      .then((r) => { setUser(r.data); try { localStorage.setItem(USUARIO_KEY, JSON.stringify(r.data)) } catch { /* sin almacenamiento */ } })
      .catch((e) => {
        // Sin conexión no se cierra la sesión: se usa el último usuario conocido en este teléfono.
        let guardado: Usuario | null = null
        try { guardado = JSON.parse(localStorage.getItem(USUARIO_KEY) ?? 'null') } catch { /* sin almacenamiento */ }
        setUser(axios.isAxiosError(e) && !e.response && guardado ? guardado : null)
      })
  }, [])

  useEffect(() => {
    window.addEventListener('auth:expirada', logout)
    return () => window.removeEventListener('auth:expirada', logout)
  }, [logout])

  const login = async (usuario: string, password: string) => {
    const r = await api.post<{ token: string; usuario: Usuario }>('/auth/login', { usuario, password })
    try { localStorage.setItem(TOKEN_KEY, r.data.token); localStorage.setItem(USUARIO_KEY, JSON.stringify(r.data.usuario)) } catch { /* sin almacenamiento */ }
    setUser(r.data.usuario)
  }

  return <Ctx.Provider value={{ user, esAdmin: user?.rol === 'admin', esDelegado: user?.rol === 'delegado', esFinanzas: user?.rol === 'admin' || user?.rol === 'ventas', puedeOperar: user?.rol === 'admin' || user?.rol === 'planillero', login, logout }}>{children}</Ctx.Provider>
}

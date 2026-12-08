import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { useAuth } from '../auth'
import type { Categoria } from '../types'

export function useCategorias() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['categorias'],
    queryFn: async () => (await api.get<Categoria[]>(user ? '/categorias' : '/publico/categorias')).data,
  })
}

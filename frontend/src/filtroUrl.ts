import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/** Un filtro que vive en la dirección (?cat=3): así el enlace se puede enviar y abre ya filtrado.
 *  Se parte de la dirección actual para que cambiar dos filtros seguidos no borre el primero. */
export function useFiltroUrl(nombre: string, inicial = ''): [string, (valor: string) => void] {
  const [params, setParams] = useSearchParams()
  const poner = useCallback((valor: string) => {
    const n = new URLSearchParams(window.location.search)
    if (valor && valor !== inicial) n.set(nombre, valor)
    else n.delete(nombre)
    setParams(n, { replace: true })
  }, [nombre, inicial, setParams])
  return [params.get(nombre) ?? inicial, poner]
}

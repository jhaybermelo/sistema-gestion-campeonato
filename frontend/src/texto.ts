/** Ordinal del partido en que se cierra la planilla de un equipo (configurable en Ajustes). */
export function partidoOrdinal(n: number): string {
  return ({ 1: 'primer partido', 2: 'segundo partido', 3: 'tercer partido' } as Record<number, string>)[n] ?? `partido n.º ${n}`
}

/** «1 amarilla y 2 azules» a partir de los contadores de tarjetas pendientes. */
export function textoTarjetas(t: { amarillas: number; azules: number; rojas: number }): string {
  return [
    t.amarillas && `${t.amarillas} amarilla${t.amarillas > 1 ? 's' : ''}`,
    t.azules && `${t.azules} azul${t.azules > 1 ? 'es' : ''}`,
    t.rojas && `${t.rojas} roja${t.rojas > 1 ? 's' : ''}`,
  ].filter(Boolean).join(' y ')
}

/** «#7 Ana» o solo «Ana» si todavía no tiene número de juego. */
export const etq = (numero: number | null | undefined, nombre: string) => (numero != null ? `#${numero} ${nombre}` : nombre)

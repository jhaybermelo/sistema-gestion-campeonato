/** Ordinal del partido en que se cierra la planilla de un equipo (configurable en Ajustes). */
export function partidoOrdinal(n: number): string {
  return ({ 1: 'primer partido', 2: 'segundo partido', 3: 'tercer partido' } as Record<number, string>)[n] ?? `partido n.º ${n}`
}

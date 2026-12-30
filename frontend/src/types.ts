export type Estado = 'programado' | 'en_juego' | 'finalizado'
export type TipoEvento = 'gol' | 'autogol' | 'amarilla' | 'azul' | 'roja' | 'falta' | 'tiempo_muerto'

export interface Config {
  nombre: string
  duracion_min: number
  num_tiempos: number
  limite_faltas: number
  pts_ganado: number
  pts_empate: number
  pts_perdido: number
  max_jugadores: number
  min_jugadores: number
  cierre_planilla_partido: number
  descanso_min: number
  valor_amarilla: number
  valor_azul: number
  valor_roja: number
  encabezado_derrotero: string
  goles_w: number
  fase_goleador: string
  fase_valla: string
  fases: { id: string; nombre: string }[]
}

export interface Categoria {
  id: number
  nombre: string
  limita_anio: boolean
  anio_minimo: number | null
  num_equipos: number
  num_grupos: number
  grupos: string[]
  rama: '' | 'masculina' | 'femenina' | 'mixta'
  valor_inscripcion: number
}

export interface Abono {
  id: number
  monto: number
  metodo: 'nequi' | 'efectivo'
  fecha: string
  nota: string
  registrado_por: string
}

export interface InscripcionEquipo {
  equipo_id: number
  equipo: string
  activo: boolean
  grupo: string | null
  categoria_id: number | null
  categoria: string | null
  valor: number
  abonado: number
  saldo: number
  estado: 'pagada' | 'abono' | 'pendiente' | 'sin_valor'
  abonos: Abono[]
}

export interface PuntoVenta {
  id: number
  nombre: string
  responsable: string
  telefono: string
  descripcion: string
  valor: number
  activo: boolean
  abonado: number
  saldo: number
  estado: 'pagada' | 'abono' | 'pendiente' | 'sin_valor'
  abonos: Abono[]
}

export interface PuntosVenta {
  puntos: PuntoVenta[]
  total_valor: number
  total_abonado: number
  total_saldo: number
  por_metodo: { nequi: number; efectivo: number }
}

export interface Movimiento {
  id: number
  fecha: string
  tipo: 'venta' | 'gasto' | 'fiado'
  concepto: string
  persona: string
  cantidad: number
  valor_unitario: number
  monto: number
  metodo: 'nequi' | 'efectivo'
  pagado: boolean
  fecha_pago: string | null
  cobro: boolean
  compra: boolean
  registrado_por: string
  soporte: boolean
}

export interface LadoCruce {
  equipo_id: number | null
  equipo: string | null
  origen: string
  confirmado: boolean
  goles: number | null
  penales?: number
  empate?: boolean
  pts?: number
  jugando: boolean
  gano: boolean
}

export interface CrucesCategoria {
  categoria_id: number
  categoria: string
  campeon: string | null
  en_vivo: { id: number; fase: string; local: string; visitante: string; goles_local: number; goles_visitante: number; periodo: number }[]
  rondas: {
    fase: 'cuartos' | 'semifinal' | 'final'
    titulo: string
    cruces: {
      nombre: string
      indice: number
      reserva: { id: number; fecha: string; hora: string | null; cancha: string; jornada: string } | null
      local: LadoCruce
      visitante: LadoCruce
      empate: boolean
      partido: { id: number; estado: 'programado' | 'en_juego' | 'finalizado'; fecha: string; hora: string | null; periodo: number; cancha: string; jornada: string; fase: string } | null
    }[]
    sueltos: { id: number; estado: 'programado' | 'en_juego' | 'finalizado'; fecha: string; hora: string | null; cancha: string; jornada: string; fase: string; local: string; visitante: string }[]
  }[]
}

export interface LlaveReservada {
  reserva_id: number
  fecha: string
  hora: string | null
  cancha: string
  categoria_id: number
  categoria: string
  fase: string
  fase_nombre: string
  local: string
  visitante: string
}

export interface Aporte {
  id: number
  aportante: string
  monto: number
  metodo: 'nequi' | 'efectivo'
  fecha: string
  nota: string
  registrado_por: string
}

export interface Aportes {
  aportes: Aporte[]
  total: number
  por_metodo: { nequi: number; efectivo: number }
}

export interface GastosDeFondo {
  gastos: Movimiento[]
  total: number
  por_metodo: { nequi: number; efectivo: number }
}

export interface Compra {
  abonos: (Abono & { soporte: boolean })[]
  id: number
  proveedor: string
  fecha: string
  nota: string
  registrado_por: string
  total: number
  abonado: number
  saldo: number
  estado: 'pendiente' | 'abono' | 'pagada'
  items: { producto: string; cantidad: number; precio: number; subtotal: number }[]
}

export interface Compras {
  compras: Compra[]
  total_compras: number
  total_abonado: number
  total_saldo: number
}

export interface DiaCaja {
  fecha: string
  ventas: number
  gastos: number
  neto: number
  acumulado: number
  movimientos: Movimiento[]
}

export interface Caja {
  dias: DiaCaja[]
  fiados: Movimiento[]
  deudas: Pick<Compra, 'id' | 'proveedor' | 'fecha' | 'total' | 'abonado' | 'saldo'>[]
  ventas: number
  gastos: number
  resumen: {
    inscripciones: number
    puntos_venta: number
    aportes: number
    ventas: number
    gastos: number
    fiados_por_cobrar: number
    debemos_proveedores: number
    disponible: number // caja menor: ventas - gastos
    gastos_fondos: number // gastado de inscripciones y puntos de venta
    total_general: number // con inscripciones y puntos de venta
    por_metodo: Record<'nequi' | 'efectivo', { ingresos: number; gastos: number; disponible: number; general: number }>
  }
}

export interface Inscripciones {
  equipos: InscripcionEquipo[]
  total_valor: number
  total_abonado: number
  total_saldo: number
  por_metodo: { nequi: number; efectivo: number }
}

export interface Jugador {
  id: number
  equipo_id: number
  numero: number | null
  nombre: string
  documento: string
  anio_nacimiento: number | null
}

export interface Equipo {
  id: number
  nombre: string
  delegado: string
  telefono: string
  activo: boolean
  delegado_texto: string // texto heredado de antes de que el delegado fuera un usuario
  delegados: { id: number; nombre: string; activo: boolean; usuario?: string }[]
  categoria_id: number | null
  categoria: string | null
  num_grupos: number
  grupo: string | null
  limita_anio: boolean
  anio_minimo: number | null
  num_jugadores: number
  es_propio?: boolean
  planilla_cerrada?: boolean
  max_jugadores?: number
  min_jugadores?: number
  cierre_planilla_partido?: number
  puede_editar_plantel?: boolean
  jugadores?: Jugador[]
}

export interface PartidoResumen {
  id: number
  estado: Estado
  fecha: string
  hora: string | null
  cancha: string
  jornada: string
  periodo: number
  fase: string
  fase_nombre: string
  grupo: string | null
  categoria_id: number | null
  categoria: string | null
  local_id: number
  local: string
  visitante_id: number
  visitante: string
  goles_local: number
  goles_visitante: number
  w_ganador_id?: number | null
}

export interface JugadorPlanilla {
  id: number // id en la planilla (partido_jugadores)
  jugador_id: number
  numero: number | null
  nombre: string
  documento: string
  convocado: boolean
  goles: number
  autogoles: number
  amarillas: number
  azules: number
  rojas: number
  faltas: number
  expulsado: boolean // roja
  fuera: boolean // roja o azul: no puede volver a actuar
  salida: 'roja' | 'azul' | null
  // tarjetas de partidos anteriores sin pagar: no puede jugar hasta que el administrador las marque pagadas
  tarjetas_pendientes: { amarillas: number; azules: number; rojas: number; valor: number } | null
}

export interface TarjetaFila {
  sin_costo?: boolean // solo en la consulta pública, que no trae el valor
  id: number
  tipo: 'amarilla' | 'azul' | 'roja'
  motivo: 'quinta_falta' | 'doble_amarilla' | null
  valor: number
  pagada: boolean
  pagada_en: string | null
  pagada_por: string | null
  periodo: number
  segundo: number
  partido_id: number
  fecha: string
  rival: string
  jugador_id: number
  numero: number | null
  nombre: string
  equipo_id: number
  equipo: string
  categoria_id: number | null
  categoria: string | null
}

export interface JugadorPendiente {
  jugador_id: number
  numero: number | null
  nombre: string
  equipo_id: number
  equipo: string
  categoria: string | null
  amarillas: number
  azules: number
  rojas: number
  valor: number
}

export interface LadoPartido {
  id: number
  nombre: string
  delegado: string
  faltas: Record<string, number>
  tiempos_muertos: Record<string, boolean>
  limita_anio: boolean
  anio_minimo: number | null
  jugadores: JugadorPlanilla[]
}

export interface EventoPartido {
  id: number
  tipo: TipoEvento
  equipo_id: number
  lado: 'local' | 'visitante' | null
  pj_id: number | null
  numero: number | null
  nombre: string | null
  periodo: number
  segundo: number
  motivo: 'quinta_falta' | 'doble_amarilla' | null
  accion?: string // solo en pantalla: evento registrado sin señal y aún no enviado
}

export interface PartidoDetalle {
  id: number
  estado: Estado
  fecha: string
  hora: string | null
  cancha: string
  jornada: string
  fase: string
  fase_nombre: string
  grupo: string | null
  categoria: string | null
  periodo: number
  num_tiempos: number
  duracion_seg: number
  restante_seg: number
  corriendo: boolean
  limite_faltas: number
  descanso: { restante_seg: number; duracion_seg: number; terminado: boolean } | null
  tiempo_muerto: { equipo_id: number; restante_seg: number; terminado: boolean } | null
  nombre_campeonato: string
  comentarios: string // comentarios del juez (van en el acta)
  saque_inicial_id: number | null // equipo que hace el saque inicial (informativo)
  descanso_seg: number
  servidor_ms: number // hora del servidor (ms epoch) al armar la respuesta
  goles_local: number
  goles_visitante: number
  w_ganador_id?: number | null
  w_goles?: number
  penales_local?: number | null
  penales_visitante?: number | null
  local: LadoPartido
  visitante: LadoPartido
  eventos: EventoPartido[]
}

export interface FilaTabla {
  equipo_id: number
  equipo: string
  categoria_id: number | null
  categoria: string | null
  grupo: string | null
  pj: number
  pg: number
  pe: number
  pp: number
  gf: number
  gc: number
  dg: number
  pts: number
  desempate: string | null // criterio que lo ubicó sobre el equipo que le sigue en puntos
  empate_sin_resolver: boolean // empatan en todo: falta el sorteo
  sorteo: number | null
}

export interface FilaJugadorStats {
  jugador_id: number
  numero: number | null
  nombre: string
  equipo: string
  goles: number
  pj: number
  promedio: number
  posicion: number // empatados en goles y partidos comparten posición
  empatado: boolean
  amarillas: number
  azules: number
  rojas: number
}

export interface FilaValla {
  equipo_id: number
  equipo: string
  pj: number
  gc: number
  promedio: number
}

export interface GolesJugador {
  jugador_id: number
  numero: number | null
  nombre: string
  equipo: string
  categoria: string | null
  total: number
  desde: string
  goles: { evento_id: number; partido_id: number; fecha: string; hora: string | null; fase: string; fase_nombre: string; rival: string; condicion: string; periodo: number; segundo: number; marcador: string }[]
}

export interface GolesEnContra {
  equipo_id: number
  equipo: string
  categoria: string | null
  pj: number
  gc: number
  promedio: number
  fase_valla: string
  partidos: { partido_id: number; fecha: string; hora: string | null; fase: string; fase_nombre: string; rival: string; condicion: string; a_favor: number; en_contra: number }[]
}

export interface Estadisticas {
  goleadores: FilaJugadorStats[]
  valla: FilaValla[]
  tarjetas: FilaJugadorStats[]
  reglas: { fase_goleador: string; fase_valla: string }
}

export interface CruceDerrotero {
  local_id: number
  local: string
  visitante_id: number
  visitante: string
  partido: {
    id: number
    estado: Estado
    fecha: string
    hora: string | null
    cancha: string
    jornada: string
    local_id: number
    visitante_id: number
    goles_local: number
    goles_visitante: number
    w_ganador_id?: number | null
  } | null
}

export interface Derrotero {
  categoria_id: number
  categoria: string
  num_grupos: number
  grupos: {
    grupo: string | null
    equipos: { id: number; nombre: string }[]
    fechas: { numero: number; cruces: CruceDerrotero[]; descansa_id: number | null; descansa: string | null }[]
    total: number
    programados: number
  }[]
}

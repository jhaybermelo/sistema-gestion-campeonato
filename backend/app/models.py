from __future__ import annotations

from datetime import date, datetime, time, timezone

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text, Time
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

# El número de camiseta no se inscribe con el jugador: se carga en la planilla de cada partido.
# Se guarda -1 cuando aún no tiene número (así no hay que alterar las tablas existentes) y la API lo muestra como null.
SIN_NUMERO = -1


def numero_visible(n: int | None) -> int | None:
    return None if n is None or n < 0 else n


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Usuario(Base):
    __tablename__ = "usuarios"
    id: Mapped[int] = mapped_column(primary_key=True)
    usuario: Mapped[str] = mapped_column(String(30), unique=True)  # siempre en minúsculas
    nombre: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(100))
    rol: Mapped[str] = mapped_column(String(15), default="planillero")  # admin | planillero | delegado | ventas
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    creado: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class UsuarioEquipo(Base):
    """Equipos que representa un delegado (puede tener varios, de distintas categorías)."""

    __tablename__ = "usuario_equipos"
    id: Mapped[int] = mapped_column(primary_key=True)
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"), index=True)
    equipo_id: Mapped[int] = mapped_column(ForeignKey("equipos.id"), index=True)


class Config(Base):
    __tablename__ = "config"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(150), default="Campeonato de Fútbol de Salón")
    duracion_min: Mapped[int] = mapped_column(Integer, default=20)
    num_tiempos: Mapped[int] = mapped_column(Integer, default=2)
    limite_faltas: Mapped[int] = mapped_column(Integer, default=5)
    pts_ganado: Mapped[int] = mapped_column(Integer, default=3)
    pts_empate: Mapped[int] = mapped_column(Integer, default=1)
    pts_perdido: Mapped[int] = mapped_column(Integer, default=0)
    max_jugadores: Mapped[int] = mapped_column(Integer, default=12)  # tamaño de la planilla de cada equipo
    min_jugadores: Mapped[int] = mapped_column(Integer, default=0)  # mínimo para poder jugar (0 = sin mínimo)
    # La planilla de un equipo se cierra al iniciar su partido n.º N (1 = el primero, 2 = el segundo…; 0 = nunca)
    cierre_planilla_partido: Mapped[int] = mapped_column(Integer, default=1)
    fase_goleador: Mapped[str] = mapped_column(String(20), default="grupos")  # el ranking cuenta desde esta fase
    fase_valla: Mapped[str] = mapped_column(String(20), default="semifinal")
    descanso_min: Mapped[int] = mapped_column(Integer, default=10)  # descanso entre periodos (AMF: 10 min)
    goles_w: Mapped[int] = mapped_column(Integer, default=3)  # goles que se le anotan al ganador por W
    valor_amarilla: Mapped[int] = mapped_column(Integer, default=0)  # lo que se paga por cada tarjeta (0 = sin costo)
    valor_azul: Mapped[int] = mapped_column(Integer, default=0)
    valor_roja: Mapped[int] = mapped_column(Integer, default=0)
    encabezado_derrotero: Mapped[str] = mapped_column(String(200), default="")  # título de los reportes del derrotero ("" = el nombre)


class Categoria(Base):
    __tablename__ = "categorias"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(80), unique=True)
    # Si limita_anio está marcado, solo pueden jugar quienes nacieron en anio_minimo o antes.
    limita_anio: Mapped[bool] = mapped_column(Boolean, default=False)
    anio_minimo: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Grupos de la fase de grupos (A, B, C…). 1 = sin grupos: una sola tabla.
    num_grupos: Mapped[int] = mapped_column(Integer, default=1)
    rama: Mapped[str] = mapped_column(String(10), default="")  # masculina | femenina | mixta | "" (sin indicar)
    # Valor de la inscripción por equipo (pesos). 0 = aún sin definir.
    valor_inscripcion: Mapped[int] = mapped_column(Integer, default=0)


class Abono(Base):
    """Pago (total o parcial) de la inscripción de un equipo; se registra con el medio de pago."""

    __tablename__ = "abonos"
    id: Mapped[int] = mapped_column(primary_key=True)
    equipo_id: Mapped[int] = mapped_column(ForeignKey("equipos.id"), index=True)
    monto: Mapped[int] = mapped_column(Integer)
    metodo: Mapped[str] = mapped_column(String(10))  # nequi | efectivo
    fecha: Mapped[date] = mapped_column(Date)
    nota: Mapped[str] = mapped_column(String(200), default="")
    registrado_por: Mapped[str] = mapped_column(String(60), default="")
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PuntoVenta(Base):
    """Puesto de ventas que paga una cuota (valor acordado) por vender en el campeonato."""

    __tablename__ = "puntos_venta"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(100), unique=True)
    responsable: Mapped[str] = mapped_column(String(100), default="")
    telefono: Mapped[str] = mapped_column(String(40), default="")
    descripcion: Mapped[str] = mapped_column(String(200), default="")  # qué vende
    valor: Mapped[int] = mapped_column(Integer, default=0)
    activo: Mapped[bool] = mapped_column(Boolean, default=True)


class AbonoPunto(Base):
    __tablename__ = "abonos_punto"
    id: Mapped[int] = mapped_column(primary_key=True)
    punto_id: Mapped[int] = mapped_column(ForeignKey("puntos_venta.id"), index=True)
    monto: Mapped[int] = mapped_column(Integer)
    metodo: Mapped[str] = mapped_column(String(10))  # nequi | efectivo
    fecha: Mapped[date] = mapped_column(Date)
    nota: Mapped[str] = mapped_column(String(200), default="")
    registrado_por: Mapped[str] = mapped_column(String(60), default="")
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ReservaCruce(Base):
    """Día, hora y cancha de una llave de eliminación directa cuyos equipos aún no se conocen (Ganador llave 1 vs ...).
    Sirve para armar la programación; al crear el partido real se usa este horario y la reserva se borra."""

    __tablename__ = "reservas_cruce"
    id: Mapped[int] = mapped_column(primary_key=True)
    categoria_id: Mapped[int] = mapped_column(ForeignKey("categorias.id"), index=True)
    fase: Mapped[str] = mapped_column(String(20))
    indice: Mapped[int] = mapped_column(Integer)  # 0 = Llave 1 / Semifinal 1
    fecha: Mapped[date] = mapped_column(Date)
    hora: Mapped[time | None] = mapped_column(Time, nullable=True)
    cancha: Mapped[str] = mapped_column(String(80), default="")
    jornada: Mapped[str] = mapped_column(String(80), default="")
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Aporte(Base):
    """Dinero que aporta una persona o empresa para la premiación del evento."""

    __tablename__ = "aportes"
    id: Mapped[int] = mapped_column(primary_key=True)
    aportante: Mapped[str] = mapped_column(String(100))
    monto: Mapped[int] = mapped_column(Integer)
    metodo: Mapped[str] = mapped_column(String(10))  # nequi | efectivo
    fecha: Mapped[date] = mapped_column(Date)
    nota: Mapped[str] = mapped_column(String(200), default="")
    registrado_por: Mapped[str] = mapped_column(String(60), default="")
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Compra(Base):
    """Compra a un proveedor (mercancía para vender)."""

    __tablename__ = "compras"
    id: Mapped[int] = mapped_column(primary_key=True)
    proveedor: Mapped[str] = mapped_column(String(100))
    fecha: Mapped[date] = mapped_column(Date)
    nota: Mapped[str] = mapped_column(String(200), default="")
    registrado_por: Mapped[str] = mapped_column(String(60), default="")
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class CompraItem(Base):
    __tablename__ = "compra_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    compra_id: Mapped[int] = mapped_column(ForeignKey("compras.id"), index=True)
    producto: Mapped[str] = mapped_column(String(100))
    cantidad: Mapped[int] = mapped_column(Integer)
    precio: Mapped[int] = mapped_column(Integer)  # precio por unidad (paca)


class AbonoCompra(Base):
    __tablename__ = "abonos_compra"
    id: Mapped[int] = mapped_column(primary_key=True)
    compra_id: Mapped[int] = mapped_column(ForeignKey("compras.id"), index=True)
    monto: Mapped[int] = mapped_column(Integer)
    metodo: Mapped[str] = mapped_column(String(10))  # nequi | efectivo
    fecha: Mapped[date] = mapped_column(Date)
    nota: Mapped[str] = mapped_column(String(200), default="")
    registrado_por: Mapped[str] = mapped_column(String(60), default="")
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SoporteCompra(Base):
    """Comprobante (foto o PDF) de un abono a un proveedor. Va en la base para que entre en los respaldos."""

    __tablename__ = "soportes_compra"
    abono_id: Mapped[int] = mapped_column(ForeignKey("abonos_compra.id"), primary_key=True)
    tipo: Mapped[str] = mapped_column(String(40))
    datos: Mapped[bytes] = mapped_column(LargeBinary)
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SoporteMovimiento(Base):
    """Comprobante (foto o PDF) de un gasto de la caja. Va en la base para que entre en los respaldos."""

    __tablename__ = "soportes_movimiento"
    movimiento_id: Mapped[int] = mapped_column(ForeignKey("movimientos.id"), primary_key=True)
    tipo: Mapped[str] = mapped_column(String(40))
    datos: Mapped[bytes] = mapped_column(LargeBinary)
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Movimiento(Base):
    """Caja diaria: ventas y gastos de cada día."""

    __tablename__ = "movimientos"
    id: Mapped[int] = mapped_column(primary_key=True)
    fecha: Mapped[date] = mapped_column(Date, index=True)
    tipo: Mapped[str] = mapped_column(String(10))  # venta | gasto | fiado
    # De qué dinero es: "menor" (caja diaria) | "inscripciones" | "puntos" (estos dos solo llevan gastos)
    fondo: Mapped[str] = mapped_column(String(15), default="menor")
    concepto: Mapped[str] = mapped_column(String(150))
    persona: Mapped[str] = mapped_column(String(100), default="")  # fiado: a nombre de quién
    cantidad: Mapped[int] = mapped_column(Integer, default=1)
    valor_unitario: Mapped[int] = mapped_column(Integer, default=0)  # 0 = solo se registró el total
    pagado: Mapped[bool] = mapped_column(Boolean, default=False)  # fiado: ya lo pagó
    fecha_pago: Mapped[date | None] = mapped_column(Date, nullable=True)
    monto: Mapped[int] = mapped_column(Integer)
    metodo: Mapped[str] = mapped_column(String(10))  # nequi | efectivo
    registrado_por: Mapped[str] = mapped_column(String(60), default="")
    creado_en: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Equipo(Base):
    __tablename__ = "equipos"
    id: Mapped[int] = mapped_column(primary_key=True)
    categoria_id: Mapped[int | None] = mapped_column(ForeignKey("categorias.id"), nullable=True)
    grupo: Mapped[str | None] = mapped_column(String(2), nullable=True)  # letra del grupo dentro de su categoría
    nombre: Mapped[str] = mapped_column(String(100), unique=True)
    delegado: Mapped[str] = mapped_column(String(100), default="")
    telefono: Mapped[str] = mapped_column(String(40), default="")
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    # Resultado del sorteo de desempate (1 = primero), lo registra el administrador cuando todo lo demás empata
    sorteo: Mapped[int | None] = mapped_column(Integer, nullable=True)


class Jugador(Base):
    __tablename__ = "jugadores"
    id: Mapped[int] = mapped_column(primary_key=True)
    equipo_id: Mapped[int] = mapped_column(ForeignKey("equipos.id"), index=True)
    numero: Mapped[int] = mapped_column(Integer)
    nombre: Mapped[str] = mapped_column(String(120))
    documento: Mapped[str] = mapped_column(String(40), default="")
    anio_nacimiento: Mapped[int | None] = mapped_column(Integer, nullable=True)
    activo: Mapped[bool] = mapped_column(Boolean, default=True)


class Partido(Base):
    __tablename__ = "partidos"
    id: Mapped[int] = mapped_column(primary_key=True)
    local_id: Mapped[int] = mapped_column(ForeignKey("equipos.id"))
    visitante_id: Mapped[int] = mapped_column(ForeignKey("equipos.id"))
    fecha: Mapped[date] = mapped_column(Date)
    hora: Mapped[time | None] = mapped_column(Time, nullable=True)
    cancha: Mapped[str] = mapped_column(String(80), default="")
    jornada: Mapped[str] = mapped_column(String(80), default="")
    fase: Mapped[str] = mapped_column(String(20), default="grupos")
    estado: Mapped[str] = mapped_column(String(15), default="programado")  # programado|en_juego|finalizado
    # Cronómetro (cuenta regresiva). La fuente de verdad es el servidor.
    duracion_seg: Mapped[int] = mapped_column(Integer)
    num_tiempos: Mapped[int] = mapped_column(Integer)
    periodo: Mapped[int] = mapped_column(Integer, default=1)
    restante_seg: Mapped[float] = mapped_column(Float)  # restante al momento de corriendo_desde
    corriendo: Mapped[bool] = mapped_column(Boolean, default=False)
    corriendo_desde: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Descanso entre periodos: arranca solo cuando el reloj llega a 0 (instante exacto en descanso_desde).
    descanso_seg: Mapped[int] = mapped_column(Integer, default=600)
    descanso_desde: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Tiempo muerto en curso (1 minuto); se limpia al reanudar el juego.
    tm_equipo_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tm_desde: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Equipo que hace el saque inicial (informativo: el otro saca en el segundo tiempo).
    saque_inicial_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Ganado por W (el rival no se presentó): marcador administrativo, sin jugadas. None = partido normal.
    w_ganador_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    w_goles: Mapped[int] = mapped_column(Integer, default=0)  # marcador con el que se declaró (se copia de Ajustes)
    # Definición por penales de un partido de eliminación directa que terminó empatado (None = no hubo).
    penales_local: Mapped[int | None] = mapped_column(Integer, nullable=True)
    penales_visitante: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Comentarios del juez: van en el acta final.
    comentarios: Mapped[str] = mapped_column(Text, default="")


class PartidoJugador(Base):
    """Planilla de juego: copia de los jugadores del equipo al crear el partido."""

    __tablename__ = "partido_jugadores"
    id: Mapped[int] = mapped_column(primary_key=True)
    partido_id: Mapped[int] = mapped_column(ForeignKey("partidos.id"), index=True)
    equipo_id: Mapped[int] = mapped_column(ForeignKey("equipos.id"))
    jugador_id: Mapped[int] = mapped_column(ForeignKey("jugadores.id"))
    numero: Mapped[int] = mapped_column(Integer)
    nombre: Mapped[str] = mapped_column(String(120))
    documento: Mapped[str] = mapped_column(String(40), default="")
    convocado: Mapped[bool] = mapped_column(Boolean, default=True)


class Evento(Base):
    __tablename__ = "eventos"
    id: Mapped[int] = mapped_column(primary_key=True)
    partido_id: Mapped[int] = mapped_column(ForeignKey("partidos.id"), index=True)
    tipo: Mapped[str] = mapped_column(String(14))  # gol|autogol|amarilla|azul|roja|falta|tiempo_muerto
    # Eventos automáticos de las reglas AMF: azul por 5.ª falta personal o por doble amarilla.
    motivo: Mapped[str | None] = mapped_column(String(20), nullable=True)  # quinta_falta | doble_amarilla
    equipo_id: Mapped[int] = mapped_column(ForeignKey("equipos.id"))
    pj_id: Mapped[int | None] = mapped_column(ForeignKey("partido_jugadores.id"), nullable=True)
    periodo: Mapped[int] = mapped_column(Integer)
    segundo: Mapped[int] = mapped_column(Integer)  # segundos transcurridos dentro del periodo
    creado: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # Cobro de tarjetas (amarilla/azul): el valor se fija al registrarla; mientras no se pague, el jugador no puede jugar.
    valor: Mapped[int] = mapped_column(Integer, default=0)
    pagada: Mapped[bool] = mapped_column(Boolean, default=True)
    pagada_en: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    pagada_por: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # Amarilla sin cobro porque el mismo jugador recibió una azul en el partido (solo se cobra la azul).
    exonerada: Mapped[bool] = mapped_column(Boolean, default=False)


class AccionAplicada(Base):
    """Acciones del planillero ya recibidas (clave única generada en el teléfono).
    Sirve para que reenviar una acción (porque la respuesta se perdió sin señal) no la duplique."""
    __tablename__ = "acciones_aplicadas"
    clave: Mapped[str] = mapped_column(String(64), primary_key=True)
    creado: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

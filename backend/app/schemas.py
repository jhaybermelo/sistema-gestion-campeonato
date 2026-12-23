from datetime import date, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


Fase = Literal["grupos", "octavos", "cuartos", "semifinal", "tercer_puesto", "final"]


class In(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class ConfigIn(In):
    nombre: str = Field(min_length=1, max_length=150)
    duracion_min: int = Field(ge=1, le=90)
    num_tiempos: int = Field(ge=1, le=4)
    limite_faltas: int = Field(ge=1, le=50)
    pts_ganado: int = Field(ge=0, le=10)
    pts_empate: int = Field(ge=0, le=10)
    pts_perdido: int = Field(ge=0, le=10)
    max_jugadores: int = Field(12, ge=5, le=30)
    min_jugadores: int = Field(0, ge=0, le=30)
    cierre_planilla_partido: int = Field(1, ge=0, le=10)
    fase_goleador: Fase = "grupos"
    fase_valla: Fase = "semifinal"
    descanso_min: int = Field(10, ge=1, le=30)
    goles_w: int = Field(3, ge=1, le=20)
    valor_amarilla: int = Field(0, ge=0, le=100_000_000)
    valor_azul: int = Field(0, ge=0, le=100_000_000)
    valor_roja: int = Field(0, ge=0, le=100_000_000)
    encabezado_derrotero: str = Field("", max_length=200)

    @model_validator(mode="after")
    def _minimo_no_supera_maximo(self):
        if self.min_jugadores > self.max_jugadores:
            raise ValueError("El mínimo de jugadores no puede ser mayor que el máximo de la planilla")
        return self


class CategoriaIn(In):
    nombre: str = Field(min_length=1, max_length=80)
    limita_anio: bool = False
    anio_minimo: int | None = Field(None, ge=1900, le=2100)
    num_grupos: int = Field(1, ge=1, le=16)
    rama: Literal["", "masculina", "femenina", "mixta"] = ""
    valor_inscripcion: int = Field(0, ge=0, le=100_000_000)

    @model_validator(mode="after")
    def _exige_anio(self):
        if self.limita_anio and not self.anio_minimo:
            raise ValueError("Indica el año mínimo de la categoría")
        return self


class DelegadoNuevo(In):
    """Usuario que será el delegado de un equipo."""
    usuario: str = Field(pattern=r"^[A-Za-z0-9._-]{3,30}$")
    nombre: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=72)


class EquipoIn(In):
    nombre: str = Field(min_length=1, max_length=100)
    categoria_id: int | None = None
    grupo: str | None = Field(None, pattern=r"^[A-Z]$")  # solo si la categoría tiene varios grupos
    delegado: str = Field("", max_length=100)  # texto heredado; el delegado real es un usuario
    usuario_delegado: DelegadoNuevo | None = None  # solo al crear: crea el usuario del delegado a la vez
    telefono: str = Field("", max_length=40)
    activo: bool = True


class JugadorIn(In):
    numero: int | None = Field(None, ge=0, le=999)  # opcional: el número se asigna en cada partido
    nombre: str = Field(min_length=1, max_length=120)
    documento: str = Field("", max_length=40)
    anio_nacimiento: int | None = Field(None, ge=1900, le=2100)


class PartidoIn(In):
    local_id: int
    visitante_id: int
    fecha: date
    hora: time | None = None
    cancha: str = Field("", max_length=80)
    jornada: str = Field("", max_length=80)
    fase: Fase = "grupos"


class ReservaCruceIn(In):
    categoria_id: int
    fase: Literal["cuartos", "semifinal", "final"]
    indice: int = Field(ge=0, le=3)
    fecha: date
    hora: time | None = None
    cancha: str = Field("", max_length=80)
    jornada: str = Field("", max_length=80)


class ProgramarIn(In):
    """Cruces del derrotero que se programan de una vez (todos o ninguno)."""
    partidos: list[PartidoIn] = Field(min_length=1, max_length=200)


class PartidoEdit(In):
    fecha: date
    hora: time | None = None
    cancha: str = Field("", max_length=80)
    jornada: str = Field("", max_length=80)
    fase: Fase = "grupos"


class EventoIn(In):
    tipo: Literal["gol", "autogol", "amarilla", "azul", "roja", "falta", "tiempo_muerto"]
    equipo_id: int
    pj_id: int | None = None


class AjusteIn(In):
    restante_seg: int = Field(ge=0, le=60 * 90)


class AbonoIn(In):
    monto: int = Field(gt=0, le=100_000_000)
    metodo: Literal["nequi", "efectivo"]
    fecha: date | None = None  # por defecto, hoy
    nota: str = Field("", max_length=200)


class AporteIn(In):
    aportante: str = Field(min_length=1, max_length=100)
    monto: int = Field(gt=0, le=1_000_000_000)
    metodo: Literal["nequi", "efectivo"]
    fecha: date | None = None  # por defecto, hoy
    nota: str = Field("", max_length=200)


class PuntoVentaIn(In):
    nombre: str = Field(min_length=1, max_length=100)
    responsable: str = Field("", max_length=100)
    telefono: str = Field("", max_length=40)
    descripcion: str = Field("", max_length=200)
    valor: int = Field(0, ge=0, le=100_000_000)
    activo: bool = True


class CompraItemIn(In):
    producto: str = Field(min_length=1, max_length=100)
    cantidad: int = Field(ge=1, le=100_000)
    precio: int = Field(gt=0, le=100_000_000)


class CompraIn(In):
    proveedor: str = Field(min_length=1, max_length=100)
    fecha: date | None = None  # por defecto, hoy
    nota: str = Field("", max_length=200)
    items: list[CompraItemIn] = Field(min_length=1, max_length=60)


class MovimientoIn(In):
    fecha: date | None = None  # por defecto, hoy
    tipo: Literal["venta", "gasto", "fiado"]
    fondo: Literal["menor", "inscripciones", "puntos", "premiacion"] = "menor"
    concepto: str = Field(min_length=1, max_length=150)
    persona: str = Field(default="", max_length=100)  # obligatorio si es fiado
    cantidad: int = Field(default=1, ge=1, le=100_000)
    valor_unitario: int = Field(default=0, ge=0, le=1_000_000_000)  # si viene, el total = cantidad × valor unitario
    monto: int = Field(default=0, ge=0, le=1_000_000_000)  # total, si no se da el valor unitario
    metodo: Literal["nequi", "efectivo"] = "efectivo"  # en un fiado, con qué pagará


class PagoFiadoIn(In):
    fecha: date | None = None  # por defecto, hoy
    metodo: Literal["nequi", "efectivo"]


class SaqueIn(In):
    equipo_id: int | None = None  # None = quitar la marca


class PenalesIn(In):
    """Goles de la definición por penales. Los dos en None = quitar los penales."""
    local: int | None = Field(default=None, ge=0, le=99)
    visitante: int | None = Field(default=None, ge=0, le=99)


class ComentariosIn(In):
    texto: str = Field(max_length=3000)


class ConvocadoIn(In):
    """Cambio en la planilla de un partido: convocar o no al jugador, asignarle su número de juego y/o corregir su nombre."""
    convocado: bool | None = None
    numero: int | None = Field(None, ge=0, le=999)
    nombre: str | None = Field(None, min_length=1, max_length=120)

    @model_validator(mode="after")
    def _algo_que_cambiar(self):
        if self.convocado is None and self.numero is None and self.nombre is None:
            raise ValueError("Indica si el jugador está convocado, su número de juego o su nombre")
        return self


class PlanillaJugadorIn(JugadorIn):
    equipo_id: int

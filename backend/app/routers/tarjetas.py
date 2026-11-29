"""Tarjetas amarillas, azules y rojas: cobro y bloqueo.
Cada tarjeta nace con el valor vigente (Ajustes). Mientras no se marque como pagada, el jugador no puede jugar
(ver partidos.tarjetas_pendientes). Solo el administrador consulta todo y marca los pagos."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import reloj
from app.database import get_db
from app.deps import equipos_de, solo_admin, usuario_actual
from app.models import Categoria, Equipo, Evento, Partido, PartidoJugador, Usuario, numero_visible

router = APIRouter(tags=["tarjetas"])

TIPOS = ["amarilla", "azul", "roja"]
PLURAL = {"amarilla": "amarillas", "azul": "azules", "roja": "rojas"}


class MarcarIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)
    pagada: bool = True


def _consulta():
    return (
        select(Evento, PartidoJugador, Partido, Equipo, Categoria)
        .join(PartidoJugador, Evento.pj_id == PartidoJugador.id)
        .join(Partido, Evento.partido_id == Partido.id)
        .join(Equipo, PartidoJugador.equipo_id == Equipo.id)
        .outerjoin(Categoria, Equipo.categoria_id == Categoria.id)
        .where(Evento.tipo.in_(TIPOS))
        .order_by(Partido.fecha.desc(), Evento.id.desc())
    )


async def _filas(db: AsyncSession, q) -> list[dict]:
    res = (await db.execute(q)).all()
    nombres = {e.id: e.nombre for e in (await db.execute(select(Equipo))).scalars()}
    out = []
    for ev, pj, p, eq, cat in res:
        rival_id = p.visitante_id if pj.equipo_id == p.local_id else p.local_id
        out.append({
            "id": ev.id, "tipo": ev.tipo, "motivo": ev.motivo, "valor": ev.valor, "pagada": ev.pagada,
            "pagada_en": ev.pagada_en.isoformat() if ev.pagada_en else None, "pagada_por": ev.pagada_por,
            "periodo": ev.periodo, "segundo": ev.segundo,
            "partido_id": p.id, "fecha": p.fecha.isoformat(), "fase": p.fase, "partido_estado": p.estado,
            "rival": nombres.get(rival_id, "—"),
            "jugador_id": pj.jugador_id, "numero": numero_visible(pj.numero), "nombre": pj.nombre, "documento": pj.documento,
            "equipo_id": eq.id, "equipo": eq.nombre,
            "categoria_id": cat.id if cat else None, "categoria": cat.nombre if cat else None,
        })
    return out


@router.get("/tarjetas", dependencies=[Depends(solo_admin)])
async def listar(
    categoria_id: int | None = None, equipo_id: int | None = None, estado: str = "todas",
    db: AsyncSession = Depends(get_db),
):
    """Todas las tarjetas amarillas, azules y rojas (estado: pendientes | pagadas | todas)."""
    q = _consulta()
    if categoria_id is not None:
        q = q.where(Equipo.categoria_id == categoria_id)
    if equipo_id is not None:
        q = q.where(Equipo.id == equipo_id)
    if estado == "pendientes":
        q = q.where(Evento.pagada.is_(False))
    elif estado == "pagadas":
        q = q.where(Evento.pagada.is_(True))
    return await _filas(db, q)


@router.post("/tarjetas/marcar")
async def marcar(data: MarcarIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(solo_admin)):
    """Marca como pagadas (o quita el pago de) una o varias tarjetas."""
    evs = list((await db.execute(select(Evento).where(Evento.id.in_(data.ids), Evento.tipo.in_(TIPOS)))).scalars())
    if len(evs) != len(set(data.ids)):
        raise HTTPException(404, "Alguna tarjeta no existe")
    for ev in evs:
        if ev.valor == 0:
            continue  # sin costo: nada que cobrar
        ev.pagada = data.pagada
        ev.pagada_en = reloj.ahora_real() if data.pagada else None
        ev.pagada_por = u.usuario if data.pagada else None
    await db.commit()
    return await _filas(db, _consulta().where(Evento.id.in_(data.ids)))


@router.get("/tarjetas/pendientes")
async def pendientes(db: AsyncSession = Depends(get_db), u: Usuario = Depends(usuario_actual)):
    """Jugadores con tarjetas sin pagar (no pueden jugar). El delegado solo ve los de sus equipos."""
    q = _consulta().where(Evento.pagada.is_(False))
    if u.rol == "delegado":
        q = q.where(Equipo.id.in_(await equipos_de(db, u.id) or {-1}))
    por: dict[int, dict] = {}
    for f in await _filas(db, q):
        d = por.setdefault(f["jugador_id"], {
            "jugador_id": f["jugador_id"], "numero": f["numero"], "nombre": f["nombre"], "equipo_id": f["equipo_id"],
            "equipo": f["equipo"], "categoria": f["categoria"], "amarillas": 0, "azules": 0, "rojas": 0, "valor": 0,
        })
        d[PLURAL[f["tipo"]]] += 1
        d["valor"] += f["valor"]
    return sorted(por.values(), key=lambda d: (d["equipo"], d["numero"] is None, d["numero"] or 0, d["nombre"]))

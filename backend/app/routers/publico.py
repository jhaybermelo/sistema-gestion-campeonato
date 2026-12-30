"""Consulta sin usuario: tabla de posiciones, goleadores/valla y tarjetas. SOLO LECTURA.

Este router no exige sesión, así que cada dato que sale de aquí es público en internet: solo se agregan GET y los
campos se eligen uno por uno (nunca el documento de un jugador, quién registró un pago ni valores en dinero)."""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Categoria, Config
from app.routers.cruces import calcular_cruces
from app.routers.reportes import estadisticas, goles_de_jugador, goles_en_contra_de_equipo, tabla_posiciones
from app.routers.tarjetas import listar as listar_tarjetas

router = APIRouter(prefix="/publico", tags=["publico"])

CAMPOS_TARJETA = (
    "id", "tipo", "motivo", "pagada", "pagada_en", "periodo", "segundo", "fecha", "rival",
    "jugador_id", "nombre", "equipo_id", "equipo", "categoria_id", "categoria",
)


@router.get("/config")
async def config(db: AsyncSession = Depends(get_db)):
    c = await db.get(Config, 1)
    return {"nombre": c.nombre}


@router.get("/categorias")
async def categorias(db: AsyncSession = Depends(get_db)):
    return [
        {"id": c.id, "nombre": c.nombre, "num_grupos": c.num_grupos}
        for c in (await db.execute(select(Categoria).order_by(Categoria.nombre))).scalars()
    ]


@router.get("/tabla")
async def tabla(categoria_id: int | None = None, db: AsyncSession = Depends(get_db)):
    return await tabla_posiciones(categoria_id=categoria_id, grupo=None, db=db, amb=None)


@router.get("/cruces")
async def cruces(db: AsyncSession = Depends(get_db)):
    return await calcular_cruces(db)


@router.get("/estadisticas")
async def goleadores_y_valla(categoria_id: int | None = None, db: AsyncSession = Depends(get_db)):
    return await estadisticas(categoria_id=categoria_id, db=db, amb=None)


@router.get("/estadisticas/goleador/{jugador_id}")
async def goles_del_goleador(jugador_id: int, db: AsyncSession = Depends(get_db)):
    return await goles_de_jugador(jugador_id=jugador_id, db=db, amb=None)


@router.get("/estadisticas/valla/{equipo_id}")
async def goles_en_contra(equipo_id: int, db: AsyncSession = Depends(get_db)):
    return await goles_en_contra_de_equipo(equipo_id=equipo_id, db=db, amb=None)


@router.get("/tarjetas")
async def tarjetas(categoria_id: int | None = None, estado: str = "todas", db: AsyncSession = Depends(get_db)):
    filas = await listar_tarjetas(categoria_id=categoria_id, equipo_id=None, estado=estado, db=db)
    # Sin el valor en dinero; «sin_costo» solo distingue las tarjetas que no se cobran de las ya pagadas
    return [{**{k: f[k] for k in CAMPOS_TARJETA}, "sin_costo": f["valor"] == 0} for f in filas]

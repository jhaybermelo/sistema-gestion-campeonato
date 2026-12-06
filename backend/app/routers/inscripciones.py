"""Inscripción de los equipos: cada categoría tiene un valor; el administrador registra los abonos
(Nequi o efectivo) y el sistema calcula cuánto queda por pagar."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import finanzas
from app.models import Abono, Categoria, Equipo, Usuario
from app.schemas import AbonoIn

router = APIRouter(tags=["inscripciones"])
METODOS = ("nequi", "efectivo")


def _abono(a: Abono) -> dict:
    return {
        "id": a.id, "monto": a.monto, "metodo": a.metodo, "fecha": a.fecha.isoformat(),
        "nota": a.nota, "registrado_por": a.registrado_por,
    }


def _fila(e: Equipo, cat: Categoria | None, abonos: list[Abono]) -> dict:
    valor = cat.valor_inscripcion if cat else 0
    abonado = sum(a.monto for a in abonos)
    saldo = max(0, valor - abonado)
    if valor <= 0:
        estado = "sin_valor"
    elif abonado >= valor:
        estado = "pagada"
    elif abonado > 0:
        estado = "abono"
    else:
        estado = "pendiente"
    return {
        "equipo_id": e.id, "equipo": e.nombre, "activo": e.activo, "grupo": e.grupo,
        "categoria_id": cat.id if cat else None, "categoria": cat.nombre if cat else None,
        "valor": valor, "abonado": abonado, "saldo": saldo, "estado": estado,
        "abonos": [_abono(a) for a in sorted(abonos, key=lambda a: (a.fecha, a.id))],
    }


async def _filas(db: AsyncSession, equipo_id: int | None = None) -> list[dict]:
    q = select(Equipo, Categoria).outerjoin(Categoria, Equipo.categoria_id == Categoria.id).order_by(Categoria.nombre, Equipo.nombre)
    if equipo_id:
        q = q.where(Equipo.id == equipo_id)
    pares = (await db.execute(q)).all()
    por_equipo: dict[int, list[Abono]] = {}
    for a in (await db.execute(select(Abono))).scalars():
        por_equipo.setdefault(a.equipo_id, []).append(a)
    return [_fila(e, c, por_equipo.get(e.id, [])) for e, c in pares if e.activo or por_equipo.get(e.id)]


@router.get("/inscripciones", dependencies=[Depends(finanzas)])
async def listar(db: AsyncSession = Depends(get_db)):
    filas = await _filas(db)
    por_metodo = {m: sum(a["monto"] for f in filas for a in f["abonos"] if a["metodo"] == m) for m in METODOS}
    return {
        "equipos": filas,
        "total_valor": sum(f["valor"] for f in filas),
        "total_abonado": sum(f["abonado"] for f in filas),
        "total_saldo": sum(f["saldo"] for f in filas),
        "por_metodo": por_metodo,
    }


@router.post("/equipos/{equipo_id}/abonos", status_code=201)
async def abonar(equipo_id: int, data: AbonoIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(finanzas)):
    fila = (await _filas(db, equipo_id) or [None])[0]
    if not fila:
        raise HTTPException(404, "Equipo no encontrado")
    if fila["valor"] <= 0:
        raise HTTPException(400, "Define primero el valor de inscripción de la categoría (menú Categorías)")
    if data.monto > fila["saldo"]:
        raise HTTPException(409, f"El abono (${data.monto:,}) supera lo que falta por pagar (${fila['saldo']:,})".replace(",", "."))
    db.add(Abono(equipo_id=equipo_id, monto=data.monto, metodo=data.metodo, fecha=data.fecha or date.today(), nota=data.nota.strip(), registrado_por=u.usuario))
    await db.commit()
    return (await _filas(db, equipo_id))[0]


@router.put("/abonos/{abono_id}", dependencies=[Depends(finanzas)])
async def editar(abono_id: int, data: AbonoIn, db: AsyncSession = Depends(get_db)):
    a = await db.get(Abono, abono_id)
    if not a:
        raise HTTPException(404, "Abono no encontrado")
    fila = (await _filas(db, a.equipo_id))[0]
    maximo = fila["saldo"] + a.monto  # lo que cabe en este abono sin pasarse del valor
    if data.monto > maximo:
        raise HTTPException(409, f"El abono (${data.monto:,}) supera lo que se puede abonar (${maximo:,})".replace(",", "."))
    a.monto, a.metodo, a.fecha, a.nota = data.monto, data.metodo, data.fecha or a.fecha, data.nota.strip()
    await db.commit()
    return (await _filas(db, a.equipo_id))[0]


@router.delete("/abonos/{abono_id}", dependencies=[Depends(finanzas)])
async def quitar(abono_id: int, db: AsyncSession = Depends(get_db)):
    a = await db.get(Abono, abono_id)
    if not a:
        raise HTTPException(404, "Abono no encontrado")
    equipo_id = a.equipo_id
    await db.delete(a)
    await db.commit()
    return (await _filas(db, equipo_id))[0]

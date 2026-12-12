"""Derrotero (fixture) de la fase de grupos: todos contra todos dentro de cada grupo, repartido en fechas.

El derrotero se calcula a partir de los equipos activos (no se guarda): cada cruce muestra el partido
de la fase de grupos que ya exista entre esos dos equipos, sea cual sea la fecha en que se programó.
El administrador escoge un día y los cruces pendientes que se juegan ese día, y se crean los partidos."""
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import reloj
from app.database import get_db
from app.deps import ambito_actual, solo_admin
from app.models import Categoria, Equipo, Evento, Partido
from app.routers.categorias import letras
from app.routers.partidos import goles_por_equipo, nuevo_partido
from app.schemas import ProgramarIn

router = APIRouter(tags=["derrotero"])


def todos_contra_todos(ids: list[int]) -> list[tuple[list[tuple[int, int]], int | None]]:
    """Método del círculo: n-1 fechas (n si es impar, con un equipo que descansa en cada una).
    Devuelve, por fecha, los cruces (local, visitante) y el equipo que descansa."""
    eq: list[int | None] = list(ids)
    if len(eq) < 2:
        return []
    if len(eq) % 2:
        eq.append(None)
    n = len(eq)
    fijo, resto = eq[0], eq[1:]
    fechas = []
    for r in range(n - 1):
        fila = [fijo] + resto
        cruces, descansa = [], None
        for i in range(n // 2):
            a, b = fila[i], fila[n - 1 - i]
            # Alterna local y visitante para que nadie sea siempre local.
            if (i == 0 and r % 2) or (i > 0 and i % 2):
                a, b = b, a
            if a is None or b is None:
                descansa = a if b is None else b
            else:
                cruces.append((a, b))
        fechas.append((cruces, descansa))
        resto = [resto[-1]] + resto[:-1]
    return fechas


def _resumen(p: Partido, goles: dict[int, list[Evento]]) -> dict:
    reloj.normalizar(p)
    gl, gv = goles_por_equipo(goles[p.id], p)
    return {
        "id": p.id, "estado": p.estado, "fecha": p.fecha.isoformat(),
        "hora": p.hora.strftime("%H:%M") if p.hora else None, "cancha": p.cancha, "jornada": p.jornada,
        "local_id": p.local_id, "visitante_id": p.visitante_id, "goles_local": gl, "goles_visitante": gv, "w_ganador_id": p.w_ganador_id,
    }


@router.get("/derrotero/{categoria_id}")
async def ver_derrotero(categoria_id: int, db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual)):
    cat = await db.get(Categoria, categoria_id)
    if not cat:
        raise HTTPException(404, "Categoría no encontrada")
    equipos = list((await db.execute(
        select(Equipo).where(Equipo.categoria_id == cat.id, Equipo.activo).order_by(Equipo.id))).scalars())
    if amb is not None and not any(e.id in amb for e in equipos):
        raise HTTPException(403, "Esta categoría no es de tus equipos")
    nombres = {e.id: e.nombre for e in equipos}
    ids = set(nombres)

    partidos = list((await db.execute(
        select(Partido).where(Partido.fase == "grupos", Partido.local_id.in_(ids), Partido.visitante_id.in_(ids))
        .order_by(Partido.fecha, Partido.hora, Partido.id))).scalars()) if ids else []
    goles: dict[int, list[Evento]] = defaultdict(list)
    if partidos:
        for ev in (await db.execute(select(Evento).where(
                Evento.partido_id.in_([p.id for p in partidos]), Evento.tipo.in_(["gol", "autogol"])))).scalars():
            goles[ev.partido_id].append(ev)
    por_cruce: dict[frozenset, list[Partido]] = defaultdict(list)
    for p in partidos:
        por_cruce[frozenset((p.local_id, p.visitante_id))].append(p)

    grupos = letras(cat.num_grupos) if cat.num_grupos > 1 else [None]
    out = []
    for g in grupos:
        del_grupo = [e.id for e in equipos if cat.num_grupos <= 1 or e.grupo == g]
        fechas = []
        for num, (cruces, descansa) in enumerate(todos_contra_todos(del_grupo), 1):
            filas = []
            for a, b in cruces:
                ps = por_cruce.get(frozenset((a, b)), [])
                filas.append({
                    "local_id": a, "local": nombres[a], "visitante_id": b, "visitante": nombres[b],
                    "partido": _resumen(ps[0], goles) if ps else None,
                })
            fechas.append({
                "numero": num, "cruces": filas,
                "descansa_id": descansa, "descansa": nombres.get(descansa) if descansa else None,
            })
        total = len(del_grupo) * (len(del_grupo) - 1) // 2
        hechos = sum(1 for f in fechas for c in f["cruces"] if c["partido"])
        out.append({
            "grupo": g, "equipos": [{"id": i, "nombre": nombres[i]} for i in del_grupo],
            "fechas": fechas, "total": total, "programados": hechos,
        })
    await db.commit()
    return {"categoria_id": cat.id, "categoria": cat.nombre, "num_grupos": cat.num_grupos, "grupos": out}


@router.post("/derrotero/programar", status_code=201, dependencies=[Depends(solo_admin)])
async def programar(data: ProgramarIn, db: AsyncSession = Depends(get_db)):
    """Crea de una vez los partidos escogidos (todos o ninguno). Solo fase de grupos y sin repetir cruces."""
    vistos: set[frozenset] = set()
    for item in data.partidos:
        if item.fase != "grupos":
            raise HTTPException(400, "El derrotero solo programa partidos de la fase de grupos")
        cruce = frozenset((item.local_id, item.visitante_id))
        ya = (await db.execute(select(Partido.id).where(
            Partido.fase == "grupos",
            ((Partido.local_id == item.local_id) & (Partido.visitante_id == item.visitante_id))
            | ((Partido.local_id == item.visitante_id) & (Partido.visitante_id == item.local_id))).limit(1))).first()
        if ya or cruce in vistos:
            a, b = await db.get(Equipo, item.local_id), await db.get(Equipo, item.visitante_id)
            raise HTTPException(400, f"{a.nombre if a else '?'} y {b.nombre if b else '?'} ya tienen su partido de la fase de grupos")
        vistos.add(cruce)
        await nuevo_partido(db, item)
    await db.commit()
    return {"creados": len(data.partidos)}

"""Cruces de eliminación directa en tiempo real (reglamento 3.1 y 3.2). No se guardan: se calculan con la tabla de cada
grupo contando también los partidos que se están jugando, y con los partidos de eliminación que ya existan."""
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import ambito_actual, solo_admin
from app.fases import NOMBRE
from app.models import Categoria, Equipo, Evento, Partido, ReservaCruce
from app.routers.categorias import letras
from app.routers.partidos import goles_por_equipo
from app.routers.reportes import calcular_tabla
from app.schemas import ReservaCruceIn

router = APIRouter(tags=["cruces"])

# Primera ronda según el número de grupos: (puesto, grupo) contra (puesto, grupo)
LLAVES = {
    1: ("final", [((1, "A"), (2, "A"))]),  # triangular (un solo grupo): la final la juegan los dos que más puntos sumen
    2: ("semifinal", [((1, "A"), (2, "B")), ((1, "B"), (2, "A"))]),
    4: ("cuartos", [((1, "A"), (2, "D")), ((1, "B"), (2, "C")), ((1, "C"), (2, "B")), ((1, "D"), (2, "A"))]),
}
TITULO = {"cuartos": "Cuartos de final", "semifinal": "Semifinales", "final": "Final"}
NOMBRE_LLAVE = {"cuartos": "Llave", "semifinal": "Semifinal", "final": "Final"}


def _lado(origen: str, equipo_id: int | None = None, nombre: str | None = None, confirmado: bool = False) -> dict:
    return {"equipo_id": equipo_id, "equipo": nombre, "origen": origen, "confirmado": confirmado, "goles": None}


async def calcular_cruces(db: AsyncSession, amb: set[int] | None = None) -> list[dict]:
    categorias = list((await db.execute(select(Categoria).order_by(Categoria.nombre))).scalars())
    equipos = {e.id: e for e in (await db.execute(select(Equipo).where(Equipo.activo))).scalars()}
    partidos = list((await db.execute(select(Partido).order_by(Partido.fecha, Partido.hora, Partido.id))).scalars())
    goles: dict[int, list[Evento]] = defaultdict(list)
    for ev in (await db.execute(select(Evento).where(Evento.tipo.in_(["gol", "autogol"])))).scalars():
        goles[ev.partido_id].append(ev)
    tabla = await calcular_tabla(db, estados=("finalizado", "en_juego"))
    reservas = {(r.categoria_id, r.fase, r.indice): r for r in (await db.execute(select(ReservaCruce))).scalars()}

    out = []
    for cat in categorias:
        ids = {i for i, e in equipos.items() if e.categoria_id == cat.id}
        if amb is not None and not ids & amb:
            continue
        propios = [p for p in partidos if p.local_id in ids and p.visitante_id in ids]
        en_vivo = []
        for p in propios:
            if p.estado == "en_juego":
                gl, gv = goles_por_equipo(goles[p.id], p)
                en_vivo.append({"id": p.id, "fase": p.fase, "local": equipos[p.local_id].nombre, "visitante": equipos[p.visitante_id].nombre,
                                "goles_local": gl, "goles_visitante": gv, "periodo": p.periodo})
        jugando = {i for p in propios if p.estado == "en_juego" for i in (p.local_id, p.visitante_id)}

        datos = {"categoria_id": cat.id, "categoria": cat.nombre, "en_vivo": en_vivo, "rondas": [], "campeon": None}
        out.append(datos)
        if cat.num_grupos not in LLAVES:
            continue
        fase1, llaves = LLAVES[cat.num_grupos]

        grupos = {}  # letra -> (filas en orden, ya terminó, ya empezó)
        for g in letras(cat.num_grupos):
            filas = [f for f in tabla if f["categoria_id"] == cat.id and (f["grupo"] == g or cat.num_grupos == 1)]
            del_grupo = {f["equipo_id"] for f in filas}
            jugados = {frozenset((p.local_id, p.visitante_id)) for p in propios
                       if p.fase == "grupos" and p.estado == "finalizado" and p.local_id in del_grupo and p.visitante_id in del_grupo}
            termino = len(filas) > 1 and len(jugados) == len(filas) * (len(filas) - 1) // 2
            grupos[g] = (filas, termino, any(f["pj"] for f in filas))

        def clasificado(puesto: int, g: str) -> dict:
            filas, termino, empezo = grupos[g]
            origen = f"{puesto}º de la tabla" if cat.num_grupos == 1 else f"{puesto}º del grupo {g}"
            if not empezo or len(filas) < puesto:
                return _lado(origen)
            f = filas[puesto - 1]
            lado = _lado(origen, f["equipo_id"], f["equipo"], termino and not f.get("empate_sin_resolver"))
            lado["empate"] = bool(f.get("empate_sin_resolver"))
            lado["pts"] = f["pts"]
            return lado

        def jugar(fase: str, cruces: list[tuple[dict, dict]]) -> list[tuple]:
            """Une cada llave con su partido (si ya se creó) y devuelve (llave, ganador, nombre del ganador)."""
            libres = [p for p in propios if p.fase == fase]
            elegido: list[Partido | None] = [None] * len(cruces)
            for exacto in (True, False):  # primero los que coinciden con los dos equipos; luego, con uno
                for i, (a, b) in enumerate(cruces):
                    previstos = {a["equipo_id"], b["equipo_id"]} - {None}
                    if elegido[i] or not previstos or (exacto and len(previstos) < 2):
                        continue
                    for p in libres:
                        real = {p.local_id, p.visitante_id}
                        if (previstos == real) if exacto else (previstos & real):
                            elegido[i] = p
                            libres.remove(p)
                            break
            filas, ganadores = [], []
            for i, (a, b) in enumerate(cruces):
                p, ganador, partido = elegido[i], None, None
                if p:  # el partido creado manda sobre lo que proyecta la tabla
                    if b["equipo_id"] == p.local_id or a["equipo_id"] == p.visitante_id:
                        ids_p = (p.visitante_id, p.local_id)
                    else:
                        ids_p = (p.local_id, p.visitante_id)
                    gl, gv = goles_por_equipo(goles[p.id], p)
                    marcador = {p.local_id: gl, p.visitante_id: gv}
                    for lado, eid in ((a, ids_p[0]), (b, ids_p[1])):
                        lado.update(equipo_id=eid, equipo=equipos[eid].nombre, confirmado=True, empate=False,
                                    goles=marcador[eid] if p.estado != "programado" else None)
                    partido = {"id": p.id, "estado": p.estado, "fecha": p.fecha.isoformat(), "hora": p.hora.strftime("%H:%M") if p.hora else None, "periodo": p.periodo,
                               "cancha": p.cancha, "jornada": p.jornada, "fase": p.fase}
                    if p.penales_local is not None and p.penales_visitante is not None:
                        pen = {p.local_id: p.penales_local, p.visitante_id: p.penales_visitante}
                        for lado, eid in ((a, ids_p[0]), (b, ids_p[1])):
                            lado["penales"] = pen[eid]
                    if p.estado == "finalizado":
                        if gl != gv:
                            ganador = p.local_id if gl > gv else p.visitante_id
                        elif p.penales_local is not None and p.penales_visitante is not None and p.penales_local != p.penales_visitante:
                            ganador = p.local_id if p.penales_local > p.penales_visitante else p.visitante_id
                        else:  # empate sin penales: pasa el que aparezca en un partido de una fase siguiente
                            despues = {"cuartos": ("semifinal", "final"), "semifinal": ("final",)}.get(fase, ())
                            pasa = [e for e in (p.local_id, p.visitante_id) if any(q.fase in despues and e in (q.local_id, q.visitante_id) for q in propios)]
                            ganador = pasa[0] if len(pasa) == 1 else None
                for lado in (a, b):
                    lado["jugando"] = lado["equipo_id"] in jugando
                    lado["gano"] = bool(ganador) and lado["equipo_id"] == ganador
                nombre = f"{NOMBRE_LLAVE[fase]} {i + 1}" if len(cruces) > 1 else NOMBRE_LLAVE[fase]
                r = None if p else reservas.get((cat.id, fase, i))
                filas.append({"nombre": nombre, "indice": i, "local": a, "visitante": b, "partido": partido,
                              "empate": bool(p) and p.estado == "finalizado" and ganador is None,
                              "reserva": {"id": r.id, "fecha": r.fecha.isoformat(), "hora": r.hora.strftime("%H:%M") if r.hora else None,
                                          "cancha": r.cancha, "jornada": r.jornada} if r else None})
                ganadores.append((ganador, equipos[ganador].nombre if ganador else None, f"Ganador {nombre.lower() if len(cruces) > 1 else 'de la final'}"))
            # Partidos de esta fase que ya no coinciden con ningún cruce (por ejemplo, creados con equipos provisionales)
            sueltos = [{"id": p.id, "estado": p.estado, "fecha": p.fecha.isoformat(), "hora": p.hora.strftime("%H:%M") if p.hora else None,
                        "cancha": p.cancha, "jornada": p.jornada, "fase": p.fase,
                        "local": equipos[p.local_id].nombre, "visitante": equipos[p.visitante_id].nombre} for p in libres]
            datos["rondas"].append({"fase": fase, "titulo": TITULO[fase], "cruces": filas, "sueltos": sueltos})
            return ganadores

        def siguientes(g: list[tuple]) -> list[tuple[dict, dict]]:
            lados = [_lado(origen, eid, nombre, eid is not None) for eid, nombre, origen in g]
            return [(lados[i], lados[i + 1]) for i in range(0, len(lados), 2)]

        ganadores = jugar(fase1, [(clasificado(*a), clasificado(*b)) for a, b in llaves])
        if fase1 == "cuartos":
            ganadores = jugar("semifinal", siguientes(ganadores))
        campeon = ganadores if fase1 == "final" else jugar("final", siguientes(ganadores))
        datos["campeon"] = campeon[0][1]
    return out


LLAVES_POR_FASE = {"cuartos": 4, "semifinal": 2, "final": 1}


@router.put("/cruces/reserva", dependencies=[Depends(solo_admin)])
async def guardar_reserva(data: ReservaCruceIn, db: AsyncSession = Depends(get_db)):
    """Guarda (o cambia) el horario de una llave sin equipos definidos."""
    cat = await db.get(Categoria, data.categoria_id)
    if not cat or cat.num_grupos not in LLAVES:
        raise HTTPException(400, "Esta categoría no tiene cruces de eliminación directa")
    if data.fase == "cuartos" and cat.num_grupos != 4:
        raise HTTPException(400, "Esta categoría no tiene cuartos de final")
    if data.fase == "semifinal" and cat.num_grupos == 1:
        raise HTTPException(400, "Esta categoría es un triangular: solo tiene final")
    if data.indice >= LLAVES_POR_FASE[data.fase]:
        raise HTTPException(400, "Ese cruce no existe")
    r = (await db.execute(select(ReservaCruce).where(
        ReservaCruce.categoria_id == cat.id, ReservaCruce.fase == data.fase, ReservaCruce.indice == data.indice))).scalar_one_or_none()
    if not r:
        r = ReservaCruce(categoria_id=cat.id, fase=data.fase, indice=data.indice, fecha=data.fecha)
        db.add(r)
    r.fecha, r.hora, r.cancha, r.jornada = data.fecha, data.hora, data.cancha.strip(), data.jornada.strip()
    await db.commit()
    return {"id": r.id}


@router.delete("/cruces/reserva/{reserva_id}", status_code=204, dependencies=[Depends(solo_admin)])
async def quitar_reserva(reserva_id: int, db: AsyncSession = Depends(get_db)):
    r = await db.get(ReservaCruce, reserva_id)
    if not r:
        raise HTTPException(404, "Reserva no encontrada")
    await db.delete(r)
    await db.commit()


@router.get("/cruces/programacion")
async def programacion_de_cruces(db: AsyncSession = Depends(get_db)):
    """Llaves con horario reservado y sin partido creado, listas para sumarlas a la programación impresa."""
    filas = []
    for cat in await calcular_cruces(db):
        for ronda in cat["rondas"]:
            for x in ronda["cruces"]:
                r = x["reserva"]
                if not r:
                    continue
                filas.append({
                    "reserva_id": r["id"], "fecha": r["fecha"], "hora": r["hora"], "cancha": r["cancha"],
                    "categoria_id": cat["categoria_id"], "categoria": cat["categoria"], "fase": ronda["fase"], "fase_nombre": NOMBRE[ronda["fase"]],
                    "local": x["local"]["equipo"] or x["local"]["origen"], "visitante": x["visitante"]["equipo"] or x["visitante"]["origen"],
                })
    return filas


@router.get("/cruces")
async def ver_cruces(db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual)):
    return await calcular_cruces(db, amb)

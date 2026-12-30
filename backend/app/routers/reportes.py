import json
from collections import Counter, defaultdict
from datetime import date, datetime, time

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.desempate import ordenar_grupo
from app.deps import ambito_actual, solo_admin
from app.fases import FASES, NOMBRE, desde
from app.models import Base, Categoria, Config, Equipo, Evento, Jugador, Partido, PartidoJugador, numero_visible
from app.routers.partidos import goles_por_equipo
from app.schemas import ConfigIn

router = APIRouter(tags=["reportes"])


@router.get("/config")
async def obtener_config(db: AsyncSession = Depends(get_db)):
    c = await db.get(Config, 1)
    out = {k: getattr(c, k) for k in ConfigIn.model_fields}
    out["fases"] = [{"id": k, "nombre": n} for k, n in FASES]
    return out


@router.put("/config", dependencies=[Depends(solo_admin)])
async def guardar_config(data: ConfigIn, db: AsyncSession = Depends(get_db)):
    c = await db.get(Config, 1)
    for k, v in data.model_dump().items():
        setattr(c, k, v)
    await db.commit()
    return data


async def _equipos_en_alcance(db: AsyncSession, amb: set[int] | None, categoria_id: int | None) -> dict[int, str]:
    q = select(Equipo.id, Equipo.nombre).where(Equipo.activo)
    if categoria_id is not None:
        q = q.where(Equipo.categoria_id == categoria_id)
    if amb is not None:
        q = q.where(Equipo.id.in_(amb))
    return {i: n for i, n in (await db.execute(q)).all()}


@router.get("/tabla")
async def tabla_posiciones(
    categoria_id: int | None = None, grupo: str | None = None,
    db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual),
):
    """Tabla de posiciones POR GRUPO (una sola si la categoría no tiene grupos). Solo cuentan los partidos
    finalizados de la fase de grupos; los cruces de octavos, cuartos, semifinal y final no suman puntos."""
    return await calcular_tabla(db, categoria_id, grupo, amb)


async def calcular_tabla(db: AsyncSession, categoria_id: int | None = None, grupo: str | None = None,
                         amb: set[int] | None = None, estados: tuple[str, ...] = ("finalizado",)) -> list[dict]:
    """La tabla contando los partidos en los estados dados (los cruces en vivo suman también los que se juegan)."""
    cfg = await db.get(Config, 1)
    q = select(Equipo, Categoria).join(Categoria, Categoria.id == Equipo.categoria_id, isouter=True).where(Equipo.activo)
    if categoria_id is not None:
        q = q.where(Equipo.categoria_id == categoria_id)
    if amb is not None:
        q = q.where(Equipo.id.in_(amb))
    if grupo:
        q = q.where(Equipo.grupo == grupo)
    t = {}
    for e, cat in (await db.execute(q)).all():
        t[e.id] = dict(
            equipo_id=e.id, equipo=e.nombre, categoria_id=e.categoria_id, categoria=cat.nombre if cat else None,
            grupo=e.grupo if cat and cat.num_grupos > 1 else None,
            pj=0, pg=0, pe=0, pp=0, gf=0, gc=0, dg=0, pts=0, sorteo=e.sorteo,
        )
    finalizados = list((await db.execute(
        select(Partido).where(Partido.estado.in_(estados), Partido.fase == "grupos")
    )).scalars())
    evs = defaultdict(list)
    ids = [p.id for p in finalizados]
    if ids:
        qe = select(Evento).where(Evento.partido_id.in_(ids), Evento.tipo.in_(["gol", "autogol"]))
        for ev in (await db.execute(qe)).scalars():
            evs[ev.partido_id].append(ev)
    resultados: dict = defaultdict(list)  # (local, visitante) -> [(goles local, goles visitante)] para el desempate
    for p in finalizados:
        if p.local_id not in t or p.visitante_id not in t:
            continue
        L, V = t[p.local_id], t[p.visitante_id]
        if L["grupo"] != V["grupo"]:
            continue  # nunca debería ocurrir: la fase de grupos solo enfrenta equipos del mismo grupo
        a, b = goles_por_equipo(evs[p.id], p)
        resultados[(p.local_id, p.visitante_id)].append((a, b))
        L["pj"] += 1; V["pj"] += 1
        L["gf"] += a; L["gc"] += b; V["gf"] += b; V["gc"] += a
        if a > b:
            L["pg"] += 1; V["pp"] += 1; L["pts"] += cfg.pts_ganado; V["pts"] += cfg.pts_perdido
        elif a < b:
            V["pg"] += 1; L["pp"] += 1; V["pts"] += cfg.pts_ganado; L["pts"] += cfg.pts_perdido
        else:
            L["pe"] += 1; V["pe"] += 1; L["pts"] += cfg.pts_empate; V["pts"] += cfg.pts_empate
    for r in t.values():
        r["dg"] = r["gf"] - r["gc"]
    # Orden por categoría y grupo; dentro de cada uno, puntos y criterios de desempate (reglamento 3.4)
    secciones: dict[tuple, list[dict]] = defaultdict(list)
    for r in t.values():
        secciones[(r["categoria"] or "", r["grupo"] or "")].append(r)
    out: list[dict] = []
    for clave in sorted(secciones):
        out.extend(ordenar_grupo(secciones[clave], resultados, cfg.pts_ganado, cfg.pts_empate, cfg.pts_perdido))
    return out


class SorteoIn(BaseModel):
    equipo_ids: list[int] = Field(min_length=2, max_length=30)  # en el orden que salió en el sorteo


@router.put("/tabla/sorteo", dependencies=[Depends(solo_admin)])
async def registrar_sorteo(data: SorteoIn, db: AsyncSession = Depends(get_db)):
    """Registra el resultado del sorteo de desempate (moneda o balotas): el primero de la lista queda mejor ubicado."""
    if len(set(data.equipo_ids)) != len(data.equipo_ids):
        raise HTTPException(400, "Un equipo no puede repetirse en el sorteo")
    eqs = {e.id: e for e in (await db.execute(select(Equipo).where(Equipo.id.in_(data.equipo_ids)))).scalars()}
    if len(eqs) != len(data.equipo_ids):
        raise HTTPException(404, "Algún equipo no existe")
    if len({(e.categoria_id, e.grupo) for e in eqs.values()}) != 1:
        raise HTTPException(400, "El sorteo es entre equipos de la misma categoría y grupo")
    for i, eid in enumerate(data.equipo_ids, start=1):
        eqs[eid].sorteo = i
    await db.commit()
    return {"ok": True}


@router.delete("/tabla/sorteo", dependencies=[Depends(solo_admin)])
async def borrar_sorteo(categoria_id: int | None = None, db: AsyncSession = Depends(get_db)):
    """Borra los sorteos registrados (de una categoría o de todas)."""
    q = update(Equipo).values(sorteo=None)
    if categoria_id is not None:
        q = q.where(Equipo.categoria_id == categoria_id)
    await db.execute(q)
    await db.commit()
    return {"ok": True}


@router.get("/estadisticas")
async def estadisticas(
    categoria_id: int | None = None, db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual)
):
    """Goleadores y valla menos vencida (promedios por partido, desde la fase configurada) y tarjetas."""
    cfg = await db.get(Config, 1)
    equipos = await _equipos_en_alcance(db, amb, categoria_id)
    ids_eq = list(equipos)
    jugadores = (
        {j.id: j for j in (await db.execute(select(Jugador).where(Jugador.equipo_id.in_(ids_eq)))).scalars()}
        if ids_eq else {}
    )

    # --- tarjetas: todos los partidos de los equipos en alcance
    tarjetas_por_jugador: dict[int, dict] = {}
    if ids_eq:
        q = (
            select(Evento.tipo, PartidoJugador.jugador_id, PartidoJugador.equipo_id)
            .join(PartidoJugador, PartidoJugador.id == Evento.pj_id)
            .where(Evento.tipo.in_(["amarilla", "azul", "roja"]), PartidoJugador.equipo_id.in_(ids_eq))
        )
        clave = {"amarilla": "amarillas", "azul": "azules", "roja": "rojas"}
        for tipo, jid, eid in (await db.execute(q)).all():
            j = jugadores.get(jid)
            if not j:
                continue
            r = tarjetas_por_jugador.setdefault(jid, dict(
                jugador_id=jid, numero=numero_visible(j.numero), nombre=j.nombre, equipo=equipos.get(eid, ""),
                amarillas=0, azules=0, rojas=0))
            r[clave[tipo]] += 1
    tarjetas = sorted(
        tarjetas_por_jugador.values(), key=lambda r: (-r["rojas"], -r["amarillas"], -r["azules"], r["nombre"])
    )

    # --- partidos finalizados entre equipos en alcance
    partidos = []
    if ids_eq:
        partidos = list((await db.execute(
            select(Partido).where(
                Partido.estado == "finalizado", Partido.local_id.in_(ids_eq), Partido.visitante_id.in_(ids_eq),
                Partido.w_ganador_id.is_(None)
            )
        )).scalars())
    por_partido = defaultdict(list)
    pj_map: dict[int, tuple[int, int]] = {}  # id en planilla -> (jugador_id, equipo_id)
    if partidos:
        pids = [p.id for p in partidos]
        for ev in (await db.execute(
            select(Evento).where(Evento.partido_id.in_(pids), Evento.tipo.in_(["gol", "autogol"]))
        )).scalars():
            por_partido[ev.partido_id].append(ev)
        for x in (await db.execute(select(PartidoJugador).where(PartidoJugador.partido_id.in_(pids)))).scalars():
            pj_map[x.id] = (x.jugador_id, x.equipo_id)

    # --- goleadores (criterio del Mundial): 1.º más goles; 2.º menos partidos jugados por su equipo
    #     (equivale a «menos minutos»: el sistema no controla los minutos de cada jugador). Si siguen
    #     empatados comparten posición. Desde la fase configurada.
    partidos_g = [p for p in partidos if desde(p.fase, cfg.fase_goleador)]
    pj_equipo: Counter = Counter()
    for p in partidos_g:
        pj_equipo[p.local_id] += 1
        pj_equipo[p.visitante_id] += 1
    goles: Counter = Counter()
    equipo_de_jugador: dict[int, int] = {}
    for p in partidos_g:
        for ev in por_partido[p.id]:
            if ev.tipo == "gol" and ev.pj_id in pj_map:
                jid, eid = pj_map[ev.pj_id]
                goles[jid] += 1
                equipo_de_jugador[jid] = eid
    goleadores = []
    for jid, g in goles.items():
        j = jugadores.get(jid)
        eid = equipo_de_jugador[jid]
        pj = pj_equipo[eid]
        if not j or not pj:
            continue
        goleadores.append(dict(
            jugador_id=jid, numero=numero_visible(j.numero), nombre=j.nombre, equipo=equipos.get(eid, ""),
            goles=g, pj=pj, promedio=round(g / pj, 2),
        ))
    goleadores.sort(key=lambda r: (-r["goles"], r["pj"], r["nombre"]))
    for i, r in enumerate(goleadores):
        previo = goleadores[i - 1] if i else None
        mismo = previo and (previo["goles"], previo["pj"]) == (r["goles"], r["pj"])
        r["posicion"] = previo["posicion"] if mismo else i + 1
        r["empatado"] = bool(mismo) or bool(i + 1 < len(goleadores) and (goleadores[i + 1]["goles"], goleadores[i + 1]["pj"]) == (r["goles"], r["pj"]))

    # --- valla menos vencida: participan los equipos que llegaron a la fase configurada (semifinal, final…:
    #     tengan el partido programado, en juego o finalizado) y se cuentan TODOS sus partidos finalizados.
    #     Promedio = goles en contra ÷ partidos del equipo.
    clasificados: set[int] = set()
    if ids_eq:
        for lid, vid, fase in (await db.execute(
            select(Partido.local_id, Partido.visitante_id, Partido.fase).where(Partido.local_id.in_(ids_eq), Partido.visitante_id.in_(ids_eq))
        )).all():
            if desde(fase, cfg.fase_valla):
                clasificados.update((lid, vid))
    pj_v: Counter = Counter()
    gc: Counter = Counter()
    for p in [p for p in partidos if p.local_id in clasificados or p.visitante_id in clasificados]:
        a, b = goles_por_equipo(por_partido[p.id], p)
        for eid, en_contra in ((p.local_id, b), (p.visitante_id, a)):
            if eid in clasificados:
                pj_v[eid] += 1
                gc[eid] += en_contra
    valla = [
        dict(equipo_id=eid, equipo=equipos[eid], pj=pj, gc=gc[eid], promedio=round(gc[eid] / pj, 2))
        for eid, pj in pj_v.items()
    ]
    valla.sort(key=lambda r: (r["promedio"], r["gc"], -r["pj"], r["equipo"]))

    return {
        "goleadores": goleadores,
        "valla": valla,
        "tarjetas": tarjetas,
        "reglas": {"fase_goleador": NOMBRE[cfg.fase_goleador], "fase_valla": NOMBRE[cfg.fase_valla]},
    }


@router.get("/estadisticas/goleador/{jugador_id}")
async def goles_de_jugador(jugador_id: int, db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual)):
    """De dónde salen los goles de un goleador: día, rival, fase y minuto de cada uno (los mismos que cuenta el ranking)."""
    cfg = await db.get(Config, 1)
    j = await db.get(Jugador, jugador_id)
    equipos = await _equipos_en_alcance(db, amb, None)
    if not j or j.equipo_id not in equipos:
        raise HTTPException(404, "Jugador no encontrado")
    eq = await db.get(Equipo, j.equipo_id)
    cat = await db.get(Categoria, eq.categoria_id) if eq.categoria_id else None
    nombres = {e.id: e.nombre for e in (await db.execute(select(Equipo))).scalars()}
    filas = (await db.execute(
        select(Evento, Partido).join(PartidoJugador, PartidoJugador.id == Evento.pj_id).join(Partido, Partido.id == Evento.partido_id)
        .where(PartidoJugador.jugador_id == jugador_id, Evento.tipo == "gol", Partido.estado == "finalizado", Partido.w_ganador_id.is_(None))
        .order_by(Partido.fecha, Partido.hora, Evento.periodo, Evento.segundo, Evento.id)
    )).all()
    pids = {p.id for _, p in filas}
    evs_partido = defaultdict(list)
    if pids:
        for ev in (await db.execute(select(Evento).where(Evento.partido_id.in_(pids), Evento.tipo.in_(["gol", "autogol"])))).scalars():
            evs_partido[ev.partido_id].append(ev)
    goles = []
    for ev, p in filas:
        if not desde(p.fase, cfg.fase_goleador):
            continue
        gl, gv = goles_por_equipo(evs_partido[p.id], p)
        local = p.local_id == j.equipo_id
        rival_id = p.visitante_id if local else p.local_id
        goles.append(dict(
            evento_id=ev.id, partido_id=p.id, fecha=p.fecha.isoformat(), hora=p.hora.strftime("%H:%M") if p.hora else None,
            fase=p.fase, fase_nombre=NOMBRE.get(p.fase, p.fase), rival=nombres.get(rival_id, "—"),
            condicion="Local" if local else "Visitante", periodo=ev.periodo, segundo=ev.segundo,
            marcador=f"{gl} - {gv}" if local else f"{gv} - {gl}",
        ))
    return {
        "jugador_id": j.id, "numero": numero_visible(j.numero), "nombre": j.nombre, "equipo": nombres.get(j.equipo_id, ""),
        "categoria": cat.nombre if cat else None, "total": len(goles), "goles": goles,
        "desde": NOMBRE[cfg.fase_goleador],
    }


@router.get("/estadisticas/valla/{equipo_id}")
async def goles_en_contra_de_equipo(equipo_id: int, db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual)):
    """A qué partidos corresponden los goles en contra de un equipo en la valla menos vencida (todos sus partidos jugados)."""
    cfg = await db.get(Config, 1)
    equipos = await _equipos_en_alcance(db, amb, None)
    eq = await db.get(Equipo, equipo_id)
    if not eq or equipo_id not in equipos:
        raise HTTPException(404, "Equipo no encontrado")
    cat = await db.get(Categoria, eq.categoria_id) if eq.categoria_id else None
    partidos = list((await db.execute(
        select(Partido).where(
            Partido.estado == "finalizado", Partido.w_ganador_id.is_(None), (Partido.local_id == equipo_id) | (Partido.visitante_id == equipo_id)
        ).order_by(Partido.fecha, Partido.hora, Partido.id)
    )).scalars())
    nombres = {e.id: e.nombre for e in (await db.execute(select(Equipo))).scalars()}
    evs = defaultdict(list)
    if partidos:
        for ev in (await db.execute(select(Evento).where(Evento.partido_id.in_([p.id for p in partidos]), Evento.tipo.in_(["gol", "autogol"])))).scalars():
            evs[ev.partido_id].append(ev)
    filas, gc = [], 0
    for p in partidos:
        gl, gv = goles_por_equipo(evs[p.id], p)
        local = p.local_id == equipo_id
        a_favor, en_contra = (gl, gv) if local else (gv, gl)
        gc += en_contra
        filas.append(dict(
            partido_id=p.id, fecha=p.fecha.isoformat(), hora=p.hora.strftime("%H:%M") if p.hora else None,
            fase=p.fase, fase_nombre=NOMBRE.get(p.fase, p.fase), rival=nombres.get((p.visitante_id if local else p.local_id), "—"),
            condicion="Local" if local else "Visitante", a_favor=a_favor, en_contra=en_contra,
        ))
    return {
        "equipo_id": equipo_id, "equipo": eq.nombre, "categoria": cat.nombre if cat else None,
        "pj": len(filas), "gc": gc, "promedio": round(gc / len(filas), 2) if filas else 0,
        "partidos": filas, "fase_valla": NOMBRE[cfg.fase_valla],
    }


def _json_default(o):
    if isinstance(o, (date, datetime, time)):
        return o.isoformat()
    raise TypeError


@router.get("/respaldo", dependencies=[Depends(solo_admin)])
async def respaldo(db: AsyncSession = Depends(get_db)):
    """Descarga todos los datos en un JSON (copia de seguridad). Nunca incluye contraseñas."""
    out = {}
    for table in Base.metadata.sorted_tables:
        rows = (await db.execute(select(table))).mappings().all()
        out[table.name] = [{k: v for k, v in dict(r).items() if k != "password_hash"} for r in rows]
    body = json.dumps(out, default=_json_default, ensure_ascii=False, indent=1)
    fname = f"respaldo-campeonato-{date.today().isoformat()}.json"
    return Response(body, media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{fname}"'})

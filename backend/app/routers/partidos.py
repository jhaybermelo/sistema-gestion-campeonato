from collections import defaultdict
from datetime import timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import reloj
from app.database import get_db
from app.delegados import delegados_por_equipo, nombre_delegado
from app.deps import ambito_actual, operador, solo_admin, usuario_actual
from app.fases import NOMBRE
from app.models import (
    SIN_NUMERO, Categoria, Config, Equipo, Evento, Jugador, Partido, PartidoJugador, Usuario, numero_visible,
)
from app.routers.equipos import renombrar_en_planillas, validar_jugador_nuevo
from app.schemas import AjusteIn, ComentariosIn, ConvocadoIn, EventoIn, PartidoEdit, PartidoIn, PenalesIn, PlanillaJugadorIn, SaqueIn

router = APIRouter(tags=["partidos"])


async def _get(db: AsyncSession, partido_id: int) -> Partido:
    p = await db.get(Partido, partido_id)
    if not p:
        raise HTTPException(404, "Partido no encontrado")
    reloj.normalizar(p)
    return p


def goles_por_equipo(eventos: list[Evento], p: Partido) -> tuple[int, int]:
    local_id, visitante_id = p.local_id, p.visitante_id
    if p.w_ganador_id:  # ganado por W: no hubo juego
        return (p.w_goles, 0) if p.w_ganador_id == local_id else (0, p.w_goles)
    gl = gv = 0
    for ev in eventos:
        if ev.tipo == "gol":
            if ev.equipo_id == local_id:
                gl += 1
            elif ev.equipo_id == visitante_id:
                gv += 1
        elif ev.tipo == "autogol":
            if ev.equipo_id == local_id:
                gv += 1
            elif ev.equipo_id == visitante_id:
                gl += 1
    return gl, gv


async def detalle(db: AsyncSession, p: Partido) -> dict:
    cfg = await db.get(Config, 1)
    equipos = {e.id: e for e in (await db.execute(
        select(Equipo).where(Equipo.id.in_([p.local_id, p.visitante_id])))).scalars()}
    pjs = list((await db.execute(
        select(PartidoJugador).where(PartidoJugador.partido_id == p.id).order_by(PartidoJugador.numero < 0, PartidoJugador.numero, PartidoJugador.nombre))).scalars())
    evs = list((await db.execute(
        select(Evento).where(Evento.partido_id == p.id).order_by(Evento.id))).scalars())

    cont: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    faltas: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for ev in evs:
        if ev.pj_id:
            cont[ev.pj_id][ev.tipo] += 1
        if ev.tipo == "falta":
            faltas[ev.equipo_id][str(ev.periodo)] += 1
    pj_by_id = {x.id: x for x in pjs}
    # Tiempos muertos usados: {equipo_id: {periodo: True}} (AMF: 1 por periodo, no acumulable)
    tm_usados: dict[int, dict[str, bool]] = defaultdict(dict)
    for ev in evs:
        if ev.tipo == "tiempo_muerto":
            tm_usados[ev.equipo_id][str(ev.periodo)] = True
    cats = {c.id: c for c in (await db.execute(select(Categoria))).scalars()}
    dmap = await delegados_por_equipo(db, [p.local_id, p.visitante_id])
    pend = await tarjetas_pendientes(db, [x.jugador_id for x in pjs if x.jugador_id], p.id)

    def lado(eid: int) -> dict:
        e = equipos[eid]
        jug = []
        for x in pjs:
            if x.equipo_id != eid:
                continue
            c = cont[x.id]
            jug.append({
                "id": x.id, "jugador_id": x.jugador_id, "numero": numero_visible(x.numero), "nombre": x.nombre,
                "documento": x.documento, "convocado": x.convocado and not (p.estado == "programado" and x.jugador_id in pend),
                "tarjetas_pendientes": pend.get(x.jugador_id),
                "goles": c["gol"], "autogoles": c["autogol"], "amarillas": c["amarilla"],
                "azules": c["azul"], "rojas": c["roja"], "faltas": c["falta"],
                # Fuera del partido: roja (expulsión) o azul (sustitución obligatoria: 5.ª falta, doble amarilla
                # o azul directa). En ambos casos el jugador no puede volver a actuar.
                "expulsado": c["roja"] > 0,
                "fuera": c["roja"] > 0 or c["azul"] > 0,
                "salida": "roja" if c["roja"] > 0 else ("azul" if c["azul"] > 0 else None),
            })
        cat = cats.get(e.categoria_id)
        return {
            "id": e.id, "nombre": e.nombre, "delegado": nombre_delegado(e, dmap.get(eid, [])),
            "faltas": dict(faltas[eid]), "tiempos_muertos": dict(tm_usados[eid]), "jugadores": jug,
            "limita_anio": bool(cat and cat.limita_anio and cat.anio_minimo),
            "anio_minimo": cat.anio_minimo if cat and cat.limita_anio else None,
        }

    gl, gv = goles_por_equipo(evs, p)
    lado_de = {p.local_id: "local", p.visitante_id: "visitante"}
    return {
        "id": p.id, "estado": p.estado, "fecha": p.fecha.isoformat(),
        "hora": p.hora.strftime("%H:%M") if p.hora else None,
        "cancha": p.cancha, "jornada": p.jornada,
        "fase": p.fase, "fase_nombre": NOMBRE.get(p.fase, p.fase),
        "grupo": equipos[p.local_id].grupo if p.fase == "grupos" and equipos[p.local_id].categoria_id in cats and cats[equipos[p.local_id].categoria_id].num_grupos > 1 else None,
        "categoria": cats[equipos[p.local_id].categoria_id].nombre if equipos[p.local_id].categoria_id in cats else None,
        "periodo": p.periodo, "num_tiempos": p.num_tiempos, "duracion_seg": p.duracion_seg,
        "restante_seg": round(reloj.restante(p), 2), "corriendo": p.corriendo,
        "limite_faltas": cfg.limite_faltas,
        "descanso": reloj.estado_descanso(p),
        "tiempo_muerto": reloj.estado_tiempo_muerto(p),
        "nombre_campeonato": cfg.nombre, "descanso_seg": p.descanso_seg, "comentarios": p.comentarios or "",
        "saque_inicial_id": p.saque_inicial_id,
        "servidor_ms": int(reloj.ahora_real().replace(tzinfo=timezone.utc).timestamp() * 1000),
        "goles_local": gl, "goles_visitante": gv, "w_ganador_id": p.w_ganador_id, "w_goles": p.w_goles,
        "penales_local": p.penales_local, "penales_visitante": p.penales_visitante,
        "local": lado(p.local_id), "visitante": lado(p.visitante_id),
        "eventos": [{
            "id": ev.id, "tipo": ev.tipo, "equipo_id": ev.equipo_id, "lado": lado_de.get(ev.equipo_id),
            "pj_id": ev.pj_id,
            "numero": numero_visible(pj_by_id[ev.pj_id].numero) if ev.pj_id in pj_by_id else None,
            "nombre": pj_by_id[ev.pj_id].nombre if ev.pj_id in pj_by_id else None,
            "periodo": ev.periodo, "segundo": ev.segundo, "motivo": ev.motivo,
        } for ev in evs],
    }


async def tarjetas_pendientes(db: AsyncSession, jugador_ids: list[int], excluir_partido: int) -> dict[int, dict]:
    """Tarjetas (amarilla/azul) de partidos anteriores que aún no se han pagado, por jugador.
    Mientras existan, el jugador no puede jugar. Las del propio partido no cuentan."""
    if not jugador_ids:
        return {}
    filas = (await db.execute(
        select(PartidoJugador.jugador_id, Evento.tipo, Evento.valor)
        .join(PartidoJugador, Evento.pj_id == PartidoJugador.id)
        .join(Partido, Evento.partido_id == Partido.id)
        .where(PartidoJugador.jugador_id.in_(jugador_ids), Evento.tipo.in_(["amarilla", "azul", "roja"]),
               Evento.pagada.is_(False), Evento.partido_id != excluir_partido, Partido.estado != "programado")
    )).all()
    out: dict[int, dict] = {}
    for jid, tipo, valor in filas:
        d = out.setdefault(jid, {"amarillas": 0, "azules": 0, "rojas": 0, "valor": 0})
        d[{"amarilla": "amarillas", "azul": "azules", "roja": "rojas"}[tipo]] += 1
        d["valor"] += valor
    return out


def _texto_pendiente(nombre: str, pend: dict) -> str:
    partes = []
    if pend["amarillas"]:
        partes.append(f"{pend['amarillas']} amarilla{'s' if pend['amarillas'] > 1 else ''}")
    if pend["azules"]:
        partes.append(f"{pend['azules']} azul{'es' if pend['azules'] > 1 else ''}")
    if pend["rojas"]:
        partes.append(f"{pend['rojas']} roja{'s' if pend['rojas'] > 1 else ''}")
    return (f"{nombre} tiene tarjetas pendientes de pago ({' y '.join(partes)}) y no puede jugar "
            "hasta que el administrador las marque como pagadas.")


async def _valor_tarjeta(db: AsyncSession, tipo: str) -> dict:
    """Valor vigente de la tarjeta (queda guardado en ella: cambiar el precio después no afecta las ya registradas).
    Si no tiene costo, nace pagada (no hay nada que cancelar y el jugador no queda bloqueado)."""
    if tipo not in ("amarilla", "azul", "roja"):
        return {}
    cfg = await db.get(Config, 1)
    valor = {"amarilla": cfg.valor_amarilla, "azul": cfg.valor_azul, "roja": cfg.valor_roja}[tipo]
    return {"valor": valor, "pagada": valor == 0}


async def _verificar_numeros(db: AsyncSession, p: Partido) -> None:
    """Antes de iniciar, cada jugador convocado debe tener su número de juego (distinto dentro del equipo)."""
    pjs = list((await db.execute(select(PartidoJugador).where(
        PartidoJugador.partido_id == p.id, PartidoJugador.convocado))).scalars())
    for eid in (p.local_id, p.visitante_id):
        del_equipo = [x for x in pjs if x.equipo_id == eid]
        sin = [x.nombre for x in del_equipo if x.numero < 0]
        if sin:
            equipo = await db.get(Equipo, eid)
            raise HTTPException(400, f"Falta el número de juego de {len(sin)} jugador{'es' if len(sin) > 1 else ''} de {equipo.nombre}: {', '.join(sin)}. "
                                "Ingrésalos en la planilla antes de iniciar.")
        vistos: dict[int, str] = {}
        for x in del_equipo:
            if x.numero in vistos:
                raise HTTPException(400, f"El número {x.numero} lo llevan {vistos[x.numero]} y {x.nombre}. Cada jugador debe llevar un número distinto.")
            vistos[x.numero] = x.nombre


async def _verificar_grupos(db: AsyncSession, a: Equipo, b: Equipo, fase: str) -> None:
    """En la fase de grupos los dos equipos deben ser del mismo grupo (si la categoría tiene varios).
    Los cruces entre grupos son de octavos, cuartos, semifinal… y no tienen esta restricción."""
    if fase != "grupos" or a.categoria_id is None:
        return
    cat = await db.get(Categoria, a.categoria_id)
    if not cat or cat.num_grupos <= 1:
        return
    if not a.grupo or not b.grupo:
        raise HTTPException(400, f"En la fase de grupos los dos equipos deben tener grupo asignado ({cat.nombre} tiene {cat.num_grupos} grupos)")
    if a.grupo != b.grupo:
        raise HTTPException(
            400, f"En la fase de grupos los equipos deben ser del mismo grupo ({a.nombre}: Grupo {a.grupo}, {b.nombre}: Grupo {b.grupo}). "
                 "Para cruces entre grupos elige otra fase (octavos, cuartos, semifinal…)."
        )


async def aplicar_reglas(db: AsyncSession, p: Partido, pj_id: int | None) -> None:
    """Reglas automáticas de la AMF para un jugador (idempotente: deja el estado correcto
    tanto al agregar como al quitar eventos):
      - 5.ª falta personal  -> tarjeta azul (sustitución obligatoria). Las faltas se acumulan en todo el partido.
      - 2.ª amarilla        -> tarjeta azul (la doble amonestación es descalificación con sustitución).
    Si el evento que la originó se elimina, la azul automática también desaparece."""
    if pj_id is None:
        return
    evs = list((await db.execute(
        select(Evento).where(Evento.partido_id == p.id, Evento.pj_id == pj_id).order_by(Evento.id)
    )).scalars())
    for motivo, tipo, n in (("quinta_falta", "falta", 5), ("doble_amarilla", "amarilla", 2)):
        base = [e for e in evs if e.tipo == tipo]
        auto = [e for e in evs if e.tipo == "azul" and e.motivo == motivo]
        if len(base) >= n and not auto:
            origen = base[n - 1]
            db.add(Evento(
                partido_id=p.id, tipo="azul", motivo=motivo, equipo_id=origen.equipo_id, pj_id=pj_id,
                periodo=origen.periodo, segundo=origen.segundo, **(await _valor_tarjeta(db, "azul")),
            ))
        elif len(base) < n:
            for e in auto:
                await db.delete(e)
    await db.flush()
    await _una_sola_tarjeta(db, p, pj_id)


async def _una_sola_tarjeta(db: AsyncSession, p: Partido, pj_id: int) -> None:
    """Si un jugador recibe una azul en el partido (doble amarilla, 5.ª falta o directa) solo se cobra la azul:
    sus amarillas de ese partido quedan sin cobro. Si la azul se quita, las amarillas recuperan su valor.
    Una amarilla que ya se pagó no se toca."""
    evs = list((await db.execute(select(Evento).where(Evento.partido_id == p.id, Evento.pj_id == pj_id))).scalars())
    hay_azul = any(e.tipo == "azul" for e in evs)
    for e in evs:
        if e.tipo != "amarilla":
            continue
        if hay_azul and not e.exonerada and e.valor > 0 and not e.pagada:
            e.exonerada, e.valor, e.pagada = True, 0, True
        elif not hay_azul and e.exonerada:
            v = (await _valor_tarjeta(db, "amarilla"))
            e.exonerada, e.valor, e.pagada = False, v["valor"], v["pagada"]


async def _verificar_minimo(db: AsyncSession, p: Partido) -> None:
    """Antes de iniciar, cada equipo debe tener en la planilla al menos el mínimo configurado."""
    minimo = (await db.get(Config, 1)).min_jugadores
    if not minimo:
        return
    for eid in (p.local_id, p.visitante_id):
        n = (await db.execute(
            select(func.count()).select_from(PartidoJugador).where(
                PartidoJugador.partido_id == p.id, PartidoJugador.equipo_id == eid, PartidoJugador.convocado)
        )).scalar_one()
        if n < minimo:
            equipo = await db.get(Equipo, eid)
            raise HTTPException(
                400, f"{equipo.nombre} tiene {n} jugadores convocados y el mínimo para jugar es {minimo}. "
                     "Inscribe más jugadores o ajusta el mínimo en Ajustes.")


def _verificar_ambito(amb: set[int] | None, p: Partido) -> None:
    """Un delegado solo puede ver los partidos de los equipos de sus categorías."""
    if amb is not None and p.local_id not in amb and p.visitante_id not in amb:
        raise HTTPException(403, "Este partido no es de tus categorías")


async def sincronizar_planilla(db: AsyncSession, p: Partido) -> None:
    """Antes de jugarse, la planilla del partido refleja los jugadores inscritos por el delegado:
    agrega los nuevos, actualiza datos corregidos y des-convoca a los dados de baja."""
    pjs = list((await db.execute(select(PartidoJugador).where(PartidoJugador.partido_id == p.id))).scalars())
    por_jugador = {(x.equipo_id, x.jugador_id): x for x in pjs}
    activos = list((await db.execute(
        select(Jugador).where(Jugador.equipo_id.in_([p.local_id, p.visitante_id]), Jugador.activo)
    )).scalars())
    vigentes = set()
    for j in activos:
        vigentes.add((j.equipo_id, j.id))
        x = por_jugador.get((j.equipo_id, j.id))
        if x is None:
            db.add(PartidoJugador(
                partido_id=p.id, equipo_id=j.equipo_id, jugador_id=j.id,
                numero=j.numero, nombre=j.nombre, documento=j.documento,
            ))
        else:
            x.nombre, x.documento = j.nombre, j.documento
            if x.numero < 0 and j.numero >= 0:
                x.numero = j.numero  # el número del partido, una vez cargado, no se pisa
    for clave, x in por_jugador.items():
        if clave not in vigentes:
            x.convocado = False
    # Con tarjetas sin pagar de partidos anteriores no pueden jugar: quedan sin convocar.
    pend = await tarjetas_pendientes(db, [j.id for j in activos], p.id)
    for (_, jid), x in por_jugador.items():
        if jid in pend:
            x.convocado = False


async def _responder(db: AsyncSession, p: Partido) -> dict:
    await db.commit()
    # La respuesta muestra el estado de AHORA (aunque la acción se aplicara con su hora original).
    token = reloj.fijar_ahora(None)
    try:
        return await detalle(db, p)
    finally:
        reloj.restaurar_ahora(token)


# ---------- listado / CRUD ----------

@router.get("/partidos")
async def listar_partidos(db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual)):
    partidos = list((await db.execute(select(Partido).order_by(Partido.fecha, Partido.hora, Partido.id))).scalars())
    todos = {e.id: e for e in (await db.execute(select(Equipo))).scalars()}
    nombres = {i: e.nombre for i, e in todos.items()}
    cats_obj = list((await db.execute(select(Categoria))).scalars())
    cats = {c.id: c.nombre for c in cats_obj}
    multi = {c.id for c in cats_obj if c.num_grupos > 1}
    evs = defaultdict(list)
    for ev in (await db.execute(select(Evento).where(Evento.tipo.in_(["gol", "autogol"])))).scalars():
        evs[ev.partido_id].append(ev)
    out = []
    for p in partidos:
        if amb is not None and p.local_id not in amb and p.visitante_id not in amb:
            continue
        reloj.normalizar(p)
        gl, gv = goles_por_equipo(evs[p.id], p)
        out.append({
            "id": p.id, "estado": p.estado, "fecha": p.fecha.isoformat(),
            "hora": p.hora.strftime("%H:%M") if p.hora else None,
            "cancha": p.cancha, "jornada": p.jornada, "periodo": p.periodo,
            "fase": p.fase, "fase_nombre": NOMBRE.get(p.fase, p.fase),
            "grupo": todos[p.local_id].grupo if p.fase == "grupos" and p.local_id in todos and todos[p.local_id].categoria_id in multi else None,
            "categoria_id": todos[p.local_id].categoria_id if p.local_id in todos else None,
            "categoria": cats.get(todos[p.local_id].categoria_id) if p.local_id in todos else None,
            "local_id": p.local_id, "local": nombres.get(p.local_id),
            "visitante_id": p.visitante_id, "visitante": nombres.get(p.visitante_id),
            "goles_local": gl, "goles_visitante": gv, "w_ganador_id": p.w_ganador_id,
            "penales_local": p.penales_local, "penales_visitante": p.penales_visitante,
        })
    await db.commit()
    return out


async def nuevo_partido(db: AsyncSession, data: PartidoIn) -> Partido:
    """Valida y agrega el partido con su planilla (sin confirmar la transacción)."""
    if data.local_id == data.visitante_id:
        raise HTTPException(400, "El equipo local y el visitante deben ser distintos")
    eqs = []
    for eid in (data.local_id, data.visitante_id):
        e = await db.get(Equipo, eid)
        if not e or not e.activo:
            raise HTTPException(400, "Equipo no válido")
        eqs.append(e)
    if eqs[0].categoria_id != eqs[1].categoria_id:
        raise HTTPException(400, "Los dos equipos deben ser de la misma categoría")
    await _verificar_grupos(db, eqs[0], eqs[1], data.fase)
    cfg = await db.get(Config, 1)
    p = Partido(
        **data.model_dump(), estado="programado", periodo=1,
        duracion_seg=cfg.duracion_min * 60, num_tiempos=cfg.num_tiempos,
        restante_seg=cfg.duracion_min * 60, corriendo=False, descanso_seg=cfg.descanso_min * 60,
    )
    db.add(p)
    await db.flush()
    # La planilla se carga sola con los jugadores ya registrados de cada equipo.
    jugadores = (await db.execute(
        select(Jugador).where(Jugador.equipo_id.in_([data.local_id, data.visitante_id]), Jugador.activo)
    )).scalars()
    for j in jugadores:
        db.add(PartidoJugador(
            partido_id=p.id, equipo_id=j.equipo_id, jugador_id=j.id,
            numero=j.numero, nombre=j.nombre, documento=j.documento,
        ))
    return p


@router.post("/partidos", status_code=201, dependencies=[Depends(solo_admin)])
async def crear_partido(data: PartidoIn, db: AsyncSession = Depends(get_db)):
    p = await nuevo_partido(db, data)
    return await _responder(db, p)


@router.get("/partidos/{partido_id}")
async def obtener_partido(
    partido_id: int, db: AsyncSession = Depends(get_db), amb: set[int] | None = Depends(ambito_actual),
    u: Usuario = Depends(usuario_actual),
):
    p = await _get(db, partido_id)
    _verificar_ambito(amb, p)
    if p.estado == "programado":
        await sincronizar_planilla(db, p)
    d = await _responder(db, p)
    if u.rol == "delegado" and p.estado != "finalizado":
        d["comentarios"] = ""  # los comentarios del juez se publican con el acta final
    return d


@router.put("/partidos/{partido_id}", dependencies=[Depends(solo_admin)])
async def editar_partido(partido_id: int, data: PartidoEdit, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    await _verificar_grupos(db, await db.get(Equipo, p.local_id), await db.get(Equipo, p.visitante_id), data.fase)
    for k, v in data.model_dump().items():
        setattr(p, k, v)
    return await _responder(db, p)


@router.delete("/partidos/{partido_id}", status_code=204, dependencies=[Depends(solo_admin)])
async def eliminar_partido(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    await db.execute(delete(Evento).where(Evento.partido_id == partido_id))
    await db.execute(delete(PartidoJugador).where(PartidoJugador.partido_id == partido_id))
    await db.delete(p)
    await db.commit()


# ---------- cronómetro ----------

@router.post("/partidos/{partido_id}/iniciar", dependencies=[Depends(operador)])
async def iniciar(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    if p.estado == "finalizado":
        raise HTTPException(400, "El partido ya finalizó")
    if p.corriendo:
        return await _responder(db, p)
    if p.estado == "programado":
        await sincronizar_planilla(db, p)
        await _verificar_minimo(db, p)
        await _verificar_numeros(db, p)
        p.estado = "en_juego"
        p.periodo = 1
        p.restante_seg = p.duracion_seg
    if p.restante_seg <= 0:
        raise HTTPException(400, "El tiempo terminó. Pasa al siguiente tiempo o finaliza el partido.")
    p.corriendo = True
    p.corriendo_desde = reloj.ahora()
    p.tm_desde = p.tm_equipo_id = None  # al reanudar el juego termina el tiempo muerto
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/pausar", dependencies=[Depends(operador)])
async def pausar(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    reloj.congelar(p)
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/siguiente-tiempo", dependencies=[Depends(operador)])
async def siguiente_tiempo(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    if p.estado != "en_juego":
        raise HTTPException(400, "El partido no está en juego")
    if p.corriendo:
        raise HTTPException(400, "Pausa el cronómetro primero")
    if p.periodo >= p.num_tiempos:
        raise HTTPException(400, "Ya estás en el último tiempo")
    p.periodo += 1
    p.restante_seg = p.duracion_seg
    p.descanso_desde = p.tm_desde = p.tm_equipo_id = None  # termina el descanso
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/ajustar", dependencies=[Depends(operador)])
async def ajustar(partido_id: int, data: AjusteIn, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    if p.corriendo:
        raise HTTPException(400, "Pausa el cronómetro para ajustar el tiempo")
    if p.estado == "finalizado":
        raise HTTPException(400, "El partido ya finalizó")
    p.restante_seg = min(data.restante_seg, p.duracion_seg)
    if p.restante_seg <= 0:
        reloj.iniciar_descanso(p)  # el periodo se da por terminado: arranca el descanso
    else:
        p.descanso_desde = None
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/descanso", dependencies=[Depends(operador)])
async def iniciar_descanso(partido_id: int, db: AsyncSession = Depends(get_db)):
    """Arranca (o reinicia) el descanso a mano. Normalmente arranca solo al terminar el periodo."""
    p = await _get(db, partido_id)
    if p.estado != "en_juego" or p.corriendo:
        raise HTTPException(400, "El descanso solo se puede iniciar con el partido en juego y el cronómetro detenido")
    if p.periodo >= p.num_tiempos:
        raise HTTPException(400, "Ya estás en el último tiempo: no hay descanso")
    reloj.iniciar_descanso(p)
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/tiempo-muerto/terminar", dependencies=[Depends(operador)])
async def terminar_tiempo_muerto(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    p.tm_desde = p.tm_equipo_id = None
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/finalizar", dependencies=[Depends(operador)])
async def finalizar(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    if p.estado == "programado":
        raise HTTPException(400, "El partido aún no se ha iniciado")
    reloj.congelar(p)
    p.estado = "finalizado"
    p.descanso_desde = p.tm_desde = p.tm_equipo_id = None
    return await _responder(db, p)


@router.put("/partidos/{partido_id}/saque", dependencies=[Depends(operador)])
async def marcar_saque(partido_id: int, data: SaqueIn, db: AsyncSession = Depends(get_db)):
    """Marca quién hace el saque inicial (el otro equipo saca en el segundo tiempo). Solo informativo."""
    p = await _get(db, partido_id)
    if data.equipo_id not in (None, p.local_id, p.visitante_id):
        raise HTTPException(400, "El equipo no juega este partido")
    p.saque_inicial_id = data.equipo_id
    return await _responder(db, p)


@router.put("/partidos/{partido_id}/comentarios", dependencies=[Depends(operador)])
async def guardar_comentarios(partido_id: int, data: ComentariosIn, db: AsyncSession = Depends(get_db)):
    """Comentarios del juez sobre el partido (incidencias, observaciones). Aparecen en el acta."""
    p = await _get(db, partido_id)
    p.comentarios = data.texto.strip()
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/reabrir", dependencies=[Depends(solo_admin)])
async def reabrir(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    if p.w_ganador_id:
        raise HTTPException(400, "Este partido se ganó por W: usa «Quitar W» para corregirlo")
    if p.estado == "finalizado":
        p.estado = "en_juego"
        p.penales_local = p.penales_visitante = None  # si el marcador cambia, los penales ya no valen
    return await _responder(db, p)


@router.put("/partidos/{partido_id}/penales", dependencies=[Depends(operador)])
async def marcar_penales(partido_id: int, data: PenalesIn, db: AsyncSession = Depends(get_db)):
    """Registra la definición por penales de un partido de eliminación directa que terminó empatado."""
    p = await _get(db, partido_id)
    if (data.local is None) != (data.visitante is None):
        raise HTTPException(400, "Escribe los penales de los dos equipos")
    if data.local is None:
        p.penales_local = p.penales_visitante = None
        return await _responder(db, p)
    if p.fase == "grupos":
        raise HTTPException(400, "Los penales solo aplican en la eliminación directa")
    if p.estado != "finalizado" or p.w_ganador_id:
        raise HTTPException(400, "Finaliza el partido antes de registrar los penales")
    evs = (await db.execute(select(Evento).where(Evento.partido_id == p.id))).scalars().all()
    gl, gv = goles_por_equipo(evs, p)
    if gl != gv:
        raise HTTPException(400, "El partido no terminó empatado: no hay penales")
    if data.local == data.visitante:
        raise HTTPException(400, "Los penales no pueden quedar empatados: alguien tiene que ganar")
    p.penales_local, p.penales_visitante = data.local, data.visitante
    return await _responder(db, p)


# ---------- ganado por W ----------

@router.put("/partidos/{partido_id}/w", dependencies=[Depends(solo_admin)])
async def marcar_w(partido_id: int, data: SaqueIn, db: AsyncSession = Depends(get_db)):
    """Declara ganador por W a un equipo porque el otro no se presentó."""
    p = await _get(db, partido_id)
    if data.equipo_id not in (p.local_id, p.visitante_id):
        raise HTTPException(400, "Elige uno de los dos equipos del partido")
    if p.estado == "finalizado" and not p.w_ganador_id:
        raise HTTPException(400, "El partido ya finalizó")
    if (await db.execute(select(Evento.id).where(Evento.partido_id == p.id).limit(1))).first():
        raise HTTPException(409, "El partido ya tiene jugadas registradas: elimínalas antes de declararlo ganado por W")
    p.w_ganador_id, p.w_goles = data.equipo_id, (await db.get(Config, 1)).goles_w
    p.estado, p.corriendo, p.corriendo_desde = "finalizado", False, None
    p.descanso_desde = p.tm_desde = p.tm_equipo_id = None
    return await _responder(db, p)


@router.delete("/partidos/{partido_id}/w", dependencies=[Depends(solo_admin)])
async def quitar_w(partido_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    if not p.w_ganador_id:
        raise HTTPException(400, "El partido no está marcado como ganado por W")
    p.w_ganador_id, p.w_goles = None, 0
    p.estado, p.periodo, p.restante_seg = "programado", 1, p.duracion_seg
    return await _responder(db, p)


# ---------- planilla ----------

@router.patch("/partidos/{partido_id}/planilla/{pj_id}", dependencies=[Depends(operador)])
async def convocar(partido_id: int, pj_id: int, data: ConvocadoIn, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    pj = await db.get(PartidoJugador, pj_id)
    if not pj or pj.partido_id != partido_id:
        raise HTTPException(404, "Jugador no está en la planilla")
    if p.estado == "finalizado" and (data.convocado is not None or data.numero is not None):
        raise HTTPException(400, "El partido ya finalizó")
    if data.nombre is not None:  # corregir el nombre se permite siempre, también con el partido finalizado
        j = await db.get(Jugador, pj.jugador_id)
        j.nombre = data.nombre
        await renombrar_en_planillas(db, j)
        pj.nombre = data.nombre
        if data.convocado is None and data.numero is None:
            return await _responder(db, p)
    if data.convocado:
        pend = (await tarjetas_pendientes(db, [pj.jugador_id], partido_id)).get(pj.jugador_id)
        if pend:
            raise HTTPException(409, _texto_pendiente(pj.nombre, pend))
    conv = pj.convocado if data.convocado is None else data.convocado
    num = pj.numero if data.numero is None else data.numero
    if conv and num >= 0:
        otro = (await db.execute(select(PartidoJugador).where(
            PartidoJugador.partido_id == partido_id, PartidoJugador.equipo_id == pj.equipo_id,
            PartidoJugador.convocado, PartidoJugador.numero == num, PartidoJugador.id != pj.id))).scalars().first()
        if otro:
            raise HTTPException(409, f"El número {num} ya lo tiene {otro.nombre} en este partido. Cada jugador debe llevar un número distinto.")
    pj.convocado, pj.numero = conv, num
    return await _responder(db, p)


@router.post("/partidos/{partido_id}/planilla", status_code=201, dependencies=[Depends(operador)])
async def agregar_jugador(partido_id: int, data: PlanillaJugadorIn, db: AsyncSession = Depends(get_db)):
    """Registra un jugador nuevo en el equipo y lo agrega a la planilla de este partido."""
    p = await _get(db, partido_id)
    if data.equipo_id not in (p.local_id, p.visitante_id):
        raise HTTPException(400, "El equipo no juega este partido")
    await validar_jugador_nuevo(db, await db.get(Equipo, data.equipo_id), data)
    j = Jugador(equipo_id=data.equipo_id, numero=SIN_NUMERO, nombre=data.nombre,
                documento=data.documento, anio_nacimiento=data.anio_nacimiento)
    db.add(j)
    await db.flush()
    db.add(PartidoJugador(
        partido_id=partido_id, equipo_id=data.equipo_id, jugador_id=j.id,
        numero=SIN_NUMERO if data.numero is None else data.numero, nombre=j.nombre, documento=j.documento,
    ))
    return await _responder(db, p)


# ---------- eventos ----------

@router.post("/partidos/{partido_id}/eventos", status_code=201, dependencies=[Depends(operador)])
async def registrar_evento(partido_id: int, data: EventoIn, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    if p.estado == "programado":
        raise HTTPException(400, "Inicia el partido con el cronómetro antes de registrar eventos")
    if p.estado == "finalizado":
        raise HTTPException(400, "El partido ya finalizó. Reábrelo para corregir eventos.")
    if data.equipo_id not in (p.local_id, p.visitante_id):
        raise HTTPException(400, "El equipo no juega este partido")
    if data.pj_id is not None:
        pj = await db.get(PartidoJugador, data.pj_id)
        if not pj or pj.partido_id != partido_id or pj.equipo_id != data.equipo_id:
            raise HTTPException(400, "Jugador no válido para este equipo")
        if not pj.convocado:
            raise HTTPException(400, "El jugador no está convocado en la planilla")
        pend = (await tarjetas_pendientes(db, [pj.jugador_id], partido_id)).get(pj.jugador_id)
        if pend:
            raise HTTPException(409, _texto_pendiente(pj.nombre, pend))
    elif data.tipo in ("amarilla", "azul", "roja", "autogol"):
        raise HTTPException(400, "Este evento requiere un jugador")

    if data.tipo == "tiempo_muerto":
        # AMF, Regla 6: un (1) minuto por equipo y por periodo; si no se usa en el primero no se acumula.
        if data.pj_id is not None:
            raise HTTPException(400, "El tiempo muerto es del equipo, no de un jugador")
        if p.periodo > p.num_tiempos or reloj.restante(p) <= 0:
            raise HTTPException(400, "El periodo terminó: no se puede pedir tiempo muerto")
        usado = (await db.execute(
            select(Evento.id).where(
                Evento.partido_id == partido_id, Evento.tipo == "tiempo_muerto",
                Evento.equipo_id == data.equipo_id, Evento.periodo == p.periodo,
            ).limit(1)
        )).first()
        if usado:
            raise HTTPException(409, f"Este equipo ya usó su tiempo muerto del {p.periodo}º tiempo (solo hay uno por periodo)")
        reloj.congelar(p)  # el tiempo muerto detiene el cronómetro
        p.tm_equipo_id, p.tm_desde = data.equipo_id, reloj.ahora()
    elif data.pj_id is not None:
        previos = (await db.execute(
            select(Evento.tipo).where(Evento.partido_id == partido_id, Evento.pj_id == data.pj_id,
                                      Evento.tipo.in_(["roja", "azul"]))
        )).scalars().all()
        if previos:
            raise HTTPException(
                409, f"{pj.nombre} ya está fuera del partido (tarjeta {'roja' if 'roja' in previos else 'azul'}). "
                     "No puede registrar más acciones.")

    transcurrido = max(0, int(p.duracion_seg - reloj.restante(p)))
    db.add(Evento(
        partido_id=partido_id, tipo=data.tipo, equipo_id=data.equipo_id, pj_id=data.pj_id,
        periodo=p.periodo, segundo=transcurrido, **(await _valor_tarjeta(db, data.tipo)),
    ))
    await db.flush()
    await aplicar_reglas(db, p, data.pj_id)
    return await _responder(db, p)


@router.delete("/partidos/{partido_id}/eventos/{evento_id}", dependencies=[Depends(operador)])
async def eliminar_evento(partido_id: int, evento_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get(db, partido_id)
    ev = await db.get(Evento, evento_id)
    if not ev or ev.partido_id != partido_id:
        raise HTTPException(404, "Evento no encontrado")
    if ev.motivo:
        # Azul automática: quitarla equivale a quitar lo que la originó (la 2.ª amarilla o la 5.ª falta);
        # al borrar el origen, aplicar_reglas elimina la azul.
        tipo_base, n = ("amarilla", 2) if ev.motivo == "doble_amarilla" else ("falta", 5)
        base = list((await db.execute(
            select(Evento).where(Evento.partido_id == partido_id, Evento.pj_id == ev.pj_id, Evento.tipo == tipo_base)
            .order_by(Evento.id)
        )).scalars())
        origen = base[n - 1] if len(base) >= n else None
        for x in (ev, origen):
            if x and x.tipo in ("amarilla", "azul", "roja") and x.valor > 0 and x.pagada:
                raise HTTPException(409, "Esta tarjeta ya está pagada. El administrador debe quitar el pago (menú Tarjetas) antes de eliminarla.")
        pj_id = ev.pj_id
        if origen:
            await db.delete(origen)
        await db.delete(ev)
        await db.flush()
        await aplicar_reglas(db, p, pj_id)
        return await _responder(db, p)
    if ev.tipo in ("amarilla", "azul", "roja") and ev.valor > 0 and ev.pagada:
        raise HTTPException(409, "Esta tarjeta ya está pagada. El administrador debe quitar el pago (menú Tarjetas) antes de eliminarla.")
    pj_id, tipo, equipo_id = ev.pj_id, ev.tipo, ev.equipo_id
    await db.delete(ev)
    await db.flush()
    await aplicar_reglas(db, p, pj_id)
    if tipo == "tiempo_muerto" and p.tm_equipo_id == equipo_id:
        p.tm_desde = p.tm_equipo_id = None
    return await _responder(db, p)

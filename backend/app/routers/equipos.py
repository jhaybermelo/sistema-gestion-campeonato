from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.delegados import crear_delegado, datos_delegados, delegados_por_equipo, nombre_delegado, vincular_delegado
from app.deps import ambito_actual, equipos_de, solo_admin, usuario_actual
from app.models import SIN_NUMERO, Categoria, Config, Equipo, Jugador, Partido, PartidoJugador, Usuario, numero_visible
from app.routers.categorias import incumplen, validar_anio, validar_grupo
from app.schemas import DelegadoNuevo, EquipoIn, JugadorIn

router = APIRouter(tags=["equipos"])

ESTADOS_INICIADO = ("en_juego", "finalizado")


# ---------- reglas de la planilla ----------

def texto_partido(n: int) -> str:
    """Ordinal del partido en que se cierra la planilla: 'primer partido', 'segundo partido'…"""
    return {1: "primer partido", 2: "segundo partido", 3: "tercer partido"}.get(n, f"partido n.º {n}")


async def planilla_cerrada(db: AsyncSession, equipo_id: int) -> bool:
    """La planilla se cierra cuando el equipo inicia su partido n.º N (N se configura en Ajustes; 0 = nunca)."""
    n = (await db.get(Config, 1)).cierre_planilla_partido
    if n <= 0:
        return False
    q = select(func.count()).select_from(Partido).where(
        (Partido.local_id == equipo_id) | (Partido.visitante_id == equipo_id), Partido.estado.in_(ESTADOS_INICIADO),
        Partido.w_ganador_id.is_(None),  # un partido por W no se jugó: no cierra la planilla
    )
    return (await db.execute(q)).scalar_one() >= n


async def equipos_con_planilla_cerrada(db: AsyncSession) -> set[int]:
    n = (await db.get(Config, 1)).cierre_planilla_partido
    if n <= 0:
        return set()
    cuenta: dict[int, int] = {}
    q = select(Partido.local_id, Partido.visitante_id).where(Partido.estado.in_(ESTADOS_INICIADO), Partido.w_ganador_id.is_(None))
    for fila in (await db.execute(q)).all():
        for x in fila:
            cuenta[x] = cuenta.get(x, 0) + 1
    return {e for e, c in cuenta.items() if c >= n}


async def autorizar_plantel(db: AsyncSession, u: Usuario, equipo_id: int) -> None:
    """Quién puede inscribir, editar o dar de baja jugadores de un equipo."""
    if u.rol == "admin":
        return
    if u.rol == "delegado":
        if equipo_id not in await equipos_de(db, u.id):
            raise HTTPException(403, "Solo puedes gestionar los jugadores de tus equipos")
        if await planilla_cerrada(db, equipo_id):
            n = (await db.get(Config, 1)).cierre_planilla_partido
            raise HTTPException(403, f"La planilla está cerrada: tu equipo ya inició su {texto_partido(n)}")
        return
    raise HTTPException(403, "No tienes permiso para gestionar jugadores")


# ---------- serialización ----------

def _jugador(j: Jugador) -> dict:
    return {
        "id": j.id, "equipo_id": j.equipo_id, "numero": numero_visible(j.numero), "nombre": j.nombre,
        "documento": j.documento, "anio_nacimiento": j.anio_nacimiento,
    }


def _equipo(
    e: Equipo, cat: Categoria | None, n: int = 0, jugadores: list[Jugador] | None = None,
    delegados: list[Usuario] | None = None, ver_login: bool = False, **extra,
) -> dict:
    us = delegados or []
    d = {
        "id": e.id, "nombre": e.nombre, "telefono": e.telefono, "activo": e.activo,
        # El delegado es un usuario del sistema; si aún no tiene, se muestra el texto heredado.
        "delegado": nombre_delegado(e, us), "delegado_texto": e.delegado,
        "delegados": datos_delegados(us, ver_login),
        "categoria_id": e.categoria_id,
        "categoria": cat.nombre if cat else None,
        "num_grupos": cat.num_grupos if cat else 1,
        "grupo": e.grupo if cat and cat.num_grupos > 1 else None,
        "limita_anio": bool(cat and cat.limita_anio and cat.anio_minimo),
        "anio_minimo": cat.anio_minimo if cat and cat.limita_anio else None,
        "num_jugadores": len(jugadores) if jugadores is not None else n,
        **extra,
    }
    if jugadores is not None:
        d["jugadores"] = [_jugador(j) for j in jugadores]
    return d


async def _get_equipo(db: AsyncSession, equipo_id: int) -> Equipo:
    e = await db.get(Equipo, equipo_id)
    if not e:
        raise HTTPException(404, "Equipo no encontrado")
    return e


async def _categoria(db: AsyncSession, categoria_id: int | None) -> Categoria | None:
    if categoria_id is None:
        return None
    c = await db.get(Categoria, categoria_id)
    if not c:
        raise HTTPException(400, "Categoría no válida")
    return c


async def _jugadores_activos(db: AsyncSession, equipo_id: int) -> list[Jugador]:
    r = await db.execute(
        select(Jugador).where(Jugador.equipo_id == equipo_id, Jugador.activo).order_by(Jugador.numero < 0, Jugador.numero, Jugador.nombre)
    )
    return list(r.scalars())


async def _validar_numero(db: AsyncSession, equipo_id: int, numero: int | None, excepto: int | None = None):
    if numero is None:
        return
    q = select(Jugador.id).where(Jugador.equipo_id == equipo_id, Jugador.numero == numero, Jugador.activo)
    if excepto:
        q = q.where(Jugador.id != excepto)
    if (await db.execute(q)).first():
        raise HTTPException(409, f"El número {numero} ya está en uso en este equipo")


async def validar_jugador_nuevo(
    db: AsyncSession, equipo: Equipo, data: JugadorIn, excepto: int | None = None, contar: bool = True
):
    """Número libre, planilla no llena y año de nacimiento acorde a la categoría (si la regla está marcada)."""
    await _validar_numero(db, equipo.id, data.numero, excepto)
    if contar:
        maximo = (await db.get(Config, 1)).max_jugadores
        actuales = (await db.execute(
            select(func.count()).select_from(Jugador).where(Jugador.equipo_id == equipo.id, Jugador.activo)
        )).scalar_one()
        if actuales >= maximo:
            raise HTTPException(409, f"La planilla es de {maximo} jugadores y ya está completa")
    validar_anio(await _categoria(db, equipo.categoria_id), data.anio_nacimiento)


async def renombrar_en_planillas(db: AsyncSession, j: Jugador) -> None:
    """Las planillas guardan una copia del nombre: una corrección se refleja también en partidos ya creados."""
    await db.execute(update(PartidoJugador).where(PartidoJugador.jugador_id == j.id).values(nombre=j.nombre))


# ---------- equipos ----------

@router.get("/equipos")
async def listar_equipos(
    db: AsyncSession = Depends(get_db), u: Usuario = Depends(usuario_actual), amb: set[int] | None = Depends(ambito_actual)
):
    cuentas = dict(
        (await db.execute(
            select(Jugador.equipo_id, func.count()).where(Jugador.activo).group_by(Jugador.equipo_id)
        )).all()
    )
    cats = {c.id: c for c in (await db.execute(select(Categoria))).scalars()}
    cerradas = await equipos_con_planilla_cerrada(db)
    propios = await equipos_de(db, u.id) if u.rol == "delegado" else set()
    cfg = await db.get(Config, 1)
    q = select(Equipo).order_by(Equipo.nombre)
    if amb is not None:
        q = q.where(Equipo.id.in_(amb))
    equipos = list((await db.execute(q)).scalars())
    dmap = await delegados_por_equipo(db, [e.id for e in equipos])
    return [
        _equipo(
            e, cats.get(e.categoria_id), n=cuentas.get(e.id, 0),
            delegados=dmap.get(e.id), ver_login=u.rol == "admin",
            es_propio=e.id in propios, planilla_cerrada=e.id in cerradas, max_jugadores=cfg.max_jugadores,
            min_jugadores=cfg.min_jugadores, cierre_planilla_partido=cfg.cierre_planilla_partido,
        )
        for e in equipos
    ]


@router.post("/equipos", status_code=201, dependencies=[Depends(solo_admin)])
async def crear_equipo(data: EquipoIn, db: AsyncSession = Depends(get_db)):
    cat = await _categoria(db, data.categoria_id)
    existe = await db.execute(select(Equipo.id).where(func.lower(Equipo.nombre) == data.nombre.lower()))
    if existe.first():
        raise HTTPException(409, "Ya existe un equipo con ese nombre")
    grupo = validar_grupo(cat, data.grupo)
    e = Equipo(**data.model_dump(exclude={"usuario_delegado", "grupo"}), grupo=grupo)
    db.add(e)
    await db.flush()
    delegados = []
    if data.usuario_delegado:
        delegados.append(await crear_delegado(db, data.usuario_delegado, e.id))
    await db.commit()
    return _equipo(e, cat, jugadores=[], delegados=delegados, ver_login=True)


@router.get("/equipos/{equipo_id}")
async def obtener_equipo(
    equipo_id: int, db: AsyncSession = Depends(get_db), u: Usuario = Depends(usuario_actual),
    amb: set[int] | None = Depends(ambito_actual),
):
    e = await _get_equipo(db, equipo_id)
    if amb is not None and equipo_id not in amb:
        raise HTTPException(403, "Este equipo no es de tus categorías")
    cerrada = await planilla_cerrada(db, equipo_id)
    es_propio = equipo_id in await equipos_de(db, u.id) if u.rol == "delegado" else False
    cfg = await db.get(Config, 1)
    puede_editar = u.rol == "admin" or (u.rol == "delegado" and es_propio and not cerrada)
    return _equipo(
        e, await _categoria(db, e.categoria_id), jugadores=await _jugadores_activos(db, equipo_id),
        delegados=(await delegados_por_equipo(db, [equipo_id])).get(equipo_id), ver_login=u.rol == "admin",
        es_propio=es_propio, planilla_cerrada=cerrada, max_jugadores=cfg.max_jugadores,
        min_jugadores=cfg.min_jugadores, cierre_planilla_partido=cfg.cierre_planilla_partido,
        puede_editar_plantel=puede_editar,
    )


@router.put("/equipos/{equipo_id}", dependencies=[Depends(solo_admin)])
async def editar_equipo(equipo_id: int, data: EquipoIn, db: AsyncSession = Depends(get_db)):
    e = await _get_equipo(db, equipo_id)
    cat = await _categoria(db, data.categoria_id)
    dup = await db.execute(
        select(Equipo.id).where(func.lower(Equipo.nombre) == data.nombre.lower(), Equipo.id != equipo_id)
    )
    if dup.first():
        raise HTTPException(409, "Ya existe un equipo con ese nombre")
    grupo = validar_grupo(cat, data.grupo)
    if grupo != e.grupo and data.categoria_id == e.categoria_id:
        # cambiar de grupo con partidos de la fase de grupos desordenaría las tablas
        if (await db.execute(
            select(Partido.id).where(
                (Partido.local_id == equipo_id) | (Partido.visitante_id == equipo_id), Partido.fase == "grupos"
            ).limit(1)
        )).first():
            raise HTTPException(409, "El equipo ya tiene partidos de la fase de grupos: no se puede cambiar de grupo.")
    if cat and data.categoria_id != e.categoria_id:
        if (await db.execute(
            select(Partido.id).where((Partido.local_id == equipo_id) | (Partido.visitante_id == equipo_id)).limit(1)
        )).first():
            raise HTTPException(409, "El equipo ya tiene partidos: no se puede cambiar de categoría.")
        malos = await incumplen(db, cat, equipo_id=equipo_id)
        if malos:
            raise HTTPException(
                409, f"Jugadores que no cumplen la categoría {cat.nombre}: " + "; ".join(malos[:5])
            )
    for k, v in data.model_dump(exclude={"usuario_delegado", "grupo"}).items():
        setattr(e, k, v)
    e.grupo = grupo
    await db.commit()
    return _equipo(
        e, cat, jugadores=await _jugadores_activos(db, equipo_id),
        delegados=(await delegados_por_equipo(db, [equipo_id])).get(equipo_id), ver_login=True,
    )


@router.delete("/equipos/{equipo_id}", status_code=204, dependencies=[Depends(solo_admin)])
async def eliminar_equipo(equipo_id: int, db: AsyncSession = Depends(get_db)):
    from app.models import Abono, UsuarioEquipo

    e = await _get_equipo(db, equipo_id)
    usado = await db.execute(
        select(Partido.id).where((Partido.local_id == equipo_id) | (Partido.visitante_id == equipo_id)).limit(1)
    )
    if usado.first():
        raise HTTPException(409, "El equipo tiene partidos registrados. Márcalo como inactivo en lugar de eliminarlo.")
    if (await db.execute(select(Abono.id).where(Abono.equipo_id == equipo_id).limit(1))).first():
        raise HTTPException(409, "El equipo tiene abonos de inscripción registrados. Márcalo como inactivo en lugar de eliminarlo.")
    await db.execute(delete(UsuarioEquipo).where(UsuarioEquipo.equipo_id == equipo_id))
    await db.execute(delete(Jugador).where(Jugador.equipo_id == equipo_id))
    await db.delete(e)
    await db.commit()


# ---------- jugadores (admin, o el delegado del equipo mientras la planilla esté abierta) ----------

@router.post("/equipos/{equipo_id}/jugadores", status_code=201)
async def crear_jugador(
    equipo_id: int, data: JugadorIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(usuario_actual)
):
    e = await _get_equipo(db, equipo_id)
    await autorizar_plantel(db, u, equipo_id)
    await validar_jugador_nuevo(db, e, data)
    datos = data.model_dump()
    datos["numero"] = SIN_NUMERO if datos["numero"] is None else datos["numero"]
    j = Jugador(equipo_id=equipo_id, **datos)
    db.add(j)
    await db.commit()
    return _jugador(j)


@router.put("/jugadores/{jugador_id}")
async def editar_jugador(
    jugador_id: int, data: JugadorIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(usuario_actual)
):
    j = await db.get(Jugador, jugador_id)
    if not j or not j.activo:
        raise HTTPException(404, "Jugador no encontrado")
    await autorizar_plantel(db, u, j.equipo_id)
    await validar_jugador_nuevo(db, await _get_equipo(db, j.equipo_id), data, excepto=j.id, contar=False)
    for k, v in data.model_dump().items():
        if k == "numero" and v is None:
            continue  # sin número en el formulario: se conserva el que tuviera
        setattr(j, k, v)
    await renombrar_en_planillas(db, j)
    await db.commit()
    return _jugador(j)


@router.delete("/jugadores/{jugador_id}", status_code=204)
async def eliminar_jugador(
    jugador_id: int, db: AsyncSession = Depends(get_db), u: Usuario = Depends(usuario_actual)
):
    """Si el jugador ya aparece en alguna planilla de partido se desactiva (conserva el historial)."""
    j = await db.get(Jugador, jugador_id)
    if not j:
        raise HTTPException(404, "Jugador no encontrado")
    await autorizar_plantel(db, u, j.equipo_id)
    usado = await db.execute(select(PartidoJugador.id).where(PartidoJugador.jugador_id == jugador_id).limit(1))
    if usado.first():
        j.activo = False
    else:
        await db.delete(j)
    await db.commit()


# ---------- delegados del equipo (usuarios con rol "delegado") ----------

async def _equipo_para_admin(db: AsyncSession, e: Equipo) -> dict:
    cfg = await db.get(Config, 1)
    return _equipo(
        e, await _categoria(db, e.categoria_id), jugadores=await _jugadores_activos(db, e.id),
        delegados=(await delegados_por_equipo(db, [e.id])).get(e.id), ver_login=True,
        planilla_cerrada=await planilla_cerrada(db, e.id), max_jugadores=cfg.max_jugadores,
        min_jugadores=cfg.min_jugadores, cierre_planilla_partido=cfg.cierre_planilla_partido,
        puede_editar_plantel=True,
    )


@router.post("/equipos/{equipo_id}/delegados/nuevo", status_code=201, dependencies=[Depends(solo_admin)])
async def crear_delegado_del_equipo(equipo_id: int, data: DelegadoNuevo, db: AsyncSession = Depends(get_db)):
    """Crea un usuario nuevo con rol delegado y lo asigna a este equipo."""
    e = await _get_equipo(db, equipo_id)
    await crear_delegado(db, data, equipo_id)
    await db.commit()
    return await _equipo_para_admin(db, e)


@router.post("/equipos/{equipo_id}/delegados/{usuario_id}", status_code=201, dependencies=[Depends(solo_admin)])
async def asignar_delegado(equipo_id: int, usuario_id: int, db: AsyncSession = Depends(get_db)):
    """Asigna a este equipo un usuario delegado que ya existe (un delegado puede tener varios equipos)."""
    e = await _get_equipo(db, equipo_id)
    await vincular_delegado(db, usuario_id, equipo_id)
    await db.commit()
    return await _equipo_para_admin(db, e)


@router.delete("/equipos/{equipo_id}/delegados/{usuario_id}", dependencies=[Depends(solo_admin)])
async def quitar_delegado(equipo_id: int, usuario_id: int, db: AsyncSession = Depends(get_db)):
    """Quita al delegado de este equipo (el usuario sigue existiendo)."""
    from app.models import UsuarioEquipo

    e = await _get_equipo(db, equipo_id)
    await db.execute(
        delete(UsuarioEquipo).where(UsuarioEquipo.equipo_id == equipo_id, UsuarioEquipo.usuario_id == usuario_id)
    )
    await db.commit()
    return await _equipo_para_admin(db, e)

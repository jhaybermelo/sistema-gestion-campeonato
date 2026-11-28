"""El delegado de un equipo es un USUARIO del sistema (rol "delegado"), vinculado al equipo.
El campo de texto `Equipo.delegado` queda solo como dato heredado de antes de que existieran los usuarios."""
from collections import defaultdict

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Equipo, Usuario, UsuarioEquipo
from app.schemas import DelegadoNuevo
from app.security import hash_password


async def delegados_por_equipo(db: AsyncSession, equipo_ids: list[int]) -> dict[int, list[Usuario]]:
    if not equipo_ids:
        return {}
    q = (
        select(UsuarioEquipo.equipo_id, Usuario)
        .join(Usuario, Usuario.id == UsuarioEquipo.usuario_id)
        .where(UsuarioEquipo.equipo_id.in_(equipo_ids), Usuario.rol == "delegado")
        .order_by(Usuario.nombre)
    )
    out: dict[int, list[Usuario]] = defaultdict(list)
    for eid, u in (await db.execute(q)).all():
        out[eid].append(u)
    return out


def nombre_delegado(e: Equipo, usuarios: list[Usuario]) -> str:
    """Nombre(s) del delegado para mostrar: los usuarios vinculados o, si no hay, el texto heredado."""
    nombres = [u.nombre for u in usuarios if u.activo]
    return ", ".join(nombres) if nombres else (e.delegado or "")


def datos_delegados(usuarios: list[Usuario], ver_login: bool) -> list[dict]:
    """Solo el administrador ve el nombre de usuario con el que entra cada delegado."""
    out = []
    for u in usuarios:
        d = {"id": u.id, "nombre": u.nombre, "activo": u.activo}
        if ver_login:
            d["usuario"] = u.usuario
        out.append(d)
    return out


async def crear_delegado(db: AsyncSession, data: DelegadoNuevo, equipo_id: int) -> Usuario:
    """Crea el usuario del delegado y lo vincula al equipo (sin hacer commit)."""
    usuario = data.usuario.lower()
    if (await db.execute(select(Usuario.id).where(Usuario.usuario == usuario))).first():
        raise HTTPException(409, f"Ya existe un usuario «{usuario}». Elige otro nombre de acceso o asigna ese usuario.")
    u = Usuario(
        usuario=usuario, nombre=data.nombre, rol="delegado",
        password_hash=await run_in_threadpool(hash_password, data.password),
    )
    db.add(u)
    await db.flush()
    db.add(UsuarioEquipo(usuario_id=u.id, equipo_id=equipo_id))
    return u


async def vincular_delegado(db: AsyncSession, usuario_id: int, equipo_id: int) -> Usuario:
    u = await db.get(Usuario, usuario_id)
    if not u or u.rol != "delegado":
        raise HTTPException(400, "El usuario no existe o no tiene el rol de delegado")
    ya = await db.execute(
        select(UsuarioEquipo.id).where(UsuarioEquipo.usuario_id == usuario_id, UsuarioEquipo.equipo_id == equipo_id)
    )
    if ya.first():
        raise HTTPException(409, "Ese usuario ya es delegado de este equipo")
    db.add(UsuarioEquipo(usuario_id=usuario_id, equipo_id=equipo_id))
    return u

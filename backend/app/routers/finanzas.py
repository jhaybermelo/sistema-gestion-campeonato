"""Dinero del campeonato (administrador y rol ventas): puntos de venta con su cuota y abonos, y la caja diaria
con las ventas y los gastos de cada día."""
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import finanzas
from app.models import Abono, AbonoPunto, Aporte, Movimiento, PuntoVenta, SoporteMovimiento, Usuario
from app.routers.compras import MAX_SOPORTE, _tipo_soporte, compras
from app.schemas import AbonoIn, AporteIn, MovimientoIn, PagoFiadoIn, PuntoVentaIn

router = APIRouter(tags=["finanzas"], dependencies=[Depends(finanzas)])
METODOS = ("nequi", "efectivo")


def _pesos(n: int) -> str:
    return f"${n:,}".replace(",", ".")


# ---------------- puntos de venta ----------------

def _punto(p: PuntoVenta, abonos: list[AbonoPunto]) -> dict:
    abonado = sum(a.monto for a in abonos)
    saldo = max(0, p.valor - abonado)
    estado = "sin_valor" if p.valor <= 0 else "pagada" if abonado >= p.valor else "abono" if abonado else "pendiente"
    return {
        "id": p.id, "nombre": p.nombre, "responsable": p.responsable, "telefono": p.telefono,
        "descripcion": p.descripcion, "valor": p.valor, "activo": p.activo,
        "abonado": abonado, "saldo": saldo, "estado": estado,
        "abonos": [
            {"id": a.id, "monto": a.monto, "metodo": a.metodo, "fecha": a.fecha.isoformat(), "nota": a.nota, "registrado_por": a.registrado_por}
            for a in sorted(abonos, key=lambda a: (a.fecha, a.id))
        ],
    }


async def _puntos(db: AsyncSession, punto_id: int | None = None) -> list[dict]:
    q = select(PuntoVenta).order_by(PuntoVenta.nombre)
    if punto_id:
        q = q.where(PuntoVenta.id == punto_id)
    por: dict[int, list[AbonoPunto]] = {}
    for a in (await db.execute(select(AbonoPunto))).scalars():
        por.setdefault(a.punto_id, []).append(a)
    return [_punto(p, por.get(p.id, [])) for p in (await db.execute(q)).scalars()]


async def _get_punto(db: AsyncSession, punto_id: int) -> PuntoVenta:
    p = await db.get(PuntoVenta, punto_id)
    if not p:
        raise HTTPException(404, "Punto de venta no encontrado")
    return p


async def _nombre_libre(db: AsyncSession, nombre: str, excepto: int | None = None):
    q = select(PuntoVenta.id).where(PuntoVenta.nombre.ilike(nombre))
    if excepto:
        q = q.where(PuntoVenta.id != excepto)
    if (await db.execute(q)).first():
        raise HTTPException(409, "Ya existe un punto de venta con ese nombre")


@router.get("/puntos-venta")
async def listar_puntos(db: AsyncSession = Depends(get_db)):
    filas = await _puntos(db)
    return {
        "puntos": filas,
        "total_valor": sum(f["valor"] for f in filas if f["activo"]),
        "total_abonado": sum(f["abonado"] for f in filas),
        "total_saldo": sum(f["saldo"] for f in filas if f["activo"]),
        "por_metodo": {m: sum(a["monto"] for f in filas for a in f["abonos"] if a["metodo"] == m) for m in METODOS},
    }


@router.post("/puntos-venta", status_code=201)
async def crear_punto(data: PuntoVentaIn, db: AsyncSession = Depends(get_db)):
    await _nombre_libre(db, data.nombre.strip())
    p = PuntoVenta(**{**data.model_dump(), "nombre": data.nombre.strip()})
    db.add(p)
    await db.commit()
    return (await _puntos(db, p.id))[0]


@router.put("/puntos-venta/{punto_id}")
async def editar_punto(punto_id: int, data: PuntoVentaIn, db: AsyncSession = Depends(get_db)):
    p = await _get_punto(db, punto_id)
    await _nombre_libre(db, data.nombre.strip(), excepto=punto_id)
    for k, v in data.model_dump().items():
        setattr(p, k, v.strip() if isinstance(v, str) else v)
    await db.commit()
    return (await _puntos(db, punto_id))[0]


@router.delete("/puntos-venta/{punto_id}", status_code=204)
async def eliminar_punto(punto_id: int, db: AsyncSession = Depends(get_db)):
    p = await _get_punto(db, punto_id)
    if (await db.execute(select(AbonoPunto.id).where(AbonoPunto.punto_id == punto_id).limit(1))).first():
        raise HTTPException(409, "El punto de venta tiene abonos registrados. Márcalo como inactivo en lugar de eliminarlo.")
    await db.delete(p)
    await db.commit()


@router.post("/puntos-venta/{punto_id}/abonos", status_code=201)
async def abonar_punto(punto_id: int, data: AbonoIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(finanzas)):
    fila = (await _puntos(db, punto_id) or [None])[0]
    if not fila:
        raise HTTPException(404, "Punto de venta no encontrado")
    if fila["valor"] <= 0:
        raise HTTPException(400, "Define primero el valor que debe pagar este punto de venta")
    if data.monto > fila["saldo"]:
        raise HTTPException(409, f"El abono ({_pesos(data.monto)}) supera lo que falta por pagar ({_pesos(fila['saldo'])})")
    db.add(AbonoPunto(punto_id=punto_id, monto=data.monto, metodo=data.metodo, fecha=data.fecha or date.today(), nota=data.nota.strip(), registrado_por=u.usuario))
    await db.commit()
    return (await _puntos(db, punto_id))[0]


@router.put("/abonos-punto/{abono_id}")
async def editar_abono_punto(abono_id: int, data: AbonoIn, db: AsyncSession = Depends(get_db)):
    a = await db.get(AbonoPunto, abono_id)
    if not a:
        raise HTTPException(404, "Abono no encontrado")
    fila = (await _puntos(db, a.punto_id))[0]
    maximo = fila["saldo"] + a.monto
    if data.monto > maximo:
        raise HTTPException(409, f"El abono ({_pesos(data.monto)}) supera lo que se puede abonar ({_pesos(maximo)})")
    a.monto, a.metodo, a.fecha, a.nota = data.monto, data.metodo, data.fecha or a.fecha, data.nota.strip()
    await db.commit()
    return (await _puntos(db, a.punto_id))[0]


@router.delete("/abonos-punto/{abono_id}")
async def quitar_abono_punto(abono_id: int, db: AsyncSession = Depends(get_db)):
    a = await db.get(AbonoPunto, abono_id)
    if not a:
        raise HTTPException(404, "Abono no encontrado")
    punto_id = a.punto_id
    await db.delete(a)
    await db.commit()
    return (await _puntos(db, punto_id))[0]


# ---------------- aportes para la premiación ----------------
# Dinero que dan personas o empresas para los premios del evento. Es un fondo aparte (como inscripciones y puntos de
# venta): no entra a la caja menor; sus gastos se registran con fondo "premiacion".

def _aporte(a: Aporte) -> dict:
    return {"id": a.id, "aportante": a.aportante, "monto": a.monto, "metodo": a.metodo, "fecha": a.fecha.isoformat(), "nota": a.nota, "registrado_por": a.registrado_por}


@router.get("/aportes")
async def listar_aportes(db: AsyncSession = Depends(get_db)):
    filas = list((await db.execute(select(Aporte).order_by(Aporte.fecha.desc(), Aporte.id.desc()))).scalars())
    return {
        "aportes": [_aporte(a) for a in filas],
        "total": sum(a.monto for a in filas),
        "por_metodo": {x: sum(a.monto for a in filas if a.metodo == x) for x in METODOS},
    }


@router.post("/aportes", status_code=201)
async def crear_aporte(data: AporteIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(finanzas)):
    a = Aporte(aportante=data.aportante.strip(), monto=data.monto, metodo=data.metodo, fecha=data.fecha or date.today(), nota=data.nota.strip(), registrado_por=u.usuario)
    if not a.aportante:
        raise HTTPException(400, "Indica quién hace el aporte")
    db.add(a)
    await db.commit()
    return _aporte(a)


@router.put("/aportes/{aporte_id}")
async def editar_aporte(aporte_id: int, data: AporteIn, db: AsyncSession = Depends(get_db)):
    a = await db.get(Aporte, aporte_id)
    if not a:
        raise HTTPException(404, "Aporte no encontrado")
    if not data.aportante.strip():
        raise HTTPException(400, "Indica quién hace el aporte")
    a.aportante, a.monto, a.metodo, a.fecha, a.nota = data.aportante.strip(), data.monto, data.metodo, data.fecha or a.fecha, data.nota.strip()
    await db.commit()
    return _aporte(a)


@router.delete("/aportes/{aporte_id}", status_code=204)
async def quitar_aporte(aporte_id: int, db: AsyncSession = Depends(get_db)):
    a = await db.get(Aporte, aporte_id)
    if not a:
        raise HTTPException(404, "Aporte no encontrado")
    await db.delete(a)
    await db.commit()


# ---------------- caja diaria ----------------
# Un fiado es una venta a crédito a nombre de alguien: no cuenta en caja hasta que paga; al pagar entra como venta
# en la fecha y con el medio de pago con que pagó.

async def _con_soporte(db: AsyncSession) -> set[int]:
    return set((await db.execute(select(SoporteMovimiento.movimiento_id))).scalars())


def _mov(m: Movimiento, cobro: bool = False, con: set[int] | frozenset = frozenset()) -> dict:
    return {
        "id": m.id, "fecha": m.fecha.isoformat(), "tipo": m.tipo, "concepto": m.concepto, "persona": m.persona,
        "cantidad": m.cantidad, "valor_unitario": m.valor_unitario, "monto": m.monto, "metodo": m.metodo, "pagado": m.pagado,
        "fecha_pago": m.fecha_pago.isoformat() if m.fecha_pago else None,
        "cobro": cobro, "compra": False, "registrado_por": m.registrado_por, "soporte": m.id in con,
    }


def _pago_compra(c: dict, a: dict) -> dict:
    """Un abono a un proveedor, visto como gasto de la caja (se edita desde Compras, no desde la caja)."""
    return {
        "id": a["id"], "fecha": a["fecha"], "tipo": "gasto", "concepto": f"Abono a {c['proveedor']}", "persona": "",
        "cantidad": 1, "valor_unitario": 0, "monto": a["monto"], "metodo": a["metodo"], "pagado": False,
        "fecha_pago": None, "cobro": False, "compra": True, "registrado_por": a["registrado_por"], "soporte": a["soporte"],
    }


def _entra(m: Movimiento) -> tuple[date, str] | None:
    """(fecha, tipo) con que el movimiento cuenta en la caja; None si todavía no cuenta."""
    if m.tipo == "fiado":
        return (m.fecha_pago or m.fecha, "venta") if m.pagado else None
    return m.fecha, m.tipo


@router.get("/caja")
async def caja(db: AsyncSession = Depends(get_db)):
    todos = list((await db.execute(select(Movimiento).order_by(Movimiento.fecha, Movimiento.id))).scalars())
    con = await _con_soporte(db)
    movs = [m for m in todos if m.fondo == "menor"]
    de_fondos = [m for m in todos if m.fondo != "menor"]  # gastos de inscripciones y de puntos de venta
    por_dia: dict[date, list[dict]] = {}
    ventas_d: dict[date, int] = {}
    gastos_d: dict[date, int] = {}
    for m in movs:
        por_dia.setdefault(m.fecha, []).append(_mov(m, con=con))
        e = _entra(m)
        if e:
            (ventas_d if e[1] == "venta" else gastos_d)[e[0]] = (ventas_d if e[1] == "venta" else gastos_d).get(e[0], 0) + m.monto
        if m.tipo == "fiado" and m.pagado and m.fecha_pago and m.fecha_pago != m.fecha:
            por_dia.setdefault(m.fecha_pago, []).append(_mov(m, cobro=True, con=con))  # aparece también el día que se cobró
    provee = await compras(db)
    pagos = sorted((_pago_compra(c, a) for c in provee for a in c["abonos"]), key=lambda p: (p["fecha"], p["id"]))
    for pago in pagos:
        f = date.fromisoformat(pago["fecha"])
        por_dia.setdefault(f, []).append(pago)
        gastos_d[f] = gastos_d.get(f, 0) + pago["monto"]
    dias, acumulado = [], 0
    for f in sorted(set(por_dia) | set(ventas_d) | set(gastos_d)):
        v, g = ventas_d.get(f, 0), gastos_d.get(f, 0)
        acumulado += v - g
        dias.append({"fecha": f.isoformat(), "ventas": v, "gastos": g, "neto": v - g, "acumulado": acumulado, "movimientos": por_dia.get(f, [])})
    dias.reverse()  # el más reciente primero

    ventas = sum(ventas_d.values())
    gastos = sum(gastos_d.values())
    fiados = [m for m in movs if m.tipo == "fiado"]
    por_cobrar = sum(m.monto for m in fiados if not m.pagado)
    inscr = list((await db.execute(select(Abono))).scalars())
    puntos = list((await db.execute(select(AbonoPunto))).scalars())
    aportes = list((await db.execute(select(Aporte))).scalars())

    def por(metodo: str) -> dict:
        i = sum(a.monto for a in inscr if a.metodo == metodo)
        p = sum(a.monto for a in puntos if a.metodo == metodo)
        ap = sum(a.monto for a in aportes if a.metodo == metodo)
        v = sum(m.monto for m in movs if (e := _entra(m)) and e[1] == "venta" and m.metodo == metodo)
        g = sum(m.monto for m in movs if m.tipo == "gasto" and m.metodo == metodo) + sum(p["monto"] for p in pagos if p["metodo"] == metodo)
        # La caja menor es solo ventas menos gastos: inscripciones y puntos de venta se llevan aparte.
        return {"ingresos": v, "gastos": g, "disponible": v - g, "general": i + p + ap + v - g - sum(m.monto for m in de_fondos if m.metodo == metodo)}

    ing_i, ing_p, ing_a = sum(a.monto for a in inscr), sum(a.monto for a in puntos), sum(a.monto for a in aportes)
    return {
        "dias": dias,
        "ventas": ventas, "gastos": gastos,
        "deudas": [{k: c[k] for k in ("id", "proveedor", "fecha", "total", "abonado", "saldo")} for c in provee if c["saldo"] > 0],
        "fiados": [_mov(m, con=con) for m in sorted(fiados, key=lambda m: (m.pagado, m.fecha, m.id))],
        "resumen": {
            "inscripciones": ing_i, "puntos_venta": ing_p, "aportes": ing_a, "ventas": ventas, "gastos": gastos,
            "fiados_por_cobrar": por_cobrar,
            "debemos_proveedores": sum(c["saldo"] for c in provee),
            "disponible": ventas - gastos,  # caja menor
            "gastos_fondos": sum(m.monto for m in de_fondos),
            "total_general": ing_i + ing_p + ing_a + ventas - gastos - sum(m.monto for m in de_fondos),  # todo el dinero; solo informativo en pantalla
            "por_metodo": {m: por(m) for m in METODOS},
        },
    }


@router.get("/gastos")
async def gastos_de_fondo(fondo: Literal["inscripciones", "puntos", "premiacion"], db: AsyncSession = Depends(get_db)):
    """Gastos hechos con el dinero de las inscripciones o de los puntos de venta (se borran como los de la caja)."""
    filas = list((await db.execute(
        select(Movimiento).where(Movimiento.fondo == fondo).order_by(Movimiento.fecha.desc(), Movimiento.id.desc())
    )).scalars())
    con = await _con_soporte(db)
    return {
        "gastos": [_mov(m, con=con) for m in filas],
        "total": sum(m.monto for m in filas),
        "por_metodo": {x: sum(m.monto for m in filas if m.metodo == x) for x in METODOS},
    }


@router.post("/caja", status_code=201)
async def registrar(data: MovimientoIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(finanzas)):
    persona = data.persona.strip()
    if data.fondo != "menor" and data.tipo != "gasto":
        raise HTTPException(400, "En inscripciones y puntos de venta solo se registran gastos")
    if data.tipo == "fiado" and not persona:
        raise HTTPException(400, "Indica a nombre de quién queda el fiado")
    total = data.cantidad * data.valor_unitario if data.valor_unitario else data.monto
    if total <= 0:
        raise HTTPException(400, "Indica el valor")
    if total > 1_000_000_000:
        raise HTTPException(400, "El total es demasiado grande")
    m = Movimiento(fecha=data.fecha or date.today(), fondo=data.fondo, tipo=data.tipo, concepto=data.concepto.strip(), persona=persona if data.tipo == "fiado" else "",
                   cantidad=data.cantidad, valor_unitario=data.valor_unitario, monto=total, metodo=data.metodo, registrado_por=u.usuario)
    db.add(m)
    await db.commit()
    return _mov(m)


@router.put("/caja/{mov_id}/pagar")
async def pagar_fiado(mov_id: int, data: PagoFiadoIn, db: AsyncSession = Depends(get_db)):
    m = await db.get(Movimiento, mov_id)
    if not m or m.tipo != "fiado":
        raise HTTPException(404, "Fiado no encontrado")
    if m.pagado:
        raise HTTPException(409, "Este fiado ya está pagado")
    f = data.fecha or date.today()
    if f < m.fecha:
        raise HTTPException(400, "El pago no puede ser anterior a la fecha del fiado")
    m.pagado, m.fecha_pago, m.metodo = True, f, data.metodo
    await db.commit()
    return _mov(m)


@router.put("/caja/{mov_id}/deshacer-pago")
async def deshacer_pago(mov_id: int, db: AsyncSession = Depends(get_db)):
    m = await db.get(Movimiento, mov_id)
    if not m or m.tipo != "fiado":
        raise HTTPException(404, "Fiado no encontrado")
    m.pagado, m.fecha_pago = False, None
    await db.commit()
    return _mov(m)


@router.delete("/caja/{mov_id}", status_code=204)
async def quitar(mov_id: int, db: AsyncSession = Depends(get_db)):
    m = await db.get(Movimiento, mov_id)
    if not m:
        raise HTTPException(404, "Movimiento no encontrado")
    await db.execute(delete(SoporteMovimiento).where(SoporteMovimiento.movimiento_id == mov_id))
    await db.delete(m)
    await db.commit()


# Comprobantes de los gastos (foto o PDF, hasta 5 MB), como en los abonos a proveedores.
async def _gasto(db: AsyncSession, mov_id: int) -> Movimiento:
    m = await db.get(Movimiento, mov_id)
    if not m or m.tipo != "gasto":
        raise HTTPException(404, "Gasto no encontrado")
    return m


@router.put("/caja/{mov_id}/soporte", status_code=204)
async def subir_soporte(mov_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    await _gasto(db, mov_id)
    datos = bytearray()
    async for trozo in request.stream():
        datos += trozo
        if len(datos) > MAX_SOPORTE:
            raise HTTPException(413, "El archivo pesa más de 5 MB")
    tipo = _tipo_soporte(bytes(datos))
    if not tipo:
        raise HTTPException(415, "El soporte debe ser una foto (JPG, PNG, WEBP) o un PDF")
    s = await db.get(SoporteMovimiento, mov_id)
    if s:
        s.tipo, s.datos = tipo, bytes(datos)
    else:
        db.add(SoporteMovimiento(movimiento_id=mov_id, tipo=tipo, datos=bytes(datos)))
    await db.commit()


@router.get("/caja/{mov_id}/soporte")
async def ver_soporte(mov_id: int, db: AsyncSession = Depends(get_db)):
    s = await db.get(SoporteMovimiento, mov_id)
    if not s:
        raise HTTPException(404, "Este gasto no tiene soporte")
    return Response(s.datos, media_type=s.tipo, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})


@router.delete("/caja/{mov_id}/soporte", status_code=204)
async def quitar_soporte(mov_id: int, db: AsyncSession = Depends(get_db)):
    await db.execute(delete(SoporteMovimiento).where(SoporteMovimiento.movimiento_id == mov_id))
    await db.commit()

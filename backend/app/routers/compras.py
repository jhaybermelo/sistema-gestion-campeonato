"""Compras a proveedores (administrador y rol ventas): lo que se compra para vender, con sus productos, los abonos
que se le han hecho al proveedor y lo que todavía se le debe. En la caja solo cuentan los abonos, como gasto."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import finanzas
from app.models import AbonoCompra, Compra, CompraItem, SoporteCompra, Usuario
from app.schemas import AbonoIn, CompraIn

router = APIRouter(tags=["compras"], dependencies=[Depends(finanzas)])


def _pesos(n: int) -> str:
    return f"${n:,}".replace(",", ".")


MAX_SOPORTE = 5 * 1024 * 1024


def _tipo_soporte(datos: bytes) -> str | None:
    """El tipo se decide por el contenido, no por lo que diga el navegador."""
    if datos.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if datos.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if datos[:4] == b"RIFF" and datos[8:12] == b"WEBP":
        return "image/webp"
    if datos.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def _compra(c: Compra, items: list[CompraItem], abonos: list[AbonoCompra], con_soporte: set[int]) -> dict:
    total = sum(i.cantidad * i.precio for i in items)
    abonado = sum(a.monto for a in abonos)
    return {
        "id": c.id, "proveedor": c.proveedor, "fecha": c.fecha.isoformat(), "nota": c.nota, "registrado_por": c.registrado_por,
        "total": total, "abonado": abonado, "saldo": max(0, total - abonado),
        "estado": "pagada" if abonado >= total else "abono" if abonado else "pendiente",
        "items": [
            {"producto": i.producto, "cantidad": i.cantidad, "precio": i.precio, "subtotal": i.cantidad * i.precio}
            for i in sorted(items, key=lambda i: i.id)
        ],
        "abonos": [
            {"id": a.id, "monto": a.monto, "metodo": a.metodo, "fecha": a.fecha.isoformat(), "nota": a.nota, "registrado_por": a.registrado_por, "soporte": a.id in con_soporte}
            for a in sorted(abonos, key=lambda a: (a.fecha, a.id))
        ],
    }


async def compras(db: AsyncSession, compra_id: int | None = None) -> list[dict]:
    """Compras de la más reciente a la más antigua (también las usa la caja)."""
    q = select(Compra).order_by(Compra.fecha.desc(), Compra.id.desc())
    if compra_id:
        q = q.where(Compra.id == compra_id)
    items: dict[int, list[CompraItem]] = {}
    for i in (await db.execute(select(CompraItem))).scalars():
        items.setdefault(i.compra_id, []).append(i)
    abonos: dict[int, list[AbonoCompra]] = {}
    for a in (await db.execute(select(AbonoCompra))).scalars():
        abonos.setdefault(a.compra_id, []).append(a)
    con_soporte = set((await db.execute(select(SoporteCompra.abono_id))).scalars())
    return [_compra(c, items.get(c.id, []), abonos.get(c.id, []), con_soporte) for c in (await db.execute(q)).scalars()]


async def _una(db: AsyncSession, compra_id: int) -> dict:
    filas = await compras(db, compra_id)
    if not filas:
        raise HTTPException(404, "Compra no encontrada")
    return filas[0]


def _total(data: CompraIn) -> int:
    total = sum(i.cantidad * i.precio for i in data.items)
    if total > 1_000_000_000:
        raise HTTPException(400, "El total de la compra es demasiado grande")
    return total


def _items(compra_id: int, data: CompraIn) -> list[CompraItem]:
    return [CompraItem(compra_id=compra_id, producto=i.producto.strip(), cantidad=i.cantidad, precio=i.precio) for i in data.items]


@router.get("/compras")
async def listar(db: AsyncSession = Depends(get_db)):
    filas = await compras(db)
    return {
        "compras": filas,
        "total_compras": sum(f["total"] for f in filas),
        "total_abonado": sum(f["abonado"] for f in filas),
        "total_saldo": sum(f["saldo"] for f in filas),
    }


@router.post("/compras", status_code=201)
async def crear(data: CompraIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(finanzas)):
    _total(data)
    c = Compra(proveedor=data.proveedor.strip(), fecha=data.fecha or date.today(), nota=data.nota.strip(), registrado_por=u.usuario)
    db.add(c)
    await db.flush()
    db.add_all(_items(c.id, data))
    await db.commit()
    return await _una(db, c.id)


@router.put("/compras/{compra_id}")
async def editar(compra_id: int, data: CompraIn, db: AsyncSession = Depends(get_db)):
    actual = await _una(db, compra_id)
    total = _total(data)
    if total < actual["abonado"]:
        raise HTTPException(409, f"El total ({_pesos(total)}) no puede ser menor que lo ya abonado ({_pesos(actual['abonado'])})")
    c = await db.get(Compra, compra_id)
    c.proveedor, c.fecha, c.nota = data.proveedor.strip(), data.fecha or c.fecha, data.nota.strip()
    await db.execute(delete(CompraItem).where(CompraItem.compra_id == compra_id))
    db.add_all(_items(compra_id, data))
    await db.commit()
    return await _una(db, compra_id)


@router.delete("/compras/{compra_id}", status_code=204)
async def eliminar(compra_id: int, db: AsyncSession = Depends(get_db)):
    if (await _una(db, compra_id))["abonos"]:
        raise HTTPException(409, "La compra tiene abonos registrados. Elimina primero los abonos.")
    await db.execute(delete(CompraItem).where(CompraItem.compra_id == compra_id))
    await db.delete(await db.get(Compra, compra_id))
    await db.commit()


@router.post("/compras/{compra_id}/abonos", status_code=201)
async def abonar(compra_id: int, data: AbonoIn, db: AsyncSession = Depends(get_db), u: Usuario = Depends(finanzas)):
    fila = await _una(db, compra_id)
    if data.monto > fila["saldo"]:
        raise HTTPException(409, f"El abono ({_pesos(data.monto)}) supera lo que se debe ({_pesos(fila['saldo'])})")
    db.add(AbonoCompra(compra_id=compra_id, monto=data.monto, metodo=data.metodo, fecha=data.fecha or date.today(), nota=data.nota.strip(), registrado_por=u.usuario))
    await db.commit()
    return await _una(db, compra_id)


@router.put("/abonos-compra/{abono_id}")
async def editar_abono(abono_id: int, data: AbonoIn, db: AsyncSession = Depends(get_db)):
    a = await db.get(AbonoCompra, abono_id)
    if not a:
        raise HTTPException(404, "Abono no encontrado")
    maximo = (await _una(db, a.compra_id))["saldo"] + a.monto
    if data.monto > maximo:
        raise HTTPException(409, f"El abono ({_pesos(data.monto)}) supera lo que se puede abonar ({_pesos(maximo)})")
    a.monto, a.metodo, a.fecha, a.nota = data.monto, data.metodo, data.fecha or a.fecha, data.nota.strip()
    await db.commit()
    return await _una(db, a.compra_id)


@router.delete("/abonos-compra/{abono_id}")
async def quitar_abono(abono_id: int, db: AsyncSession = Depends(get_db)):
    a = await db.get(AbonoCompra, abono_id)
    if not a:
        raise HTTPException(404, "Abono no encontrado")
    compra_id = a.compra_id
    await db.execute(delete(SoporteCompra).where(SoporteCompra.abono_id == abono_id))
    await db.delete(a)
    await db.commit()
    return await _una(db, compra_id)


@router.put("/abonos-compra/{abono_id}/soporte", status_code=204)
async def subir_soporte(abono_id: int, request: Request, db: AsyncSession = Depends(get_db)):
    """El archivo va como cuerpo de la petición (foto JPG/PNG/WEBP o PDF, hasta 5 MB)."""
    if not await db.get(AbonoCompra, abono_id):
        raise HTTPException(404, "Abono no encontrado")
    datos = bytearray()
    async for trozo in request.stream():
        datos += trozo
        if len(datos) > MAX_SOPORTE:
            raise HTTPException(413, "El archivo pesa más de 5 MB")
    tipo = _tipo_soporte(bytes(datos))
    if not tipo:
        raise HTTPException(415, "El soporte debe ser una foto (JPG, PNG, WEBP) o un PDF")
    s = await db.get(SoporteCompra, abono_id)
    if s:
        s.tipo, s.datos = tipo, bytes(datos)
    else:
        db.add(SoporteCompra(abono_id=abono_id, tipo=tipo, datos=bytes(datos)))
    await db.commit()


@router.get("/abonos-compra/{abono_id}/soporte")
async def ver_soporte(abono_id: int, db: AsyncSession = Depends(get_db)):
    s = await db.get(SoporteCompra, abono_id)
    if not s:
        raise HTTPException(404, "Este abono no tiene soporte")
    return Response(s.datos, media_type=s.tipo, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})


@router.delete("/abonos-compra/{abono_id}/soporte", status_code=204)
async def quitar_soporte(abono_id: int, db: AsyncSession = Depends(get_db)):
    await db.execute(delete(SoporteCompra).where(SoporteCompra.abono_id == abono_id))
    await db.commit()

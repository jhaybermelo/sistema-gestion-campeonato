"""Soporte para registrar sin señal: el teléfono guarda las acciones del planillero con su hora real y las
envía en orden cuando vuelve la conexión.

- `X-Ocurrido-En` (milisegundos epoch): hora en que ocurrió la acción. El servidor la usa como "ahora" para
  el cronómetro, el descanso y el minuto de cada evento (nunca una hora futura ni de hace más de 12 h).
- `X-Accion-Id`: clave única de la acción. Si ya se aplicó, el reenvío responde `{"duplicada": true}`
  sin volver a ejecutarla."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app import reloj
from app.database import AsyncSessionLocal
from app.models import AccionAplicada

MAX_ANTIGUEDAD = timedelta(hours=12)


def _hora(valor: str | None) -> datetime | None:
    try:
        ms = int(valor or "")
    except ValueError:
        return None
    t = datetime.fromtimestamp(ms / 1000, tz=timezone.utc).replace(tzinfo=None)
    ahora = reloj.ahora()
    if t > ahora:
        return ahora
    if ahora - t > MAX_ANTIGUEDAD:
        return None
    return t


class SincronizacionMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        if request.method not in ("POST", "PUT", "PATCH", "DELETE") or not request.url.path.startswith("/api/partidos/"):
            return await call_next(request)
        clave = (request.headers.get("x-accion-id") or "")[:64]
        if clave:
            async with AsyncSessionLocal() as db:
                if await db.get(AccionAplicada, clave):
                    return JSONResponse({"duplicada": True})
        token = reloj.fijar_ahora(_hora(request.headers.get("x-ocurrido-en")))
        try:
            resp = await call_next(request)
        finally:
            reloj.restaurar_ahora(token)
        if clave and resp.status_code < 400:
            async with AsyncSessionLocal() as db:
                if not await db.get(AccionAplicada, clave):
                    db.add(AccionAplicada(clave=clave))
                    await db.execute(delete(AccionAplicada).where(
                        AccionAplicada.creado < reloj.ahora() - timedelta(days=3)))
                    await db.commit()
        return resp

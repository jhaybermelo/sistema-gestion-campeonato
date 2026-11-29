"""Registro sin señal: acciones reenviadas con su hora original (X-Ocurrido-En) y sin duplicarse (X-Accion-Id).
Ejecutar desde backend/ con una DB nueva y ADMIN_PASSWORD definido."""
import os
import sys
import time

sys.path.insert(0, os.getcwd())
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

CLAVE = os.environ["ADMIN_PASSWORD"]


def ok(cond, msg):
    print(("OK   " if cond else "FALLA"), msg)
    if not cond:
        sys.exit(1)


with TestClient(app) as c:
    H = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": "admin", "password": CLAVE}).json()["token"]}
    A_ = lambda m, p, h=None, **k: c.request(m, "/api" + p, headers={**H, **(h or {})}, **k)
    ms = lambda: int(time.time() * 1000)

    L = A_("POST", "/equipos", json={"nombre": "L"}).json()
    V = A_("POST", "/equipos", json={"nombre": "V"}).json()
    for e in (L, V):
        for i in (1, 2):
            A_("POST", f"/equipos/{e['id']}/jugadores", json={"numero": i, "nombre": f"{e['nombre']}{i}"})
    P = A_("POST", "/partidos", json={"local_id": L["id"], "visitante_id": V["id"], "fecha": "2026-12-01"}).json()
    pid = P["id"]

    d = A_("GET", f"/partidos/{pid}").json()
    ok(abs(d["servidor_ms"] - ms()) < 3000, "el detalle informa la hora del servidor (servidor_ms) para corregir el reloj del teléfono")
    ok(d["descanso_seg"] == 600, "el detalle informa la duración del descanso")

    # ---- el partido arrancó hace 10 minutos (sin señal) ----
    t0 = ms() - 10 * 60 * 1000
    r = A_("POST", f"/partidos/{pid}/iniciar", {"X-Ocurrido-En": str(t0), "X-Accion-Id": "a1"})
    ok(r.status_code == 200, "iniciar con hora original")
    ok(abs(r.json()["restante_seg"] - (r.json()["duracion_seg"] - 600)) < 3, f"el cronómetro cuenta desde la hora original (quedan {r.json()['restante_seg']:.0f}s, no la duración completa)")
    d = r.json()
    j1 = d["local"]["jugadores"][0]["id"]

    # ---- gol a los 3 minutos de juego: el minuto sale de la hora original ----
    r = A_("POST", f"/partidos/{pid}/eventos", {"X-Ocurrido-En": str(t0 + 180_000), "X-Accion-Id": "a2"},
           json={"tipo": "gol", "equipo_id": L["id"], "pj_id": j1})
    ok(r.status_code == 201, "evento con hora original")
    ev = r.json()["eventos"][-1]
    ok(abs(ev["segundo"] - 180) <= 1, f"el gol queda en el minuto 3:00 (segundo {ev['segundo']}), no en el minuto de la sincronización")

    # ---- pausa a los 5 min, y reanuda a los 7: el tiempo parado no cuenta ----
    A_("POST", f"/partidos/{pid}/pausar", {"X-Ocurrido-En": str(t0 + 300_000), "X-Accion-Id": "a3"})
    r = A_("POST", f"/partidos/{pid}/iniciar", {"X-Ocurrido-En": str(t0 + 420_000), "X-Accion-Id": "a4"})
    dur = r.json()["duracion_seg"]
    ok(abs(r.json()["restante_seg"] - (dur - 300 - 180)) < 3, f"el tiempo en pausa no se descuenta (quedan {r.json()['restante_seg']:.0f}s ≈ {dur - 480}s)")

    # ---- idempotencia: reenviar la misma acción no la duplica ----
    n = len(A_("GET", f"/partidos/{pid}").json()["eventos"])
    r = A_("POST", f"/partidos/{pid}/eventos", {"X-Ocurrido-En": str(t0 + 180_000), "X-Accion-Id": "a2"},
           json={"tipo": "gol", "equipo_id": L["id"], "pj_id": j1})
    ok(r.status_code == 200 and r.json().get("duplicada") is True, "reenviar la misma acción responde 'duplicada'")
    ok(len(A_("GET", f"/partidos/{pid}").json()["eventos"]) == n, "y no duplica el evento")
    ok(A_("GET", f"/partidos/{pid}").json()["goles_local"] == 1, "el marcador sigue 1-0")

    # ---- una acción rechazada no se marca como aplicada (se puede corregir y reenviar) ----
    r = A_("POST", f"/partidos/{pid}/eventos", {"X-Accion-Id": "a5"}, json={"tipo": "gol", "equipo_id": 9999, "pj_id": None})
    ok(r.status_code == 400, "una acción inválida se rechaza con error")
    r = A_("POST", f"/partidos/{pid}/eventos", {"X-Accion-Id": "a5"}, json={"tipo": "falta", "equipo_id": V["id"], "pj_id": None})
    ok(r.status_code == 201, "la misma clave sirve de nuevo si la anterior fue rechazada")

    # ---- horas absurdas: futuro se recorta a ahora; muy antiguas se ignoran ----
    r = A_("POST", f"/partidos/{pid}/pausar", {"X-Ocurrido-En": str(ms() + 3_600_000), "X-Accion-Id": "a6"})
    ok(r.status_code == 200 and not r.json()["corriendo"], "una hora futura no rompe nada (se toma la actual)")
    ok(r.json()["restante_seg"] >= 0, "el cronómetro no queda negativo")
    r = A_("POST", f"/partidos/{pid}/iniciar", {"X-Ocurrido-En": "basura", "X-Accion-Id": "a7"})
    ok(r.status_code == 200 and r.json()["corriendo"], "un encabezado de hora inválido se ignora")

    # ---- el reloj no se adelanta si la hora del teléfono va unos segundos atrás de la del servidor ----
    A_("POST", f"/partidos/{pid}/pausar")
    rest0 = A_("GET", f"/partidos/{pid}").json()["restante_seg"]
    r = A_("POST", f"/partidos/{pid}/iniciar")
    r = A_("POST", f"/partidos/{pid}/pausar", {"X-Ocurrido-En": str(ms() - 5000)})
    ok(r.json()["restante_seg"] <= rest0 + 0.01, "pausar con una hora anterior al arranque no devuelve tiempo")

    # ---- partido que terminó mientras no había señal: el descanso arranca al instante exacto ----
    Q = A_("POST", "/partidos", json={"local_id": L["id"], "visitante_id": V["id"], "fecha": "2026-12-02"}).json()
    q0 = ms() - 25 * 60 * 1000  # empezó hace 25 min y el 1.er tiempo dura 20
    A_("POST", f"/partidos/{Q['id']}/iniciar", {"X-Ocurrido-En": str(q0)})
    d = A_("GET", f"/partidos/{Q['id']}").json()
    ok(d["restante_seg"] == 0 and not d["corriendo"] and d["descanso"], "el 1.er tiempo terminó solo y arrancó el descanso")
    ok(abs(d["descanso"]["restante_seg"] - (d["descanso_seg"] - 300)) < 5, f"el descanso ya lleva ~5 min (quedan {d['descanso']['restante_seg']:.0f}s)")

print("\nSINCRONIZACIÓN OK")

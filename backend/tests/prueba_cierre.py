"""Cierre de la planilla configurable: al iniciar el partido n.º N del equipo (1, 2, 3… o nunca = 0).
Ejecutar desde backend/ con una DB nueva y ADMIN_PASSWORD definido."""
import os
import sys

sys.path.insert(0, os.getcwd())
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

CLAVE = os.environ["ADMIN_PASSWORD"]


def ok(cond, msg):
    print(("OK   " if cond else "FALLA"), msg)
    if not cond:
        sys.exit(1)


def entrar(c, u, p):
    return {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": u, "password": p}).json()["token"]}


with TestClient(app) as c:
    H = entrar(c, "admin", CLAVE)
    A_ = lambda m, p, **k: c.request(m, "/api" + p, headers=H, **k)

    cfg = A_("GET", "/config").json(); cfg.pop("fases")
    ok(cfg["cierre_planilla_partido"] == 1, "por defecto la planilla se cierra al iniciar el 1.er partido (como antes)")

    def poner(n):
        cfg["cierre_planilla_partido"] = n
        return A_("PUT", "/config", json=cfg)

    A = A_("POST", "/equipos", json={"nombre": "A", "usuario_delegado": {"usuario": "del.a", "nombre": "Delegado A", "password": "clave-del-a-1"}}).json()
    B = A_("POST", "/equipos", json={"nombre": "B"}).json()
    Cc = A_("POST", "/equipos", json={"nombre": "C"}).json()
    for e in (B, Cc):
        A_("POST", f"/equipos/{e['id']}/jugadores", json={"numero": 1, "nombre": f"{e['nombre']}1"})
    A_("POST", f"/equipos/{A['id']}/jugadores", json={"numero": 1, "nombre": "A1"})
    D = entrar(c, "del.a", "clave-del-a-1")
    nuevo = lambda n: c.post(f"/api/equipos/{A['id']}/jugadores", headers=D, json={"numero": n, "nombre": f"A{n}"})
    estado = lambda eq=A: c.get(f"/api/equipos/{eq['id']}", headers=H).json()

    m1 = A_("POST", "/partidos", json={"local_id": A["id"], "visitante_id": B["id"], "fecha": "2026-12-01"}).json()["id"]
    m2 = A_("POST", "/partidos", json={"local_id": A["id"], "visitante_id": Cc["id"], "fecha": "2026-12-02"}).json()["id"]

    ok(nuevo(2).status_code == 201, "antes de jugar, el delegado inscribe jugadores")
    ok(estado()["cierre_planilla_partido"] == 1, "el equipo informa en qué partido se cierra su planilla")

    # ---------- N = 1 ----------
    A_("POST", f"/partidos/{m1}/iniciar")
    r = nuevo(3)
    ok(r.status_code == 403 and "primer partido" in r.json()["detail"], f"con N=1, al iniciar el 1.º se cierra: {r.json()['detail']}")
    ok(estado()["planilla_cerrada"] is True, "el equipo figura como cerrado")
    flags = {x["nombre"]: x["planilla_cerrada"] for x in A_("GET", "/equipos").json()}
    ok(flags == {"A": True, "B": True, "C": False}, f"con N=1: A y B (ya iniciaron un partido) cerrados y C abierto ({flags})")

    # ---------- N = 2: la planilla se reabre hasta el segundo partido ----------
    ok(poner(2).status_code == 200, "el administrador cambia el cierre al 2.º partido")
    e = estado()
    ok(e["planilla_cerrada"] is False and e["cierre_planilla_partido"] == 2, "con N=2, tras iniciar solo el 1.º la planilla sigue ABIERTA")
    ok(nuevo(3).status_code == 201, "el delegado puede inscribir después del primer partido")
    d1 = A_("GET", f"/partidos/{m1}").json()
    ok("A3" not in [j["nombre"] for j in d1["local"]["jugadores"]], "el jugador nuevo NO entra en la planilla del partido que ya inició")
    d2 = A_("GET", f"/partidos/{m2}").json()
    ok("A3" in [j["nombre"] for j in d2["local"]["jugadores"]], "pero sí en la del segundo partido, que aún no inicia")
    flags = {x["nombre"]: x["planilla_cerrada"] for x in A_("GET", "/equipos").json()}
    ok(flags == {"A": False, "B": False, "C": False}, f"con N=2 todos siguen abiertos: ninguno ha iniciado 2 partidos ({flags})")

    A_("POST", f"/partidos/{m1}/pausar"); A_("POST", f"/partidos/{m1}/finalizar")
    A_("POST", f"/partidos/{m2}/iniciar")
    r = nuevo(4)
    ok(r.status_code == 403 and "segundo partido" in r.json()["detail"], f"al iniciar el 2.º partido se cierra: {r.json()['detail']}")
    ok(estado()["puede_editar_plantel"] is True, "el administrador sigue pudiendo corregirla")

    # ---------- N = 3 y N = 0 ----------
    poner(3)
    ok(estado()["planilla_cerrada"] is False and nuevo(4).status_code == 201, "con N=3 sigue abierta tras dos partidos")
    poner(0)
    ok(estado()["planilla_cerrada"] is False and nuevo(5).status_code == 201, "con 0 la planilla nunca se cierra sola")
    ok(all(not x["planilla_cerrada"] for x in A_("GET", "/equipos").json()), "con 0 ningún equipo figura cerrado")

    # ---------- validaciones ----------
    ok(poner(-1).status_code == 422 and poner(11).status_code == 422, "valores fuera de rango (menos de 0 o más de 10) se rechazan")
    poner(1)
    ok(estado()["planilla_cerrada"] is True, "al volver a 1, los equipos con partidos iniciados quedan cerrados")
    ok(c.put("/api/config", headers=D, json=cfg).status_code == 403, "un delegado no puede cambiar esta configuración")
    print("\nTODO OK")

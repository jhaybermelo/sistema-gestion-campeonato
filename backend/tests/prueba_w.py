"""Partido ganado por W (el rival no se presenta).
Ejecutar desde backend/ con una DB nueva y ADMIN_PASSWORD definido."""
import os
import sys

sys.path.insert(0, os.getcwd())
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def ok(cond, msg):
    print(("OK   " if cond else "FALLA"), msg)
    if not cond:
        sys.exit(1)


with TestClient(app) as c:
    tok = c.post("/api/auth/login", json={"usuario": "admin", "password": os.environ["ADMIN_PASSWORD"]}).json()["token"]

    def A(m, u, **k):
        return c.request(m, "/api" + u, headers={"Authorization": "Bearer " + tok}, **k)

    cfg = A("GET", "/config").json()
    ok(cfg["goles_w"] == 3, "por defecto la W es 3-0")
    cat = A("POST", "/categorias", json={"nombre": "Libre"}).json()["id"]
    eqs = []
    for n in ("Uno", "Dos"):
        e = A("POST", "/equipos", json={"nombre": n, "categoria_id": cat}).json()["id"]
        A("POST", f"/equipos/{e}/jugadores", json={"nombre": "Jugador " + n})
        eqs.append(e)
    pid = A("POST", "/partidos", json={"local_id": eqs[0], "visitante_id": eqs[1], "fecha": "2026-12-12"}).json()["id"]

    r = A("PUT", f"/partidos/{pid}/w", json={"equipo_id": eqs[1]})
    d = r.json()
    ok(r.status_code == 200 and d["estado"] == "finalizado" and (d["goles_local"], d["goles_visitante"]) == (0, 3), "gana el visitante por W 0-3 y queda finalizado")
    lista = A("GET", "/partidos").json()[0]
    ok(lista["w_ganador_id"] == eqs[1] and lista["goles_visitante"] == 3, "la lista lo marca como W")
    t = {f["equipo_id"]: f for f in A("GET", "/tabla").json()}
    ok(t[eqs[1]]["pts"] == cfg["pts_ganado"] and t[eqs[1]]["gf"] == 3 and t[eqs[0]]["pts"] == cfg["pts_perdido"] and t[eqs[0]]["dg"] == -3, "la tabla suma puntos y goles")
    est = A("GET", "/estadisticas").json()
    ok(not est["goleadores"] and not est["valla"], "no cuenta en goleadores ni en valla")
    ok(not A("GET", f"/equipos/{eqs[0]}").json()["planilla_cerrada"], "no cierra la planilla")
    ok(A("POST", f"/partidos/{pid}/reabrir").status_code == 400, "no se reabre: hay que quitar la W")
    cfg["goles_w"] = 5
    A("PUT", "/config", json=cfg)
    ok(A("GET", f"/partidos/{pid}").json()["goles_visitante"] == 3, "cambiar Ajustes no altera las W ya declaradas")

    r = A("DELETE", f"/partidos/{pid}/w")
    ok(r.status_code == 200 and r.json()["estado"] == "programado" and r.json()["goles_visitante"] == 0, "quitar la W lo deja programado")
    ok(all(f["pj"] == 0 for f in A("GET", "/tabla").json()), "y la tabla vuelve a cero")
    ok(A("DELETE", f"/partidos/{pid}/w").status_code == 400, "no se puede quitar una W que no existe")

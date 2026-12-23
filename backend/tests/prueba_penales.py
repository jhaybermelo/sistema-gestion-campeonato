"""Penales en la eliminación directa: se registran en un empate finalizado y definen quién pasa en los cruces.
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

    cat = A("POST", "/categorias", json={"nombre": "Libre", "num_grupos": 2}).json()["id"]
    eqs = []
    for i, n in enumerate(("Uno", "Dos", "Tres", "Cuatro")):
        e = A("POST", "/equipos", json={"nombre": n, "categoria_id": cat, "grupo": "AABB"[i]}).json()["id"]
        A("POST", f"/equipos/{e}/jugadores", json={"nombre": "Jugador " + n, "numero": 1})
        eqs.append(e)

    def jugar(local, visitante, fase, goles_local, goles_visitante):
        pid = A("POST", "/partidos", json={"local_id": local, "visitante_id": visitante, "fecha": "2026-12-20", "fase": fase}).json()["id"]
        d = A("GET", f"/partidos/{pid}").json()
        A("POST", f"/partidos/{pid}/iniciar")
        for lado, n in (("local", goles_local), ("visitante", goles_visitante)):
            for _ in range(n):
                j = d[lado]["jugadores"][0]
                A("POST", f"/partidos/{pid}/eventos", json={"tipo": "gol", "equipo_id": d[lado]["id"], "pj_id": j["id"]})
        return pid

    for loc, vis in ((eqs[0], eqs[1]), (eqs[2], eqs[3])):  # fase de grupos: Uno y Tres ganan su grupo
        g = jugar(loc, vis, "grupos", 1, 0)
        A("POST", f"/partidos/{g}/finalizar")
    pid = jugar(eqs[0], eqs[3], "semifinal", 1, 1)  # 1º del grupo A vs 2º del grupo B
    r = A("PUT", f"/partidos/{pid}/penales", json={"local": 4, "visitante": 3})
    ok(r.status_code == 400, "no se registran penales antes de finalizar el partido")
    ok(A("POST", f"/partidos/{pid}/finalizar").status_code == 200, "partido finalizado 1-1")
    ok(A("PUT", f"/partidos/{pid}/penales", json={"local": 3, "visitante": 3}).status_code == 400, "los penales no pueden quedar empatados")
    ok(A("PUT", f"/partidos/{pid}/penales", json={"local": 3}).status_code == 400, "se exigen los penales de los dos equipos")
    r = A("PUT", f"/partidos/{pid}/penales", json={"local": 3, "visitante": 5})
    d = r.json()
    ok(r.status_code == 200 and (d["penales_local"], d["penales_visitante"]) == (3, 5), "se guardan los penales 3-5")
    ok(next(x for x in A("GET", "/partidos").json() if x["id"] == pid)["penales_visitante"] == 5, "la lista de partidos trae los penales")
    cr = A("GET", "/cruces").json()[0]
    sf = next(r for r in cr["rondas"] if r["fase"] == "semifinal")
    cruce = next(x for x in sf["cruces"] if x["partido"])
    gano = [l["equipo"] for l in (cruce["local"], cruce["visitante"]) if l["gano"]]
    ok(gano == ["Cuatro"] and not cruce["empate"], "en cruces pasa el que ganó los penales")
    ok({cruce["local"]["penales"], cruce["visitante"]["penales"]} == {3, 5}, "los cruces muestran los penales")
    r = A("PUT", f"/partidos/{pid}/penales", json={"local": None, "visitante": None})
    ok(r.status_code == 200 and r.json()["penales_local"] is None, "se pueden quitar los penales")
    A("PUT", f"/partidos/{pid}/penales", json={"local": 5, "visitante": 4})
    A("POST", f"/partidos/{pid}/reabrir")
    ok(A("GET", f"/partidos/{pid}").json()["penales_local"] is None, "al reabrir el partido se borran los penales")

    # un partido con ganador no admite penales y la fase de grupos tampoco
    p2 = jugar(eqs[2], eqs[1], "semifinal", 2, 0)
    A("POST", f"/partidos/{p2}/finalizar")
    ok(A("PUT", f"/partidos/{p2}/penales", json={"local": 4, "visitante": 3}).status_code == 400, "sin empate no hay penales")
    p3 = jugar(eqs[1], eqs[0], "grupos", 1, 1)
    A("POST", f"/partidos/{p3}/finalizar")
    ok(A("PUT", f"/partidos/{p3}/penales", json={"local": 4, "visitante": 3}).status_code == 400, "en fase de grupos no hay penales")
print("OK")

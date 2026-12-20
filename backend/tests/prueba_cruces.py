"""Cruces de eliminación directa en tiempo real.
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
        r = c.request(m, "/api" + u, headers={"Authorization": "Bearer " + tok}, **k)
        assert r.status_code < 400, f"{m} {u} {r.status_code} {r.text}"
        return r

    def categoria(nombre, grupos):
        cid = A("POST", "/categorias", json={"nombre": nombre, "num_grupos": len(grupos)}).json()["id"]
        eq = {}
        for g in grupos:
            for n in (1, 2):
                e = A("POST", "/equipos", json={"nombre": f"{nombre} {g}{n}", "categoria_id": cid, "grupo": g}).json()["id"]
                A("POST", f"/equipos/{e}/jugadores", json={"nombre": f"J{g}{n}", "numero": n})
                eq[f"{g}{n}"] = e
        return cid, eq

    def partido(a, b, fase="grupos"):
        return A("POST", "/partidos", json={"local_id": a, "visitante_id": b, "fecha": "2026-12-12", "fase": fase}).json()["id"]

    def gol(pid, equipo):
        d = A("GET", f"/partidos/{pid}").json()
        lado = d["local"] if d["local"]["id"] == equipo else d["visitante"]
        A("POST", f"/partidos/{pid}/eventos", json={"tipo": "gol", "equipo_id": equipo, "pj_id": lado["jugadores"][0]["id"]})

    def jugar(a, b, ganador, fase="grupos", terminar=True):
        pid = partido(a, b, fase)
        A("POST", f"/partidos/{pid}/iniciar")
        gol(pid, ganador)
        if terminar:
            A("POST", f"/partidos/{pid}/finalizar")
        return pid

    def cruces(cid, publico=False):
        r = c.get("/api/publico/cruces") if publico else A("GET", "/cruces")
        return next(x for x in r.json() if x["categoria_id"] == cid)

    def pareja(cruce):
        return cruce["local"]["equipo_id"], cruce["visitante"]["equipo_id"]

    # ---------- dos grupos: semifinales 1A-2B y 1B-2A ----------
    cid, e = categoria("Libre", "AB")
    d = cruces(cid)
    semi = d["rondas"][0]["cruces"]
    ok([r["fase"] for r in d["rondas"]] == ["semifinal", "final"], "con 2 grupos: semifinales y final")
    ok(pareja(semi[0]) == (None, None) and semi[0]["local"]["origen"] == "1º del grupo A" and semi[0]["visitante"]["origen"] == "2º del grupo B",
       "sin partidos se ven los puestos, no equipos")

    pid = jugar(e["A1"], e["A2"], e["A2"], terminar=False)  # en vivo: A2 gana 1-0
    d = cruces(cid)
    s1 = d["rondas"][0]["cruces"][0]["local"]
    ok(s1["equipo_id"] == e["A2"] and not s1["confirmado"] and s1["jugando"], "en vivo: el que va ganando ya aparece 1º, provisional y jugando")
    ok(d["en_vivo"][0]["goles_visitante"] == 1, "se informa el marcador en vivo")
    ok(all(f["pj"] == 0 for f in A("GET", "/tabla").json()), "la tabla oficial no cuenta el partido en juego")
    gol(pid, e["A1"])
    gol(pid, e["A1"])
    ok(cruces(cid)["rondas"][0]["cruces"][0]["local"]["equipo_id"] == e["A1"], "si el marcador se voltea, cambia el cruce")
    A("POST", f"/partidos/{pid}/finalizar")
    jugar(e["B1"], e["B2"], e["B1"])
    semi = cruces(cid)["rondas"][0]["cruces"]
    ok(pareja(semi[0]) == (e["A1"], e["B2"]) and pareja(semi[1]) == (e["B1"], e["A2"]) and semi[0]["local"]["confirmado"],
       "terminados los grupos: cruces confirmados 1A-2B y 1B-2A")

    jugar(e["A1"], e["B2"], e["B2"], fase="semifinal")
    d = cruces(cid)
    ok(d["rondas"][0]["cruces"][0]["visitante"]["gano"] and d["rondas"][1]["cruces"][0]["local"]["equipo_id"] == e["B2"], "el ganador de la semifinal pasa a la final")
    jugar(e["B1"], e["A2"], e["B1"], fase="semifinal")
    f = jugar(e["B2"], e["B1"], e["B1"], fase="final", terminar=False)
    d = cruces(cid)
    ok(d["rondas"][1]["cruces"][0]["partido"]["estado"] == "en_juego" and d["campeon"] is None, "la final en vivo no declara campeón")
    A("POST", f"/partidos/{f}/finalizar")
    ok(cruces(cid)["campeon"] == "Libre B1", "al terminar la final sale el campeón")

    # ---------- cuatro grupos: cuartos 1A-2D, 1B-2C, 1C-2B, 1D-2A ----------
    cid4, q = categoria("Segunda", "ABCD")
    for g in "ABCD":
        jugar(q[f"{g}1"], q[f"{g}2"], q[f"{g}1"])
    d = cruces(cid4)
    ok([r["fase"] for r in d["rondas"]] == ["cuartos", "semifinal", "final"], "con 4 grupos: cuartos, semifinales y final")
    ok([pareja(x) for x in d["rondas"][0]["cruces"]] == [(q["A1"], q["D2"]), (q["B1"], q["C2"]), (q["C1"], q["B2"]), (q["D1"], q["A2"])],
       "llaves según el reglamento 3.2")
    ok(d["rondas"][1]["cruces"][0]["local"]["origen"] == "Ganador llave 1" and d["rondas"][1]["cruces"][1]["visitante"]["origen"] == "Ganador llave 4",
       "semifinal 1: llaves 1 y 2; semifinal 2: llaves 3 y 4")

    pub = c.get("/api/publico/cruces")
    ok(pub.status_code == 200 and "documento" not in pub.text and c.get("/api/cruces").status_code == 401, "consulta pública de solo lectura; la interna pide sesión")
    print("TODO OK")

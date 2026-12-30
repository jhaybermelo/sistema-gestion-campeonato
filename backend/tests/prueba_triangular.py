"""Triangular (categoría de un solo grupo, p. ej. Sub 8/10/12 y Novatos): la final la juegan los dos que más puntos suman.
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
    H = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": "admin", "password": os.environ["ADMIN_PASSWORD"]}).json()["token"]}
    A = lambda m, p, **k: c.request(m, "/api" + p, headers=H, **k)
    cat = A("POST", "/categorias", json={"nombre": "Sub 8"}).json()["id"]
    eq = {}
    for n in "XYZ":
        eq[n] = A("POST", "/equipos", json={"nombre": n, "categoria_id": cat}).json()["id"]
        for i in (1, 2):
            A("POST", f"/equipos/{eq[n]}/jugadores", json={"numero": i, "nombre": f"{n}{i}"})

    def jugar(a, b, fase, ga, gb, fecha="2026-12-01"):
        m = A("POST", "/partidos", json={"local_id": eq[a], "visitante_id": eq[b], "fecha": fecha, "fase": fase}).json()["id"]
        A("POST", f"/partidos/{m}/iniciar")
        d = A("GET", f"/partidos/{m}").json()
        for lado, n, cant in (("local", a, ga), ("visitante", b, gb)):
            for _ in range(cant):
                A("POST", f"/partidos/{m}/eventos", json={"tipo": "gol", "equipo_id": eq[n], "pj_id": d[lado]["jugadores"][0]["id"]})
        A("POST", f"/partidos/{m}/pausar"); A("POST", f"/partidos/{m}/finalizar")
        return m

    def cruces():
        return next(x for x in A("GET", "/cruces").json() if x["categoria_id"] == cat)

    r0 = cruces()
    ok([r["fase"] for r in r0["rondas"]] == ["final"] and len(r0["rondas"][0]["cruces"]) == 1, "el triangular solo tiene final")
    f = r0["rondas"][0]["cruces"][0]
    ok(f["local"]["origen"] == "1º de la tabla" and f["visitante"]["origen"] == "2º de la tabla" and not f["local"]["equipo"], "antes de jugar: 1º de la tabla vs 2º de la tabla")

    jugar("X", "Y", "grupos", 2, 0)
    jugar("X", "Z", "grupos", 1, 0)
    f = cruces()["rondas"][0]["cruces"][0]
    ok(not f["local"]["confirmado"], "con el triangular a medias la final es provisional")
    jugar("Y", "Z", "grupos", 3, 1)
    f = cruces()["rondas"][0]["cruces"][0]
    ok((f["local"]["equipo"], f["visitante"]["equipo"]) == ("X", "Y") and f["local"]["confirmado"] and f["visitante"]["confirmado"],
       "terminado el triangular, la final es X (6 pts) vs Y (3 pts), confirmada")

    # reservar el horario de la final y programarla
    r = A("PUT", "/cruces/reserva", json={"categoria_id": cat, "fase": "final", "indice": 0, "fecha": "2026-12-30", "hora": "17:00"})
    ok(r.status_code == 200, "se puede reservar el horario de la final")
    ok(A("PUT", "/cruces/reserva", json={"categoria_id": cat, "fase": "semifinal", "indice": 0, "fecha": "2026-12-30"}).status_code == 400, "un triangular no tiene semifinal")
    m = jugar("X", "Y", "final", 1, 1, "2026-12-30")
    r1 = cruces()
    ok(r1["rondas"][0]["cruces"][0]["partido"]["id"] == m and r1["rondas"][0]["cruces"][0]["empate"], "la final creada queda unida al cruce (empatada: falta definir)")
    A("PUT", f"/partidos/{m}/penales", json={"local": 2, "visitante": 4})
    r2 = cruces()
    ok(r2["campeon"] == "Y", "con penales, el campeón es Y")
print("OK")

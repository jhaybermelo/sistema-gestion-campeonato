"""Valla menos vencida: participan los equipos que llegaron a semifinal/final, contando TODOS sus partidos.
Detalle de goles de un goleador. Ejecutar desde backend/ con una DB nueva y ADMIN_PASSWORD definido."""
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
    cat = A("POST", "/categorias", json={"nombre": "Libre"}).json()["id"]
    eq = {}
    for n in "ABCD":
        eq[n] = A("POST", "/equipos", json={"nombre": n, "categoria_id": cat}).json()["id"]
        for i in (1, 2):
            A("POST", f"/equipos/{eq[n]}/jugadores", json={"numero": i, "nombre": f"{n}{i}"})

    def jugar(a, b, fase, goles, fecha, final=True):
        m = A("POST", "/partidos", json={"local_id": eq[a], "visitante_id": eq[b], "fecha": fecha, "fase": fase}).json()["id"]
        if not final and not goles:
            return m
        A("POST", f"/partidos/{m}/iniciar")
        d = A("GET", f"/partidos/{m}").json()
        for n, num, cant in goles:
            lado = d["local"] if n == a else d["visitante"]
            pj = next(j["id"] for j in lado["jugadores"] if j["numero"] == num)
            for _ in range(cant):
                A("POST", f"/partidos/{m}/eventos", json={"tipo": "gol", "equipo_id": eq[n], "pj_id": pj})
        A("POST", f"/partidos/{m}/pausar")
        if final:
            A("POST", f"/partidos/{m}/finalizar")
        return m

    # Fase de grupos (todos contra B y D): C y D no llegan a semifinal.
    jugar("A", "C", "grupos", [("A", 1, 3)], "2026-12-01")          # A 3-0 C
    jugar("B", "D", "grupos", [("D", 1, 1)], "2026-12-02")          # B 0-1 D (B recibe 1)
    jugar("A", "D", "grupos", [("A", 2, 1), ("D", 1, 2)], "2026-12-03")  # A 1-2 D (A recibe 2)
    # Semifinal: A vs B (A gana 2-0)
    jugar("A", "B", "semifinal", [("A", 1, 2)], "2026-12-10")
    v = A("GET", f"/estadisticas?categoria_id={cat}").json()["valla"]
    por = {x["equipo"]: x for x in v}
    ok(set(por) == {"A", "B"}, "solo aparecen los equipos de semifinal (C y D no)")
    ok(por["A"]["pj"] == 3 and por["A"]["gc"] == 2, "A cuenta todos sus partidos: 3 jugados y 2 goles en contra")
    ok(por["B"]["pj"] == 2 and por["B"]["gc"] == 3, "B cuenta grupos y semifinal: 2 jugados, 3 en contra (1 + 2)")
    ok([x["equipo"] for x in v] == ["A", "B"], "A (0,67) queda antes que B (1,5)")
    # Un equipo con la semifinal solo programada ya entra con sus partidos anteriores
    jugar("C", "D", "semifinal", [], "2026-12-11", final=False)
    por = {x["equipo"]: x for x in A("GET", f"/estadisticas?categoria_id={cat}").json()["valla"]}
    ok(set(por) == {"A", "B", "C", "D"} and por["C"]["pj"] == 1 and por["C"]["gc"] == 3, "con la semifinal programada C y D entran con lo que llevan jugado")
    # Público
    ok({x["equipo"] for x in c.get("/api/publico/estadisticas", params={"categoria_id": cat}).json()["valla"]} == {"A", "B", "C", "D"}, "la consulta pública da lo mismo")

    # ---------- detalle de goles ----------
    g = A("GET", f"/estadisticas?categoria_id={cat}").json()["goleadores"]
    a1 = next(x for x in g if x["nombre"] == "A1")
    r = A("GET", f"/estadisticas/goleador/{a1['jugador_id']}")
    d = r.json()
    ok(r.status_code == 200 and d["total"] == a1["goles"] == 5 and len(d["goles"]) == 5, "el detalle de A1 tiene los mismos 5 goles del ranking")
    ok([x["fecha"] for x in d["goles"]] == ["2026-12-01"] * 3 + ["2026-12-10"] * 2, "los goles salen en orden de fecha")
    ok(d["goles"][0]["rival"] == "C" and d["goles"][0]["fase_nombre"] and d["goles"][0]["marcador"] == "3 - 0", "cada gol trae rival, fase y marcador final")
    ok(d["goles"][4]["rival"] == "B" and d["goles"][4]["marcador"] == "2 - 0", "el de semifinal es contra B")
    ok(all("documento" not in x for x in d) and c.get(f"/api/publico/estadisticas/goleador/{a1['jugador_id']}").json()["total"] == 5, "también se consulta sin usuario")
    ok(A("GET", "/estadisticas/goleador/99999").status_code == 404, "jugador inexistente: 404")

    # ---------- detalle de la valla ----------
    ids = {n: eq[n] for n in "AB"}
    r = A("GET", f"/estadisticas/valla/{ids['A']}")
    d = r.json()
    por = {x["equipo"]: x for x in A("GET", f"/estadisticas?categoria_id={cat}").json()["valla"]}
    ok(r.status_code == 200 and d["pj"] == por["A"]["pj"] and d["gc"] == por["A"]["gc"] and d["promedio"] == por["A"]["promedio"], "el detalle de la valla de A coincide con el ranking")
    ok([(x["rival"], x["a_favor"], x["en_contra"]) for x in d["partidos"]] == [("C", 3, 0), ("D", 1, 2), ("B", 2, 0)], "A: partidos en orden, con goles a favor y en contra")
    ok(c.get(f"/api/publico/estadisticas/valla/{ids['B']}").json()["gc"] == 3, "también se consulta sin usuario")
    ok(A("GET", "/estadisticas/valla/99999").status_code == 404, "equipo inexistente: 404")
print("OK")

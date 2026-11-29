"""Goleador (criterio del Mundial): 1.º más goles; 2.º menos partidos de su equipo; si siguen iguales, comparten posición.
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


with TestClient(app) as c:
    H = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": "admin", "password": CLAVE}).json()["token"]}
    A_ = lambda m, p, **k: c.request(m, "/api" + p, headers=H, **k)
    cat = A_("POST", "/categorias", json={"nombre": "Libre"}).json()
    eq = {}
    for n in "ABCD":
        eq[n] = A_("POST", "/equipos", json={"nombre": n, "categoria_id": cat["id"]}).json()
        for i in (1, 2, 3):
            A_("POST", f"/equipos/{eq[n]['id']}/jugadores", json={"numero": i, "nombre": f"{n}{i}"})

    def jugar(a, b, goles):
        """goles: lista de (equipo, número de camiseta, cantidad)"""
        m = A_("POST", "/partidos", json={"local_id": eq[a]["id"], "visitante_id": eq[b]["id"], "fecha": "2026-12-01"}).json()
        A_("POST", f"/partidos/{m['id']}/iniciar")
        d = A_("GET", f"/partidos/{m['id']}").json()
        for n, num, cant in goles:
            lado = d["local"] if n == a else d["visitante"]
            pj = next(j["id"] for j in lado["jugadores"] if j["numero"] == num)
            for _ in range(cant):
                A_("POST", f"/partidos/{m['id']}/eventos", json={"tipo": "gol", "equipo_id": eq[n]["id"], "pj_id": pj})
        A_("POST", f"/partidos/{m['id']}/pausar"); A_("POST", f"/partidos/{m['id']}/finalizar")

    # Equipo A llega lejos: 3 partidos. Equipo B cae pronto: 1 partido.
    jugar("A", "C", [("A", 1, 4)])          # A1 (R) 4 goles
    jugar("A", "C", [("A", 2, 2)])          # A2 (P) suma
    jugar("A", "C", [("A", 2, 1)])          # A2 (P) 3 goles en total, equipo con 3 partidos
    jugar("B", "D", [("B", 1, 3), ("B", 2, 3), ("B", 3, 2)])   # B1 y B2: 3 goles; B3: 2 goles (equipo con 1 partido)

    g = A_("GET", f"/estadisticas?categoria_id={cat['id']}").json()["goleadores"]
    nombres = [x["nombre"] for x in g]
    ok(nombres[0] == "A1" and g[0]["goles"] == 4 and g[0]["pj"] == 3, "1.º: A1 con 4 goles aunque su promedio (1,33) sea menor que el de B3 (2,0): manda el total de goles")
    ok(nombres.index("B3") == 4, "B3 (2 goles, promedio 2,0) queda DESPUÉS de los de 3 goles: ya no gana por promedio")
    b1, b2, a2 = (next(x for x in g if x["nombre"] == n) for n in ("B1", "B2", "A2"))
    ok(b1["goles"] == b2["goles"] == a2["goles"] == 3, "B1, B2 y A2 tienen 3 goles")
    ok(b1["pj"] == 1 and a2["pj"] == 3 and nombres.index("B1") < nombres.index("A2") and nombres.index("B2") < nombres.index("A2"),
       "con los mismos goles queda mejor quien jugó MENOS partidos con su equipo (B1, B2 antes que A2)")
    ok(b1["posicion"] == b2["posicion"] == 2 and b1["empatado"] and b2["empatado"], "B1 y B2 empatan en goles y partidos: comparten la posición 2")
    ok(a2["posicion"] == 4 and not a2["empatado"], "A2 queda en la posición 4 (la 3 se salta por el empate)")
    ok(g[0]["posicion"] == 1 and not g[0]["empatado"], "el primero es único")

print("\nGOLEADOR OK")

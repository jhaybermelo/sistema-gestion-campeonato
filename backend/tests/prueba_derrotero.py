"""Derrotero (fixture) de la fase de grupos. Ejecutar desde backend/ con DB nueva y ADMIN_PASSWORD."""
import os
import sys
from itertools import combinations

sys.path.insert(0, os.getcwd())
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.routers.derrotero import todos_contra_todos  # noqa: E402

CLAVE = os.environ["ADMIN_PASSWORD"]


def ok(cond, msg):
    print(("OK   " if cond else "FALLA"), msg)
    if not cond:
        sys.exit(1)


# ---------- el algoritmo: todos contra todos ----------
for n in range(2, 11):
    fechas = todos_contra_todos(list(range(1, n + 1)))
    cruces = [frozenset(c) for f, _ in fechas for c in f]
    ok(len(cruces) == n * (n - 1) // 2 and set(cruces) == {frozenset(c) for c in combinations(range(1, n + 1), 2)},
       f"{n} equipos: {len(fechas)} fechas, cada pareja juega exactamente una vez")
    for f, descansa in fechas:
        en_fecha = [e for c in f for e in c] + ([descansa] if descansa else [])
        if sorted(en_fecha) != list(range(1, n + 1)):
            ok(False, f"{n} equipos: en cada fecha cada equipo juega una sola vez o descansa")
    locales = [sum(1 for f, _ in fechas for c in f if c[0] == e) for e in range(1, n + 1)]
    ok(max(locales) - min(locales) <= 2, f"{n} equipos: local y visitante repartidos (locales por equipo: {locales})")

with TestClient(app) as c:
    H = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": "admin", "password": CLAVE}).json()["token"]}
    A_ = lambda m, p, **k: c.request(m, "/api" + p, headers=H, **k)

    cat = A_("POST", "/categorias", json={"nombre": "Derrotero", "num_grupos": 2}).json()
    eq = {}
    for nombre, g in [("A1", "A"), ("A2", "A"), ("A3", "A"), ("A4", "A"), ("B1", "B"), ("B2", "B"), ("B3", "B")]:
        eq[nombre] = A_("POST", "/equipos", json={"nombre": nombre, "categoria_id": cat["id"], "grupo": g}).json()

    d = A_("GET", f"/derrotero/{cat['id']}").json()
    ga, gb = d["grupos"]
    ok(ga["grupo"] == "A" and len(ga["fechas"]) == 3 and ga["total"] == 6 and ga["programados"] == 0, "Grupo A (4 equipos): 3 fechas, 6 partidos, ninguno programado")
    ok(gb["grupo"] == "B" and len(gb["fechas"]) == 3 and all(f["descansa"] for f in gb["fechas"]), "Grupo B (3 equipos): 3 fechas y en cada una descansa uno")

    # Un cruce ya programado a mano aparece en el derrotero
    r = A_("POST", "/partidos", json={"local_id": eq["A2"]["id"], "visitante_id": eq["A1"]["id"], "fecha": "2026-12-05", "fase": "grupos"})
    ok(r.status_code == 201, "partido A2 vs A1 creado a mano")
    ga = A_("GET", f"/derrotero/{cat['id']}").json()["grupos"][0]
    cruce = next(x for f in ga["fechas"] for x in f["cruces"] if {x["local_id"], x["visitante_id"]} == {eq["A1"]["id"], eq["A2"]["id"]})
    ok(cruce["partido"] and cruce["partido"]["fecha"] == "2026-12-05" and ga["programados"] == 1, "el derrotero lo muestra como programado (aunque se creó invertido)")

    # Programar una fecha completa
    f2 = ga["fechas"][1]
    pend = [x for x in f2["cruces"] if not x["partido"]]
    r = A_("POST", "/derrotero/programar", json={"partidos": [
        {"local_id": x["local_id"], "visitante_id": x["visitante_id"], "fecha": "2026-12-12", "hora": "15:00", "jornada": "Fecha 2"} for x in pend]})
    ok(r.status_code == 201 and r.json()["creados"] == len(pend), f"programados {len(pend)} partidos de la Fecha 2 el 12/12")
    ga = A_("GET", f"/derrotero/{cat['id']}").json()["grupos"][0]
    ok(all(x["partido"] and x["partido"]["jornada"] for x in ga["fechas"][1]["cruces"]), "la Fecha 2 queda programada con su jornada")

    # No se repite un cruce, y si uno falla no se crea ninguno
    antes = len(A_("GET", "/partidos").json())
    nuevo = next(x for f in ga["fechas"] for x in f["cruces"] if not x["partido"])
    r = A_("POST", "/derrotero/programar", json={"partidos": [
        {"local_id": nuevo["local_id"], "visitante_id": nuevo["visitante_id"], "fecha": "2026-12-19"},
        {"local_id": eq["A1"]["id"], "visitante_id": eq["A2"]["id"], "fecha": "2026-12-19"}]})
    ok(r.status_code == 400 and "ya tienen su partido" in r.json()["detail"], f"un cruce repetido se rechaza: {r.json()['detail']}")
    ok(len(A_("GET", "/partidos").json()) == antes, "y no se crea ninguno de los demás (todo o nada)")
    r = A_("POST", "/derrotero/programar", json={"partidos": [{"local_id": eq["A1"]["id"], "visitante_id": eq["B1"]["id"], "fecha": "2026-12-19"}]})
    ok(r.status_code == 400 and "mismo grupo" in r.json()["detail"], "equipos de grupos distintos no se programan en la fase de grupos")
    r = A_("POST", "/derrotero/programar", json={"partidos": [{"local_id": eq["A3"]["id"], "visitante_id": eq["B1"]["id"], "fecha": "2026-12-19", "fase": "cuartos"}]})
    ok(r.status_code == 400 and "fase de grupos" in r.json()["detail"], "el derrotero solo programa la fase de grupos")

    # Un partido de cruces (cuartos) no cuenta como jugado en el derrotero
    A_("POST", "/partidos", json={"local_id": eq["B1"]["id"], "visitante_id": eq["B2"]["id"], "fecha": "2026-12-20", "fase": "cuartos"})
    gb = A_("GET", f"/derrotero/{cat['id']}").json()["grupos"][1]
    ok(gb["programados"] == 0, "un partido de cuartos no cuenta para el derrotero de grupos")

    # Solo el administrador programa
    A_("POST", "/usuarios", json={"usuario": "plan", "nombre": "Plan", "password": "Clave-1234", "rol": "planillero"})
    HP = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": "plan", "password": "Clave-1234"}).json()["token"]}
    ok(c.get(f"/api/derrotero/{cat['id']}", headers=HP).status_code == 200, "el planillero puede ver el derrotero")
    ok(c.post("/api/derrotero/programar", headers=HP, json={"partidos": [{"local_id": nuevo["local_id"], "visitante_id": nuevo["visitante_id"], "fecha": "2026-12-19"}]}).status_code == 403,
       "pero no puede programar")

print("\nTodo OK")

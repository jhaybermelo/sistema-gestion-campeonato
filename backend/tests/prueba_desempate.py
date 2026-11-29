"""Criterios de desempate de la tabla (reglamento 3.4): 2 equipos vs 3 o más, y sorteo registrado por el administrador.
Ejecutar desde backend/ con una DB nueva y ADMIN_PASSWORD definido."""
import os
import sys

sys.path.insert(0, os.getcwd())
from fastapi.testclient import TestClient  # noqa: E402

from app.desempate import ordenar_grupo  # noqa: E402
from app.main import app  # noqa: E402

CLAVE = os.environ["ADMIN_PASSWORD"]


def ok(cond, msg):
    print(("OK   " if cond else "FALLA"), msg)
    if not cond:
        sys.exit(1)


def fila(i, nombre, pts, pj=3, gf=0, gc=0, pg=0, sorteo=None):
    return dict(equipo_id=i, equipo=nombre, pts=pts, pj=pj, gf=gf, gc=gc, dg=gf - gc, pg=pg, sorteo=sorteo)


def orden(filas, res=None):
    return [f["equipo"] for f in ordenar_grupo(filas, res or {}, 3, 1, 0)]


# ================= A. empate entre DOS equipos (unitario) =================
X, Y = fila(1, "X", 6, gf=3, gc=3, pg=2), fila(2, "Y", 6, gf=9, gc=1, pg=2)
r = ordenar_grupo([Y, X], {(1, 2): [(1, 0)]}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["X", "Y"] and r[1]["desempate"] == "Enfrentamiento directo", "2 equipos: gana el enfrentamiento directo aunque el otro tenga mejor diferencia de goles")
r = ordenar_grupo([fila(2, "Y", 6, gf=9, gc=1, pg=2), fila(1, "X", 6, gf=3, gc=3, pg=2)], {(1, 2): [(1, 1)]}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["Y", "X"] and r[1]["desempate"] == "Diferencia de goles", "2 equipos: si el directo fue empate, sigue la diferencia de goles")
r = ordenar_grupo([fila(1, "X", 6, gf=4, gc=2, pg=2), fila(2, "Y", 6, gf=6, gc=4, pg=2)], {}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["Y", "X"] and r[1]["desempate"] == "Goles a favor", "2 equipos: igual diferencia (+2), más goles a favor")
r = ordenar_grupo([fila(1, "X", 6, gf=4, gc=2, pg=2), fila(2, "Y", 6, gf=5, gc=3, pg=2)], {}, 3, 1, 0)
ok(r[0]["equipo"] == "Y" and r[1]["desempate"] == "Goles a favor", "(con la misma diferencia, el que más anota)")
r = ordenar_grupo([fila(1, "X", 4, gf=5, gc=3, pg=1), fila(2, "Y", 4, gf=5, gc=3, pg=2)], {}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["Y", "X"] and r[1]["desempate"] == "Partidos ganados", "2 equipos: iguales en goles, más partidos ganados")
r = ordenar_grupo([fila(1, "X", 4, gf=5, gc=3, pg=1), fila(2, "Y", 4, gf=5, gc=3, pg=1)], {}, 3, 1, 0)
ok(all(f["empate_sin_resolver"] for f in r), "2 equipos totalmente iguales: queda 'empate sin resolver' (falta el sorteo)")
r = ordenar_grupo([fila(1, "X", 4, gf=5, gc=3, pg=1, sorteo=2), fila(2, "Y", 4, gf=5, gc=3, pg=1, sorteo=1)], {}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["Y", "X"] and r[1]["desempate"] == "Sorteo (moneda)" and not any(f["empate_sin_resolver"] for f in r), "con el sorteo registrado se resuelve (moneda)")
r = ordenar_grupo([fila(1, "X", 6, gf=3, gc=3, pg=2), fila(2, "Y", 6, gf=9, gc=1, pg=2)], {(1, 2): [(1, 0)], (2, 1): [(2, 0)]}, 3, 1, 0)
ok(r[0]["equipo"] in ("X", "Y") and r[1]["desempate"] == "Diferencia de goles" and r[0]["equipo"] == "Y", "directo con ida y vuelta 1-0 / 0-2: empatan los puntos directos → diferencia de goles")

# ================= B. empate entre TRES o más: NO hay enfrentamiento directo =================
A_, B_, C_ = fila(1, "A", 3, pg=1, gf=1, gc=1), fila(2, "B", 3, pg=1, gf=3, gc=1), fila(3, "C", 3, pg=1, gf=1, gc=3)
r = ordenar_grupo([A_, B_, C_], {(1, 3): [(1, 0)]}, 3, 1, 0)  # A le ganó a C, pero no cuenta el directo
ok([f["equipo"] for f in r] == ["B", "A", "C"], "3 equipos: se ordena por diferencia de goles (el directo no se usa)")
ok(r[1]["desempate"] == "Diferencia de goles" and r[2]["desempate"] == "Diferencia de goles", "y se indica el criterio")
r = ordenar_grupo([fila(1, "A", 3, gf=2, gc=1, pg=1), fila(2, "B", 3, gf=2, gc=1, pg=1), fila(3, "C", 3, gf=2, gc=1, pg=1)], {}, 3, 1, 0)
ok(all(f["empate_sin_resolver"] for f in r), "3 equipos idénticos: sin resolver (sorteo por balotas)")
r = ordenar_grupo([fila(1, "A", 3, gf=2, gc=1, pg=1, sorteo=3), fila(2, "B", 3, gf=2, gc=1, pg=1, sorteo=1), fila(3, "C", 3, gf=2, gc=1, pg=1, sorteo=2)], {}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["B", "C", "A"] and r[1]["desempate"] == "Sorteo (balotas)", "con el sorteo registrado se ordenan por balotas")

# ================= C. inicio del campeonato: nada jugado, nada que desempatar =================
r = ordenar_grupo([fila(2, "B", 0, pj=0), fila(1, "A", 0, pj=0)], {}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["A", "B"] and not any(f["empate_sin_resolver"] for f in r), "sin partidos jugados no se marcan empates (orden alfabético)")
r = ordenar_grupo([fila(1, "A", 9), fila(2, "B", 6), fila(3, "C", 6, gf=1), fila(4, "D", 0)], {}, 3, 1, 0)
ok([f["equipo"] for f in r] == ["A", "C", "B", "D"], "los puntos siempre mandan antes que el desempate")

# ================= D. integración: tabla real, sorteo, permisos =================
with TestClient(app) as c:
    H = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": "admin", "password": CLAVE}).json()["token"]}
    A_ = lambda m, p, h=None, **k: c.request(m, "/api" + p, headers=h or H, **k)
    cat = A_("POST", "/categorias", json={"nombre": "Libre"}).json()
    eq = {}
    for n in "ABCDE":
        eq[n] = A_("POST", "/equipos", json={"nombre": n, "categoria_id": cat["id"]}).json()
        A_("POST", f"/equipos/{eq[n]['id']}/jugadores", json={"numero": 1, "nombre": n + "1"})

    def jugar(a, b, ga, gb):
        m = A_("POST", "/partidos", json={"local_id": eq[a]["id"], "visitante_id": eq[b]["id"], "fecha": "2026-12-01"}).json()
        A_("POST", f"/partidos/{m['id']}/iniciar")
        d = A_("GET", f"/partidos/{m['id']}").json()
        for _ in range(ga):
            A_("POST", f"/partidos/{m['id']}/eventos", json={"tipo": "gol", "equipo_id": eq[a]["id"], "pj_id": d["local"]["jugadores"][0]["id"]})
        for _ in range(gb):
            A_("POST", f"/partidos/{m['id']}/eventos", json={"tipo": "gol", "equipo_id": eq[b]["id"], "pj_id": d["visitante"]["jugadores"][0]["id"]})
        A_("POST", f"/partidos/{m['id']}/pausar"); A_("POST", f"/partidos/{m['id']}/finalizar")

    jugar("A", "B", 1, 0); jugar("B", "C", 3, 0); jugar("C", "A", 1, 0)   # ciclo: A, B y C con 3 puntos
    jugar("D", "E", 0, 0)                                                  # D y E: 1 punto y todo igual
    t = A_("GET", "/tabla").json()
    ok([f["equipo"] for f in t[:3]] == ["B", "A", "C"], f"tabla real: empate a 3 resuelto por diferencia de goles → {[f['equipo'] for f in t]}")
    ok(t[1]["desempate"] == "Diferencia de goles", "la tabla informa el criterio usado")
    de = [f for f in t if f["equipo"] in "DE"]
    ok(all(f["empate_sin_resolver"] for f in de), "D y E empatan en todo: la tabla lo marca sin resolver")

    r = A_("PUT", "/tabla/sorteo", json={"equipo_ids": [eq["E"]["id"], eq["D"]["id"]]})
    ok(r.status_code == 200, "el administrador registra el resultado del sorteo (E primero, luego D)")
    t = A_("GET", "/tabla").json()
    ok([f["equipo"] for f in t if f["equipo"] in "DE"] == ["E", "D"] and not any(f["empate_sin_resolver"] for f in t), "la tabla queda E sobre D y sin empates pendientes")
    ok([f["equipo"] for f in t if f["equipo"] in "DE"][1:] == ["D"] and [f for f in t if f["equipo"] == "D"][0]["desempate"] == "Sorteo (moneda)", "indica 'Sorteo (moneda)' (empate entre dos)")

    # validaciones y permisos
    cat2 = A_("POST", "/categorias", json={"nombre": "Máster"}).json()
    otro = A_("POST", "/equipos", json={"nombre": "Z", "categoria_id": cat2["id"]}).json()
    ok(A_("PUT", "/tabla/sorteo", json={"equipo_ids": [eq["D"]["id"], otro["id"]]}).status_code == 400, "no se puede sortear entre categorías distintas")
    ok(A_("PUT", "/tabla/sorteo", json={"equipo_ids": [eq["D"]["id"], eq["D"]["id"]]}).status_code == 400, "no se puede repetir un equipo")
    ok(A_("PUT", "/tabla/sorteo", json={"equipo_ids": [eq["D"]["id"], 9999]}).status_code == 404, "equipo inexistente: 404")
    A_("POST", "/usuarios", json={"usuario": "mesa", "nombre": "Mesa", "rol": "planillero", "password": "clave-mesa-1"})
    HM = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": "mesa", "password": "clave-mesa-1"}).json()["token"]}
    ok(A_("PUT", "/tabla/sorteo", HM, json={"equipo_ids": [eq["D"]["id"], eq["E"]["id"]]}).status_code == 403, "el planillero no puede registrar el sorteo (403)")
    ok(A_("DELETE", "/tabla/sorteo", HM).status_code == 403, "ni borrarlo (403)")
    ok(A_("DELETE", f"/tabla/sorteo?categoria_id={cat['id']}").status_code == 200, "el administrador puede borrar los sorteos de la categoría")
    t = A_("GET", "/tabla").json()
    ok(all(f["empate_sin_resolver"] for f in t if f["equipo"] in "DE"), "al borrarlo, el empate vuelve a quedar sin resolver")
    ok(all("sorteo" in f for f in t), "(la fila trae el campo sorteo)")

print("\nDESEMPATE OK")

"""Si un jugador recibe amarilla y azul (o doble amarilla) en el mismo partido, solo se cobra la azul.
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
    A = lambda m, p, **k: c.request(m, "/api" + p, headers={"Authorization": "Bearer " + tok}, **k)
    cfg = A("GET", "/config").json(); cfg.pop("fases")
    cfg["valor_amarilla"], cfg["valor_azul"] = 5000, 10000
    A("PUT", "/config", json=cfg)
    cat = A("POST", "/categorias", json={"nombre": "Libre"}).json()["id"]
    L = A("POST", "/equipos", json={"nombre": "L", "categoria_id": cat}).json()["id"]
    V = A("POST", "/equipos", json={"nombre": "V", "categoria_id": cat}).json()["id"]
    for e in (L, V):
        for i in range(1, 6):
            A("POST", f"/equipos/{e}/jugadores", json={"numero": i, "nombre": f"J{e}-{i}"})
    pid = A("POST", "/partidos", json={"local_id": L, "visitante_id": V, "fecha": "2026-12-30"}).json()["id"]
    A("POST", f"/partidos/{pid}/iniciar")
    jug = A("GET", f"/partidos/{pid}").json()["local"]["jugadores"]
    j1, j2, j3 = jug[0]["id"], jug[1]["id"], jug[2]["id"]

    def ev(tipo, pj):
        return A("POST", f"/partidos/{pid}/eventos", json={"tipo": tipo, "equipo_id": L, "pj_id": pj})

    def cobro(nombre):
        return sorted((t["tipo"], t["valor"], t["pagada"]) for t in A("GET", "/tarjetas").json() if t["nombre"] == nombre)

    # 1) amarilla + azul directa
    ev("amarilla", j1)
    ok(cobro(f"J{L}-1") == [("amarilla", 5000, False)], "una amarilla sola se cobra")
    ev("azul", j1)
    ok(cobro(f"J{L}-1") == [("amarilla", 0, True), ("azul", 10000, False)], "amarilla + azul: solo se cobra la azul")
    # 2) doble amarilla: las dos amarillas sin cobro, solo la azul automática
    ev("amarilla", j2)
    ev("amarilla", j2)
    ok(cobro(f"J{L}-2") == [("amarilla", 0, True), ("amarilla", 0, True), ("azul", 10000, False)], "doble amarilla: solo se cobra la azul")
    pend = sum(t["valor"] for t in A("GET", "/tarjetas", params={"estado": "pendientes"}).json())
    ok(pend == 20000, "lo pendiente es solo las dos azules (20.000)")
    # 3) al quitar la azul directa vuelve a cobrarse la amarilla
    d = A("GET", f"/partidos/{pid}").json()
    azul = next(e for e in d["eventos"] if e["tipo"] == "azul" and e["pj_id"] == j1)
    ok(A("DELETE", f"/partidos/{pid}/eventos/{azul['id']}").status_code == 200, "se elimina la azul")
    ok(cobro(f"J{L}-1") == [("amarilla", 5000, False)], "sin la azul, la amarilla vuelve a cobrarse")
    # 4) amarilla ya pagada no se modifica
    ev("amarilla", j3)
    a3 = next(t for t in A("GET", "/tarjetas").json() if t["nombre"] == f"J{L}-3")
    A("POST", "/tarjetas/marcar", json={"ids": [a3["id"]], "pagada": True})
    ev("azul", j3)
    ok(cobro(f"J{L}-3") == [("amarilla", 5000, True), ("azul", 10000, False)], "una amarilla ya pagada se respeta")
print("OK")

"""Grupos por categoría: tabla por grupo, goleador general. Ejecutar desde backend/ con DB nueva y ADMIN_PASSWORD."""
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

    # ---------- categoría con grupos ----------
    r = A_("POST", "/categorias", json={"nombre": "Libre", "num_grupos": 3})
    cat = r.json()
    ok(r.status_code == 201 and cat["num_grupos"] == 3 and cat["grupos"] == ["A", "B", "C"], "categoría Libre creada con 3 grupos (A, B, C)")
    ok(A_("POST", "/categorias", json={"nombre": "Sin"}).json()["num_grupos"] == 1, "por defecto una categoría tiene 1 grupo (sin grupos)")
    ok(A_("POST", "/categorias", json={"nombre": "X", "num_grupos": 0}).status_code == 422 and A_("POST", "/categorias", json={"nombre": "Y", "num_grupos": 17}).status_code == 422,
       "el número de grupos va de 1 a 16")

    # ---------- equipos en grupos ----------
    def equipo(nombre, grupo, categoria=cat):
        r = A_("POST", "/equipos", json={"nombre": nombre, "categoria_id": categoria["id"], "grupo": grupo})
        if r.status_code != 201:
            ok(False, f"crear {nombre}: {r.text}")
        e = r.json()
        for n in (1, 2, 3):
            A_("POST", f"/equipos/{e['id']}/jugadores", json={"numero": n, "nombre": f"{nombre}-{n}"})
        return e

    r = A_("POST", "/equipos", json={"nombre": "Sin grupo", "categoria_id": cat["id"]})
    ok(r.status_code == 400 and "elige el grupo" in r.json()["detail"], f"en una categoría con grupos el grupo es obligatorio: {r.json()['detail'][:60]}…")
    r = A_("POST", "/equipos", json={"nombre": "Grupo malo", "categoria_id": cat["id"], "grupo": "D"})
    ok(r.status_code == 400 and "no existe" in r.json()["detail"], "un grupo que no existe (D) se rechaza")
    ok(A_("POST", "/equipos", json={"nombre": "minuscula", "categoria_id": cat["id"], "grupo": "a"}).status_code == 422, "el grupo se escribe en mayúscula (A, B, C)")
    ok("Sin grupo" not in [e["nombre"] for e in A_("GET", "/equipos").json()], "ninguno de los rechazados quedó creado")

    A1, A2, A3 = equipo("A1", "A"), equipo("A2", "A"), equipo("A3", "A")
    B1, B2 = equipo("B1", "B"), equipo("B2", "B")
    C1, C2 = equipo("C1", "C"), equipo("C2", "C")
    ok(A1["grupo"] == "A" and A1["num_grupos"] == 3, "el equipo informa su grupo")
    ok(A_("GET", "/categorias").json()[0]["num_equipos"] == 7, "la categoría cuenta sus 7 equipos")

    # ---------- partidos: la fase de grupos es dentro del grupo ----------
    def crear(l, v, fase="grupos"):
        return A_("POST", "/partidos", json={"local_id": l["id"], "visitante_id": v["id"], "fecha": "2026-12-01", "fase": fase})

    r = crear(A1, B1)
    ok(r.status_code == 400 and "mismo grupo" in r.json()["detail"], f"en fase de grupos A1 no juega contra B1: {r.json()['detail'][:70]}…")
    ok(crear(A1, B1, "octavos").status_code == 201, "pero en octavos los cruces entre grupos sí se permiten")
    ok(crear(A1, A2).status_code == 201, "dentro del mismo grupo sí")
    m_oct = A_("GET", "/partidos").json()[0]
    ok(A_("GET", "/partidos").json()[0]["grupo"] is None, "el partido de octavos no pertenece a ningún grupo")
    A_("DELETE", f"/partidos/{A_('GET', '/partidos').json()[1]['id']}")  # deja solo el de octavos (se juega luego)
    ok(any(p["grupo"] == "A" for p in A_("GET", "/partidos").json()) is False, "(se limpió el partido de grupo para armar el torneo)")

    def jugar(l, v, gl, gv, fase="grupos"):
        pid = crear(l, v, fase).json()["id"]
        A_("POST", f"/partidos/{pid}/iniciar")
        d = A_("GET", f"/partidos/{pid}").json()
        for _ in range(gl):
            A_("POST", f"/partidos/{pid}/eventos", json={"tipo": "gol", "equipo_id": l["id"], "pj_id": d["local"]["jugadores"][0]["id"]})
        for _ in range(gv):
            A_("POST", f"/partidos/{pid}/eventos", json={"tipo": "gol", "equipo_id": v["id"], "pj_id": d["visitante"]["jugadores"][0]["id"]})
        A_("POST", f"/partidos/{pid}/pausar"); A_("POST", f"/partidos/{pid}/finalizar")
        return pid

    # Grupo A: A1 2-0 A2 | A1 1-1 A3 | A2 3-0 A3   -> A1 4 pts, A2 3 pts, A3 1 pt
    # Grupo B: B1 1-0 B2                           -> B1 3 pts, B2 0
    # Grupo C: sin partidos
    # Cruce de octavos A1 5-0 B1 (NO suma en las tablas de grupo)
    jugar(A1, A2, 2, 0); jugar(A1, A3, 1, 1); jugar(A2, A3, 3, 0); jugar(B1, B2, 1, 0)
    pid_oct = jugar(A1, B1, 5, 0, "octavos")
    ok(A_("GET", f"/partidos/{pid_oct}").json()["grupo"] is None, "el partido de octavos no muestra grupo")

    # ---------- TABLA POR GRUPO ----------
    t = A_("GET", f"/tabla?categoria_id={cat['id']}").json()
    ok(len(t) == 7 and all(f["categoria"] == "Libre" for f in t), "la tabla de la categoría trae sus 7 equipos")
    por_grupo = {}
    for f in t:
        por_grupo.setdefault(f["grupo"], []).append(f)
    ok(sorted(por_grupo) == ["A", "B", "C"], "las filas vienen identificadas por grupo (A, B, C)")
    a = por_grupo["A"]
    ok([(f["equipo"], f["pts"], f["pj"]) for f in a] == [("A1", 4, 2), ("A2", 3, 2), ("A3", 1, 2)], f"Grupo A: A1 4 pts, A2 3, A3 1 -> {[(f['equipo'], f['pts']) for f in a]}")
    ok([(f["equipo"], f["pts"]) for f in por_grupo["B"]] == [("B1", 3), ("B2", 0)], "Grupo B: B1 3 pts, B2 0")
    ok(all(f["pj"] == 0 for f in por_grupo["C"]), "Grupo C: nadie ha jugado")
    ok(next(f for f in a if f["equipo"] == "A1")["gf"] == 3, "el 5-0 de octavos NO suma goles ni puntos a la tabla de grupo (A1 solo tiene 3 goles de grupos)")
    ok([f["equipo"] for f in A_("GET", f"/tabla?categoria_id={cat['id']}&grupo=B").json()] == ["B1", "B2"], "se puede pedir la tabla de un solo grupo")
    orden = [(f["grupo"], f["equipo"]) for f in t]
    ok(orden == sorted(orden, key=lambda x: (x[0], [f["equipo"] for f in por_grupo[x[0]]].index(x[1]))), "las filas salen ordenadas por grupo y, dentro de cada grupo, por posición")

    # ---------- GOLEADOR GENERAL de la categoría ----------
    g = A_("GET", f"/estadisticas?categoria_id={cat['id']}").json()["goleadores"]
    nombres = {x["nombre"]: x for x in g}
    ok("A1-1" in nombres and "B1-1" in nombres, "el ranking de goleadores mezcla todos los grupos: es general de la categoría")
    ok(nombres["A1-1"]["goles"] == 8 and nombres["A1-1"]["pj"] == 3 and nombres["A1-1"]["promedio"] == 2.67, "A1-1: 8 goles (2+1+5 de octavos) en 3 partidos = 2.67")
    ok(nombres["B1-1"]["goles"] == 1 and nombres["B1-1"]["pj"] == 2 and nombres["B1-1"]["promedio"] == 0.5, "B1-1 (otro grupo): 1 gol en 2 partidos = 0.50")
    ok(g[0]["nombre"] == "A1-1", "ordenado por promedio entre todos los grupos")

    # ---------- cambiar de grupo / de número de grupos ----------
    r = A_("PUT", f"/equipos/{A3['id']}", json={"nombre": "A3", "categoria_id": cat["id"], "grupo": "B"})
    ok(r.status_code == 409 and "cambiar de grupo" in r.json()["detail"], "un equipo con partidos de grupos no puede cambiar de grupo")
    ok(A_("PUT", f"/equipos/{C2['id']}", json={"nombre": "C2", "categoria_id": cat["id"], "grupo": "B"}).status_code == 200, "uno sin partidos sí puede moverse de grupo (C2 -> B)")
    A_("PUT", f"/equipos/{C2['id']}", json={"nombre": "C2", "categoria_id": cat["id"], "grupo": "C"})
    r = A_("PUT", f"/categorias/{cat['id']}", json={"nombre": "Libre", "num_grupos": 2})
    ok(r.status_code == 409 and "C1" in r.json()["detail"], f"no se puede reducir a 2 grupos si hay equipos en el C: {r.json()['detail'][:70]}…")
    ok(A_("PUT", f"/categorias/{cat['id']}", json={"nombre": "Libre", "num_grupos": 4}).json()["grupos"] == ["A", "B", "C", "D"], "sí se puede aumentar a 4 grupos")
    ok(A_("PUT", f"/categorias/{cat['id']}", json={"nombre": "Libre", "num_grupos": 3}).status_code == 200, "y volver a 3 mientras el D esté vacío")

    # ---------- sin grupos: el comportamiento de siempre ----------
    sg = A_("GET", "/categorias").json()
    sin = next(x for x in sg if x["nombre"] == "Sin")
    e1 = equipo("S1", "X", sin)   # el grupo se ignora en una categoría con un solo grupo
    e2 = equipo("S2", None, sin)
    ok(e1["grupo"] is None, "en una categoría de 1 grupo el equipo no tiene grupo")
    jugar(e1, e2, 2, 1)
    ts = A_("GET", f"/tabla?categoria_id={sin['id']}").json()
    ok([(f["equipo"], f["pts"], f["grupo"]) for f in ts] == [("S1", 3, None), ("S2", 0, None)], "una categoría sin grupos tiene una sola tabla")
    ok(c.get("/api/tabla", headers=H).status_code == 200 and len(c.get("/api/tabla", headers=H).json()) == 9, "sin filtro, la tabla trae las dos categorías (identificadas)")
    # al pasar a 1 grupo los equipos quedan sin grupo
    ok(A_("PUT", f"/categorias/{cat['id']}", json={"nombre": "Libre", "num_grupos": 1}).status_code == 200, "una categoría con grupos puede volver a 1 grupo")
    ok(all(f["grupo"] is None for f in A_("GET", f"/tabla?categoria_id={cat['id']}").json()), "y entonces sus equipos dejan de tener grupo (una sola tabla)")
    print("\nTODO OK")

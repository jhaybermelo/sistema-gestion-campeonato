"""Cobro de tarjetas amarillas/azules: valor parametrizable, pago por el administrador y bloqueo del jugador
en el siguiente partido hasta que se pague. Ejecutar desde backend/ con una DB nueva y ADMIN_PASSWORD definido."""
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


def entrar(c, u, p):
    return {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": u, "password": p}).json()["token"]}


with TestClient(app) as c:
    H = entrar(c, "admin", CLAVE)
    A_ = lambda m, p, h=None, **k: c.request(m, "/api" + p, headers=h or H, **k)

    # ---------- valores parametrizables ----------
    cfg = A_("GET", "/config").json(); cfg.pop("fases")
    ok(cfg["valor_amarilla"] == 0 and cfg["valor_azul"] == 0 and cfg["valor_roja"] == 0, "por defecto las tarjetas no tienen costo (0)")
    cfg["valor_amarilla"], cfg["valor_azul"], cfg["valor_roja"] = 5000, 10000, 20000
    ok(A_("PUT", "/config", json=cfg).status_code == 200, "el admin define el valor de la amarilla (5.000), de la azul (10.000) y de la roja (20.000)")
    cfg["valor_azul"] = -1
    ok(A_("PUT", "/config", json=cfg).status_code == 422, "no se aceptan valores negativos")
    cfg["valor_azul"] = 10000

    cat = A_("POST", "/categorias", json={"nombre": "Libre"}).json()
    cat2 = A_("POST", "/categorias", json={"nombre": "Máster"}).json()
    L = A_("POST", "/equipos", json={"nombre": "L", "categoria_id": cat["id"]}).json()
    V = A_("POST", "/equipos", json={"nombre": "V", "categoria_id": cat["id"]}).json()
    M = A_("POST", "/equipos", json={"nombre": "M", "categoria_id": cat2["id"]}).json()
    for e in (L, V, M):
        for i in range(1, 7):
            A_("POST", f"/equipos/{e['id']}/jugadores", json={"numero": i, "nombre": f"{e['nombre']}{i}"})

    def partido(a, b, fecha):
        return A_("POST", "/partidos", json={"local_id": a["id"], "visitante_id": b["id"], "fecha": fecha}).json()

    P1 = partido(L, V, "2026-12-01")
    A_("POST", f"/partidos/{P1['id']}/iniciar")
    d = A_("GET", f"/partidos/{P1['id']}").json()
    l1, l2, l3 = (d["local"]["jugadores"][i]["id"] for i in range(3))
    v1 = d["visitante"]["jugadores"][0]["id"]
    ev = lambda tipo, eq, pj: A_("POST", f"/partidos/{P1['id']}/eventos", json={"tipo": tipo, "equipo_id": eq["id"], "pj_id": pj})
    ok(ev("amarilla", L, l1).status_code == 201, "amarilla a L1")
    ok(ev("azul", L, l2).status_code == 201, "azul a L2")
    ok(ev("roja", V, v1).status_code == 201, "roja a V1")
    for _ in range(5):
        ev("falta", L, l3)
    d = A_("GET", f"/partidos/{P1['id']}").json()

    # ---------- listado del administrador ----------
    todas = A_("GET", "/tarjetas").json()
    ok(len(todas) == 4, f"el admin ve amarillas, azules y rojas (4: amarilla, azul, azul automática y roja) → {len(todas)}")
    am = next(t for t in todas if t["tipo"] == "amarilla")
    ok(am["valor"] == 5000 and am["pagada"] is False and am["nombre"] == "L1" and am["rival"] == "V" and am["categoria"] == "Libre", "la amarilla nace con valor 5.000, sin pagar, con jugador, rival y categoría")
    auto = next(t for t in todas if t["motivo"] == "quinta_falta")
    ok(auto["valor"] == 10000 and auto["pagada"] is False, "la azul automática (5.ª falta) también se cobra (10.000)")
    ok(len(A_("GET", f"/tarjetas?categoria_id={cat2['id']}").json()) == 0, "el filtro por categoría funciona (Máster: ninguna)")
    roja = next(t for t in todas if t["tipo"] == "roja")
    ok(roja["valor"] == 20000 and roja["pagada"] is False and roja["nombre"] == "V1", "la roja tiene su propio valor (20.000) y también queda pendiente")
    ok(len(A_("GET", f"/tarjetas?categoria_id={cat['id']}&estado=pendientes").json()) == 4, "filtro pendientes")
    ok(len(A_("GET", "/tarjetas?estado=pagadas").json()) == 0, "filtro pagadas (ninguna todavía)")

    # cambiar el precio después no altera lo ya registrado
    cfg["valor_amarilla"] = 7000; A_("PUT", "/config", json=cfg)
    ok(next(t for t in A_("GET", "/tarjetas").json() if t["tipo"] == "amarilla")["valor"] == 5000, "cambiar el valor en Ajustes no cambia las tarjetas ya registradas")

    # ---------- seguridad: solo el administrador ----------
    A_("POST", "/usuarios", json={"usuario": "mesa", "nombre": "Mesa", "rol": "planillero", "password": "clave-mesa-1"})
    A_("POST", f"/equipos/{L['id']}/delegados/nuevo", json={"usuario": "del.l", "nombre": "Del L", "password": "clave-del-l-1"})
    HM, HD = entrar(c, "mesa", "clave-mesa-1"), entrar(c, "del.l", "clave-del-l-1")
    ok(A_("GET", "/tarjetas", HM).status_code == 403 and A_("GET", "/tarjetas", HD).status_code == 403, "planillero y delegado NO ven el listado de tarjetas (403)")
    ok(A_("POST", "/tarjetas/marcar", HM, json={"ids": [am["id"]]}).status_code == 403 and A_("POST", "/tarjetas/marcar", HD, json={"ids": [am["id"]]}).status_code == 403, "ni pueden marcar pagos (403)")

    # ---------- el partido termina; el siguiente partido de L: avisa y bloquea ----------
    A_("POST", f"/partidos/{P1['id']}/pausar"); A_("POST", f"/partidos/{P1['id']}/finalizar")
    P2 = partido(L, V, "2026-12-08")
    d2 = A_("GET", f"/partidos/{P2['id']}").json()
    por_nombre = {j["nombre"]: j for j in d2["local"]["jugadores"] + d2["visitante"]["jugadores"]}
    ok(por_nombre["L1"]["tarjetas_pendientes"] == {"amarillas": 1, "azules": 0, "rojas": 0, "valor": 5000}, "el siguiente partido informa que L1 tiene 1 amarilla pendiente (5.000)")
    ok(por_nombre["L2"]["tarjetas_pendientes"]["azules"] == 1 and por_nombre["L3"]["tarjetas_pendientes"]["azules"] == 1, "informa también las azules")
    ok(por_nombre["L4"]["tarjetas_pendientes"] is None and por_nombre["V1"]["tarjetas_pendientes"] == {"amarillas": 0, "azules": 0, "rojas": 1, "valor": 20000}, "el expulsado con roja también queda pendiente (1 roja, 20.000); los demás no")
    ok(por_nombre["L1"]["convocado"] is False, "los jugadores con tarjetas sin pagar aparecen NO convocados")
    mis = A_("GET", "/tarjetas/pendientes", HM).json()
    ok({x["nombre"] for x in mis} == {"L1", "L2", "L3", "V1"}, "el planillero ve la lista de jugadores con tarjetas pendientes")
    ok({x["nombre"] for x in A_("GET", "/tarjetas/pendientes", HD).json()} == {"L1", "L2", "L3"}, "el delegado de L ve las de su equipo")

    ok(A_("PATCH", f"/partidos/{P2['id']}/planilla/{por_nombre['L1']['id']}", json={"convocado": True}).status_code == 409, "no se puede convocar a un jugador con tarjeta pendiente (409)")
    A_("POST", f"/partidos/{P2['id']}/iniciar")
    d2 = A_("GET", f"/partidos/{P2['id']}").json()
    por_nombre = {j["nombre"]: j for j in d2["local"]["jugadores"] + d2["visitante"]["jugadores"]}
    ok(not por_nombre["L1"]["convocado"] and por_nombre["L4"]["convocado"], "al iniciar el partido, los bloqueados quedan fuera de la planilla")
    r = A_("POST", f"/partidos/{P2['id']}/eventos", json={"tipo": "gol", "equipo_id": L["id"], "pj_id": por_nombre["L1"]["id"]})
    ok(r.status_code in (400, 409), "no se le puede registrar nada a un bloqueado")
    # aunque lo hubieran convocado a la fuerza en la BD, el servidor no registra acciones (409 por tarjeta)
    # ---------- el administrador marca el pago ----------
    r = A_("POST", "/tarjetas/marcar", json={"ids": [am["id"]]})
    ok(r.status_code == 200 and r.json()[0]["pagada"] and r.json()[0]["pagada_por"] == "admin" and r.json()[0]["pagada_en"], "el admin marca la amarilla como pagada (queda quién y cuándo)")
    d2 = A_("GET", f"/partidos/{P2['id']}").json()
    por_nombre = {j["nombre"]: j for j in d2["local"]["jugadores"] + d2["visitante"]["jugadores"]}
    ok(por_nombre["L1"]["tarjetas_pendientes"] is None, "L1 ya no figura con tarjetas pendientes")
    ok(A_("PATCH", f"/partidos/{P2['id']}/planilla/{por_nombre['L1']['id']}", json={"convocado": True}).status_code == 200, "ya se puede convocar a L1")
    ok(A_("POST", f"/partidos/{P2['id']}/eventos", json={"tipo": "gol", "equipo_id": L["id"], "pj_id": por_nombre["L1"]["id"]}).status_code == 201, "y registrarle acciones")
    ok(A_("PATCH", f"/partidos/{P2['id']}/planilla/{por_nombre['L2']['id']}", json={"convocado": True}).status_code == 409, "L2 (azul sin pagar) sigue bloqueado")

    # pagar varias a la vez
    ids = [t["id"] for t in A_("GET", "/tarjetas?estado=pendientes").json() if t["partido_id"] == P1["id"]]
    ok(len(ids) == 3, "quedan 3 pendientes del primer partido (2 azules y la roja)")
    ok(A_("POST", "/tarjetas/marcar", json={"ids": ids}).status_code == 200, "se pueden marcar varias a la vez")
    ok(A_("GET", "/tarjetas/pendientes").json() == [], "ya no hay jugadores bloqueados")
    ok(len(A_("GET", "/tarjetas?estado=pagadas").json()) == 4, "las 4 figuran como pagadas")

    # una tarjeta pagada no la borra el planillero
    ev_am = next(e for e in A_("GET", f"/partidos/{P1['id']}").json()["eventos"] if e["tipo"] == "amarilla")
    ok(A_("DELETE", f"/partidos/{P1['id']}/eventos/{ev_am['id']}", HM).status_code in (400, 409), "una tarjeta ya pagada no se puede eliminar desde el partido")
    # quitar el pago vuelve a bloquear
    A_("POST", "/tarjetas/marcar", json={"ids": [am["id"]], "pagada": False})
    ok(len(A_("GET", "/tarjetas/pendientes").json()) == 1, "si el admin quita el pago, el jugador vuelve a quedar bloqueado")
    A_("POST", "/tarjetas/marcar", json={"ids": [am["id"]]})

    # ---------- sin costo: no hay nada que cancelar ni bloquear ----------
    cfg["valor_amarilla"] = 0; cfg["valor_azul"] = 0; cfg["valor_roja"] = 0; A_("PUT", "/config", json=cfg)
    Q = partido(L, V, "2026-12-15")
    A_("POST", f"/partidos/{Q['id']}/iniciar")
    dq = A_("GET", f"/partidos/{Q['id']}").json()
    j = dq["local"]["jugadores"][3]["id"]
    A_("POST", f"/partidos/{Q['id']}/eventos", json={"tipo": "amarilla", "equipo_id": L["id"], "pj_id": j})
    t = [x for x in A_("GET", "/tarjetas").json() if x["partido_id"] == Q["id"]][0]
    ok(t["valor"] == 0 and t["pagada"] is True, "con valor 0 la tarjeta se registra sin costo y no bloquea")
    A_("POST", f"/partidos/{Q['id']}/pausar"); A_("POST", f"/partidos/{Q['id']}/finalizar")
    ok(A_("GET", "/tarjetas/pendientes").json() == [], "nadie queda bloqueado")

print("\nTARJETAS OK")

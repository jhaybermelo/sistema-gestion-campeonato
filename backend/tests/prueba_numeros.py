"""Número de juego: no se inscribe con el jugador; se asigna en la planilla de CADA partido.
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


def entrar(c, u, p):
    return {"Authorization": "Bearer " + c.post("/api/auth/login", json={"usuario": u, "password": p}).json()["token"]}


with TestClient(app) as c:
    H = entrar(c, "admin", CLAVE)
    A_ = lambda m, p, h=None, **k: c.request(m, "/api" + p, headers=h or H, **k)

    L = A_("POST", "/equipos", json={"nombre": "L", "usuario_delegado": {"usuario": "del.l", "nombre": "Del L", "password": "clave-del-l-1"}}).json()
    V = A_("POST", "/equipos", json={"nombre": "V"}).json()
    A_("POST", "/usuarios", json={"usuario": "mesa", "nombre": "Mesa", "rol": "planillero", "password": "clave-mesa-1"})
    HM, HD = entrar(c, "mesa", "clave-mesa-1"), entrar(c, "del.l", "clave-del-l-1")

    # ---------- inscripción SIN número ----------
    for n in ("Ana", "Beto", "Caro"):
        r = A_("POST", f"/equipos/{L['id']}/jugadores", HD, json={"nombre": n})
        ok(r.status_code == 201 and r.json()["numero"] is None, f"el delegado inscribe a {n} solo con el nombre (sin número)")
    ok(len(A_("GET", f"/equipos/{L['id']}").json()["jugadores"]) == 3, "varios jugadores sin número conviven sin choque de números repetidos")
    legado = A_("POST", f"/equipos/{V['id']}/jugadores", json={"numero": 5, "nombre": "Vera", "documento": ""}).json()
    for n in ("Vic", "Val", "Vito"):
        A_("POST", f"/equipos/{V['id']}/jugadores", json={"nombre": n})
    ok(legado["numero"] == 5, "(compatibilidad) si se envía un número al inscribir, se conserva")
    ok(A_("POST", f"/equipos/{V['id']}/jugadores", json={"numero": 5, "nombre": "Otro"}).status_code == 409, "(y un número repetido en la inscripción sigue rechazándose)")
    r = A_("PUT", f"/jugadores/{legado['id']}", json={"nombre": "Vera M"})
    ok(r.status_code == 200 and r.json()["numero"] == 5 and r.json()["nombre"] == "Vera M", "editar un jugador sin indicar número no le borra el que tenía")

    # ---------- el partido: planilla sin números ----------
    P = A_("POST", "/partidos", json={"local_id": L["id"], "visitante_id": V["id"], "fecha": "2026-12-01"}).json()
    d = A_("GET", f"/partidos/{P['id']}", HM).json()
    loc = {j["nombre"]: j for j in d["local"]["jugadores"]}
    vis = {j["nombre"]: j for j in d["visitante"]["jugadores"]}
    ok(all(j["numero"] is None for j in loc.values()), "la planilla del partido llega sin números (los cargará el planillero)")
    ok(vis["Vera M"]["numero"] == 5 and vis["Vic"]["numero"] is None, "un número heredado de la inscripción antigua queda como sugerencia")

    r = A_("POST", f"/partidos/{P['id']}/iniciar", HM)
    ok(r.status_code == 400 and "Falta el número de juego de 3 jugadores de L" in r.json()["detail"] and "Ana" in r.json()["detail"], "no se puede iniciar sin los números: indica quiénes faltan")

    # ---------- asignar números en el partido ----------
    ok(A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Ana']['id']}", HD, json={"numero": 7}).status_code == 403, "el delegado no puede asignar números de juego (403)")
    ok(A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Ana']['id']}", HM, json={}).status_code == 422, "un cambio vacío se rechaza")
    r = A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Ana']['id']}", HM, json={"numero": 7})
    ok(r.status_code == 200 and next(j for j in r.json()["local"]["jugadores"] if j["nombre"] == "Ana")["numero"] == 7, "el planillero asigna el 7 a Ana (solo el número, sin tocar la convocatoria)")
    r = A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Beto']['id']}", HM, json={"numero": 7})
    ok(r.status_code == 409 and "Ana" in r.json()["detail"], "el mismo número a otro jugador del equipo se rechaza (409) y dice quién lo tiene")
    ok(A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Beto']['id']}", HM, json={"numero": 1000}).status_code == 422, "número fuera de rango (máx. 999) se rechaza")
    # el mismo número en el otro equipo sí es válido
    ok(A_("PATCH", f"/partidos/{P['id']}/planilla/{vis['Vic']['id']}", HM, json={"numero": 7}).status_code == 200, "el 7 puede repetirse en el equipo rival")
    ok(A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Beto']['id']}", HM, json={"numero": 10}).status_code == 200, "Beto lleva el 10")
    # Caro no juega: se des-convoca y no necesita número
    ok(A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Caro']['id']}", HM, json={"convocado": False}).status_code == 200, "Caro no asistió: se des-convoca")
    A_("PATCH", f"/partidos/{P['id']}/planilla/{vis['Val']['id']}", HM, json={"numero": 9})
    r = A_("POST", f"/partidos/{P['id']}/iniciar", HM)
    ok(r.status_code == 400 and "Vito" in r.json()["detail"] and "Ana" not in r.json()["detail"], "al rival aún le falta el número de Vito")
    A_("PATCH", f"/partidos/{P['id']}/planilla/{vis['Vito']['id']}", HM, json={"numero": 11})
    ok(A_("POST", f"/partidos/{P['id']}/iniciar", HM).status_code == 200, "con todos los convocados numerados, el partido inicia (Caro, sin número y sin convocar, no estorba)")

    # ---------- los números de ese partido se respetan y salen en eventos ----------
    d = A_("GET", f"/partidos/{P['id']}", HM).json()
    loc = {j["nombre"]: j for j in d["local"]["jugadores"]}
    ok(loc["Ana"]["numero"] == 7 and loc["Beto"]["numero"] == 10, "los números cargados no se pisan al recargar el partido")
    A_("POST", f"/partidos/{P['id']}/eventos", HM, json={"tipo": "gol", "equipo_id": L["id"], "pj_id": loc["Ana"]["id"]})
    ev = A_("GET", f"/partidos/{P['id']}", HM).json()["eventos"][-1]
    ok(ev["numero"] == 7 and ev["nombre"] == "Ana", "el gol queda con el número de juego (#7 Ana)")
    r = A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Ana']['id']}", HM, json={"numero": 8})
    ok(r.status_code == 200, "durante el partido todavía se puede corregir un número")
    A_("POST", f"/partidos/{P['id']}/pausar", HM); A_("POST", f"/partidos/{P['id']}/finalizar", HM)
    ok(A_("PATCH", f"/partidos/{P['id']}/planilla/{loc['Ana']['id']}", HM, json={"numero": 9}).status_code == 400, "con el partido finalizado ya no se cambian los números")

    # ---------- otro partido: el número es por partido ----------
    Q = A_("POST", "/partidos", json={"local_id": L["id"], "visitante_id": V["id"], "fecha": "2026-12-08"}).json()
    d2 = A_("GET", f"/partidos/{Q['id']}", HM).json()
    loc2 = {j["nombre"]: j for j in d2["local"]["jugadores"]}
    ok(all(j["numero"] is None for j in loc2.values()), "en el siguiente partido hay que cargar los números de nuevo (aquí Ana no arrastra el 8)")
    A_("PATCH", f"/partidos/{Q['id']}/planilla/{loc2['Ana']['id']}", HM, json={"numero": 3})
    d2 = A_("GET", f"/partidos/{Q['id']}", HM).json()
    ok(next(j for j in d2["local"]["jugadores"] if j["nombre"] == "Ana")["numero"] == 3, "Ana lleva el 3 en este partido")
    ok(next(j for j in A_("GET", f"/partidos/{P['id']}", HM).json()["local"]["jugadores"] if j["nombre"] == "Ana")["numero"] == 8, "y en el partido anterior seguía el 8 (el acta de aquel partido no cambia)")

    # ---------- jugador nuevo desde el partido, con número opcional ----------
    r = A_("POST", f"/partidos/{Q['id']}/planilla", HM, json={"equipo_id": L["id"], "nombre": "Dani"})
    ok(r.status_code == 201, "agregar un jugador nuevo desde el partido ya no exige número")
    r = A_("POST", f"/partidos/{Q['id']}/planilla", HM, json={"equipo_id": L["id"], "nombre": "Eli", "numero": 20})
    ok(r.status_code == 201 and next(j for j in r.json()["local"]["jugadores"] if j["nombre"] == "Eli")["numero"] == 20, "o con número, que vale solo para este partido")
    ok(next(j for j in A_("GET", f"/equipos/{L['id']}").json()["jugadores"] if j["nombre"] == "Eli")["numero"] is None, "(en la inscripción del equipo sigue sin número)")

print("\nNUMEROS OK")

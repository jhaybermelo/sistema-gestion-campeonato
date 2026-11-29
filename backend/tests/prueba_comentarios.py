"""Comentarios del juez (van al acta) y acceso de los delegados a las actas de los partidos finalizados de su categoría.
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
    libre = A_("POST", "/categorias", json={"nombre": "Libre"}).json()
    master = A_("POST", "/categorias", json={"nombre": "Máster"}).json()

    def eq(n, cat, **extra):
        e = A_("POST", "/equipos", json={"nombre": n, "categoria_id": cat["id"], **extra}).json()
        A_("POST", f"/equipos/{e['id']}/jugadores", json={"numero": 1, "nombre": n + "1"})
        return e

    A = eq("A", libre, usuario_delegado={"usuario": "del.a", "nombre": "Del A", "password": "clave-del-a-1"})
    B, C_ = eq("B", libre), eq("C", libre)
    M1, M2 = eq("M1", master), eq("M2", master)
    A_("POST", "/usuarios", json={"usuario": "mesa", "nombre": "Mesa", "rol": "planillero", "password": "clave-mesa-1"})
    HM, HD = entrar(c, "mesa", "clave-mesa-1"), entrar(c, "del.a", "clave-del-a-1")

    def partido(a, b, jugar=True):
        m = A_("POST", "/partidos", json={"local_id": a["id"], "visitante_id": b["id"], "fecha": "2026-12-01"}).json()
        if jugar:
            A_("POST", f"/partidos/{m['id']}/iniciar")
            d = A_("GET", f"/partidos/{m['id']}").json()
            A_("POST", f"/partidos/{m['id']}/eventos", json={"tipo": "gol", "equipo_id": a["id"], "pj_id": d["local"]["jugadores"][0]["id"]})
        return m

    P = partido(B, C_)           # partido de B y C (no es de A, pero sí de su categoría): en juego
    ok(A_("GET", f"/partidos/{P['id']}").json()["comentarios"] == "", "un partido nuevo no tiene comentarios")

    # ---------- el juez (planillero) deja comentarios ----------
    r = A_("PUT", f"/partidos/{P['id']}/comentarios", HM, json={"texto": "  Se retrasó 10 minutos por lluvia.\nBalón cambiado al minuto 12.  "})
    ok(r.status_code == 200 and r.json()["comentarios"] == "Se retrasó 10 minutos por lluvia.\nBalón cambiado al minuto 12.", "el planillero guarda los comentarios del juez (se limpian espacios)")
    ok(A_("PUT", f"/partidos/{P['id']}/comentarios", HD, json={"texto": "x"}).status_code == 403, "el delegado NO puede escribir comentarios (403)")
    ok(A_("PUT", f"/partidos/{P['id']}/comentarios", HM, json={"texto": "x" * 3001}).status_code == 422, "máximo 3000 caracteres")
    r = A_("PUT", f"/partidos/{P['id']}/comentarios", json={"texto": "Se retrasó 10 minutos por lluvia.\nBalón cambiado al minuto 12.\nAmarilla al #1 por protestar."})
    ok(r.status_code == 200 and "Amarilla" in r.json()["comentarios"], "se pueden editar (el administrador también)")

    # ---------- mientras el partido está en juego, el delegado NO ve los comentarios ----------
    ok(A_("GET", f"/partidos/{P['id']}", HD).json()["comentarios"] == "", "un delegado no ve los comentarios mientras el partido no esté finalizado")
    ok("Amarilla" in A_("GET", f"/partidos/{P['id']}", HM).json()["comentarios"], "el planillero sí los ve")
    A_("POST", f"/partidos/{P['id']}/pausar"); A_("POST", f"/partidos/{P['id']}/finalizar")
    d = A_("GET", f"/partidos/{P['id']}", HD).json()
    ok("Amarilla" in d["comentarios"], "al finalizar, el delegado ve los comentarios del juez en el acta")
    ok(d["estado"] == "finalizado" and d["goles_local"] == 1 and len(d["eventos"]) == 1 and d["local"]["jugadores"], "y toda la información del partido finalizado de su categoría (marcador, eventos, planillas)")
    ok(A_("PUT", f"/partidos/{P['id']}/comentarios", HM, json={"texto": "Corrección posterior"}).status_code == 200, "el comentario se puede ajustar después de finalizar")
    ok(A_("GET", f"/partidos/{P['id']}", HD).json()["comentarios"] == "Corrección posterior", "y el delegado ve el texto actualizado")

    # ---------- alcance: solo su categoría ----------
    Q = partido(M1, M2)
    A_("POST", f"/partidos/{Q['id']}/pausar"); A_("POST", f"/partidos/{Q['id']}/finalizar")
    ok(A_("GET", f"/partidos/{Q['id']}", HD).status_code == 403, "el delegado no puede abrir actas de OTRA categoría (403)")
    lista = {x["id"] for x in A_("GET", "/partidos", HD).json()}
    ok(P["id"] in lista and Q["id"] not in lista, "y su lista de partidos solo trae los de su categoría")
    fin = [x for x in A_("GET", "/partidos", HD).json() if x["estado"] == "finalizado"]
    ok(len(fin) == 1 and fin[0]["id"] == P["id"], "los finalizados de su categoría aparecen en su lista")

    # ---------- idempotencia / sin señal: el reenvío no se duplica ----------
    r = A_("PUT", f"/partidos/{P['id']}/comentarios", {**H, "X-Accion-Id": "c1", "X-Ocurrido-En": "1"}, json={"texto": "Texto offline"})
    r2 = A_("PUT", f"/partidos/{P['id']}/comentarios", {**H, "X-Accion-Id": "c1"}, json={"texto": "Otro"})
    ok(r2.json().get("duplicada") is True and A_("GET", f"/partidos/{P['id']}").json()["comentarios"] == "Texto offline", "un comentario reenviado con la misma clave no se aplica dos veces")

    # ---------- el respaldo los incluye ----------
    resp = A_("GET", "/respaldo")
    ok(resp.status_code == 200 and "Texto offline" in resp.text, "el respaldo JSON incluye los comentarios")

print("\nCOMENTARIOS OK")

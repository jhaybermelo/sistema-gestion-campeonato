"""El delegado de un equipo es un USUARIO del sistema. Ejecutar desde backend/ con una DB nueva y ADMIN_PASSWORD."""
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
    r = c.post("/api/auth/login", json={"usuario": u, "password": p})
    return {"Authorization": "Bearer " + r.json()["token"]} if r.status_code == 200 else None


with TestClient(app) as c:
    H = entrar(c, "admin", CLAVE)
    A = lambda m, p, **k: c.request(m, "/api" + p, headers=H, **k)
    cat = A("POST", "/categorias", json={"nombre": "Libre"}).json()

    # ---------- crear el equipo y su delegado (usuario) en un solo paso ----------
    r = A("POST", "/equipos", json={"nombre": "Halcones", "categoria_id": cat["id"],
                                    "usuario_delegado": {"usuario": "carlos.r", "nombre": "Carlos Rodríguez", "password": "clave-carlos-1"}})
    ok(r.status_code == 201, "crea el equipo junto con el usuario de su delegado")
    eq = r.json()
    ok(eq["delegado"] == "Carlos Rodríguez" and eq["delegados"][0]["usuario"] == "carlos.r", "el equipo muestra a su delegado (usuario) y el administrador ve con qué usuario entra")
    D = entrar(c, "carlos.r", "clave-carlos-1")
    ok(D is not None, "EL DELEGADO PUEDE INGRESAR con el usuario creado")
    yo = c.get("/api/auth/me", headers=D).json()
    ok(yo["rol"] == "delegado" and yo["equipo_ids"] == [eq["id"]], "queda con rol delegado y vinculado a su equipo")
    mi = c.get("/api/equipos", headers=D).json()
    ok(len(mi) == 1 and mi[0]["es_propio"] is True, "al entrar ve su equipo como propio")
    ok("usuario" not in mi[0]["delegados"][0], "…pero el nombre de usuario (login) no se muestra a los delegados, solo al administrador")

    # ---------- atomicidad: si el usuario ya existe, tampoco se crea el equipo ----------
    r = A("POST", "/equipos", json={"nombre": "Tigres", "categoria_id": cat["id"],
                                    "usuario_delegado": {"usuario": "CARLOS.R", "nombre": "Otro", "password": "otra-clave-12"}})
    ok(r.status_code == 409 and "Ya existe un usuario" in r.json()["detail"], f"un usuario repetido se rechaza: {r.json()['detail'][:60]}…")
    ok("Tigres" not in [e["nombre"] for e in A("GET", "/equipos").json()], "…y NO queda creado el equipo a medias")
    ok(A("POST", "/equipos", json={"nombre": "X", "usuario_delegado": {"usuario": "ab", "nombre": "N", "password": "clave-larga-1"}}).status_code == 422, "usuario de menos de 3 caracteres: rechazado")
    ok(A("POST", "/equipos", json={"nombre": "X", "usuario_delegado": {"usuario": "valido1", "nombre": "N", "password": "corta"}}).status_code == 422, "contraseña de menos de 8 caracteres: rechazada")

    # ---------- equipos de antes: el delegado era solo un texto ----------
    viejo = A("POST", "/equipos", json={"nombre": "Tigres", "categoria_id": cat["id"], "delegado": "Juan Pérez"}).json()
    ok(viejo["delegado"] == "Juan Pérez" and viejo["delegados"] == [], "un equipo con delegado solo en texto lo sigue mostrando, sin usuario")
    r = A("POST", f"/equipos/{viejo['id']}/delegados/nuevo", json={"usuario": "juan.p", "nombre": "Juan Pérez", "password": "clave-juan-12"})
    ok(r.status_code == 201 and r.json()["delegados"][0]["usuario"] == "juan.p", "el administrador le crea el usuario al delegado desde el equipo")
    ok(r.json()["delegado_texto"] == "Juan Pérez", "el texto anterior se conserva como dato heredado")
    ok(entrar(c, "juan.p", "clave-juan-12") is not None, "y ya puede ingresar")

    # ---------- asignar un delegado existente a otro equipo (un delegado, varios equipos) ----------
    otro = A("POST", "/equipos", json={"nombre": "Cóndores", "categoria_id": cat["id"]}).json()
    uid = yo["id"]
    r = A("POST", f"/equipos/{otro['id']}/delegados/{uid}")
    ok(r.status_code == 201 and r.json()["delegado"] == "Carlos Rodríguez", "asigna un delegado existente a otro equipo")
    ok(sorted(c.get("/api/auth/me", headers=D).json()["equipo_ids"]) == sorted([eq["id"], otro["id"]]), "el delegado ahora representa a dos equipos")
    ok(A("POST", f"/equipos/{otro['id']}/delegados/{uid}").status_code == 409, "no se asigna dos veces")
    A("POST", "/usuarios", json={"usuario": "mesa1", "nombre": "Mesa", "password": "clave-mesa-1", "rol": "planillero"})
    mesa = next(u["id"] for u in A("GET", "/usuarios").json() if u["usuario"] == "mesa1")
    ok(A("POST", f"/equipos/{otro['id']}/delegados/{mesa}").status_code == 400, "un usuario que no es delegado no se puede asignar como delegado")
    ok(A("POST", f"/equipos/{otro['id']}/delegados/9999").status_code == 400, "un usuario inexistente tampoco")

    # ---------- quitar al delegado de un equipo ----------
    r = A("DELETE", f"/equipos/{otro['id']}/delegados/{uid}")
    ok(r.status_code == 200 and r.json()["delegados"] == [], "se quita al delegado del equipo")
    ok(c.get("/api/auth/me", headers=D).json()["equipo_ids"] == [eq["id"]], "el usuario sigue existiendo y conserva su otro equipo")
    ok(c.get(f"/api/equipos/{otro['id']}", headers=D).status_code in (200, 403), "(consulta consistente)")

    # ---------- permisos ----------
    ok(c.post(f"/api/equipos/{otro['id']}/delegados/nuevo", headers=D, json={"usuario": "intruso", "nombre": "X", "password": "clave-intruso1"}).status_code == 403, "un delegado no puede crear delegados")
    ok(c.post(f"/api/equipos/{otro['id']}/delegados/{uid}", headers=D).status_code == 403, "ni asignarse a otros equipos")
    ok(c.delete(f"/api/equipos/{eq['id']}/delegados/{uid}", headers=D).status_code == 403, "ni quitarse")

    # ---------- el partido y el acta muestran al delegado (usuario) ----------
    for e in (eq, viejo):
        for n in (1, 2):
            A("POST", f"/equipos/{e['id']}/jugadores", json={"numero": n, "nombre": f"J{e['id']}{n}"})
    p = A("POST", "/partidos", json={"local_id": eq["id"], "visitante_id": viejo["id"], "fecha": "2026-12-01"}).json()
    ok(p["local"]["delegado"] == "Carlos Rodríguez" and p["visitante"]["delegado"] == "Juan Pérez", "el partido muestra a cada delegado")

    # ---------- usuario desactivado: se muestra el texto heredado si lo hay ----------
    ju = next(u["id"] for u in A("GET", "/usuarios").json() if u["usuario"] == "juan.p")
    A("PUT", f"/usuarios/{ju}", json={"nombre": "Juan Pérez", "rol": "delegado", "activo": False, "equipo_ids": [viejo["id"]]})
    ok(entrar(c, "juan.p", "clave-juan-12") is None, "un delegado desactivado ya no puede ingresar")
    ok(A("GET", f"/equipos/{viejo['id']}").json()["delegado"] == "Juan Pérez", "el equipo sigue mostrando su delegado (texto heredado)")
    ok(len(A("GET", "/usuarios").json()) >= 3, "la lista de usuarios incluye a los delegados")
    print("\nTODO OK")

"""Criterios de desempate de la tabla de posiciones (reglamento 3.4), en estricto orden.

A. Empate entre dos equipos: 1) enfrentamiento directo, 2) diferencia de goles, 3) goles a favor,
   4) menos goles en contra, 5) más partidos ganados, 6) sorteo (lanzamiento de moneda).
B. Empate entre tres o más: 1) diferencia de goles, 2) goles a favor, 3) menos goles en contra,
   4) más partidos ganados, 5) sorteo (balotas).

El sorteo no lo puede decidir el sistema: el administrador registra su resultado (`Equipo.sorteo`, 1 = primero)."""

ETIQUETAS_2 = ["Enfrentamiento directo", "Diferencia de goles", "Goles a favor", "Menos goles en contra",
               "Partidos ganados", "Sorteo (moneda)"]
ETIQUETAS_N = ["Diferencia de goles", "Goles a favor", "Menos goles en contra", "Partidos ganados", "Sorteo (balotas)"]
SIN_SORTEO = 10**9


def _puntos_directos(a: int, b: int, resultados: dict, pts_g: int, pts_e: int, pts_p: int) -> int:
    """Puntos que obtuvo el equipo `a` en los partidos jugados contra `b`."""
    total = 0
    for (loc, vis), lista in resultados.items():
        if {loc, vis} != {a, b}:
            continue
        for gl, gv in lista:
            mios, suyos = (gl, gv) if loc == a else (gv, gl)
            total += pts_g if mios > suyos else pts_p if mios < suyos else pts_e
    return total


def ordenar_grupo(filas: list[dict], resultados: dict, pts_g: int, pts_e: int, pts_p: int) -> list[dict]:
    """Ordena las filas de UN grupo (o categoría sin grupos) y anota `desempate` / `empate_sin_resolver`."""
    for f in filas:
        f["desempate"] = None
        f["empate_sin_resolver"] = False
    por_pts: dict[int, list[dict]] = {}
    for f in filas:
        por_pts.setdefault(f["pts"], []).append(f)
    out: list[dict] = []
    for pts in sorted(por_pts, reverse=True):
        bloque = por_pts[pts]
        if len(bloque) == 1 or all(f["pj"] == 0 for f in bloque):
            out.extend(sorted(bloque, key=lambda f: f["equipo"]))  # nada jugado: no hay nada que desempatar
            continue
        dos = len(bloque) == 2

        def clave(f):
            sorteo = f["sorteo"] if f["sorteo"] is not None else SIN_SORTEO
            base = (-f["dg"], -f["gf"], f["gc"], -f["pg"], sorteo)
            if dos:
                otro = bloque[1] if f is bloque[0] else bloque[0]
                return (-_puntos_directos(f["equipo_id"], otro["equipo_id"], resultados, pts_g, pts_e, pts_p),) + base
            return base

        etiquetas = ETIQUETAS_2 if dos else ETIQUETAS_N
        ordenado = sorted(bloque, key=lambda f: (clave(f), f["equipo"]))
        for prev, cur in zip(ordenado, ordenado[1:]):
            kp, kc = clave(prev), clave(cur)
            i = next((i for i in range(len(kp) - 1) if kp[i] != kc[i]), None)
            if i is not None:
                cur["desempate"] = etiquetas[i]
            elif prev["sorteo"] is not None and cur["sorteo"] is not None and prev["sorteo"] != cur["sorteo"]:
                cur["desempate"] = etiquetas[-1]
            else:
                prev["empate_sin_resolver"] = cur["empate_sin_resolver"] = True
                cur["desempate"] = "Empate sin resolver: falta el sorteo"
        out.extend(ordenado)
    return out

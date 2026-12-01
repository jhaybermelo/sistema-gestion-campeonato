# Pruebas de navegador (Playwright)

Usan el Microsoft Edge instalado en el equipo (`channel: 'msedge'`), no descargan navegadores.

```bash
# 1) Compilar el frontend (el backend lo sirve)
cd frontend && npm run build

# 2) Levantar el backend con una base TEMPORAL en el puerto 8001
cd backend
DATABASE_URL=sqlite+aiosqlite:///./data/e2e.db ADMIN_PASSWORD=Prueba-1234 \
  venv/Scripts/python -m uvicorn app.main:app --port 8001

# 3) Ejecutar (otra terminal)
cd e2e && npm install
ADMIN_PASSWORD=Prueba-1234 node movil.mjs   # 17 vistas x 3 tamaños: desbordes, botones táctiles, zoom iOS
ADMIN_PASSWORD=Prueba-1234 node login.mjs   # login, roles y permisos
ADMIN_PASSWORD=Prueba-1234 node delegado.mjs # rol delegado: planilla de 12, cierre, solo lectura, rankings
ADMIN_PASSWORD=Prueba-1234 node amf.mjs      # reglas AMF: tiempo muerto, descanso, 5 faltas = azul
ADMIN_PASSWORD=Prueba-1234 node delegado-usuario.mjs # el delegado es un usuario: se crea desde el equipo, ingresa y ve "Mi equipo"
ADMIN_PASSWORD=Prueba-1234 node grupos.mjs     # categorías con grupos: crear, asignar equipos, tabla por grupo, goleador general
ADMIN_PASSWORD=Prueba-1234 node cierre.mjs     # Ajustes: la planilla se cierra al iniciar el partido n.º N (1, 2… o nunca)
ADMIN_PASSWORD=Prueba-1234 node sinsenal.mjs     # registro sin señal: acciones guardadas en el teléfono y enviadas al volver, con su hora real
ADMIN_PASSWORD=Prueba-1234 node numeros.mjs      # número de juego: se carga en cada planilla de partido antes de iniciar
ADMIN_PASSWORD=Prueba-1234 node comentarios.mjs  # comentarios del juez en el acta; el delegado ve las actas de su categoría
ADMIN_PASSWORD=Prueba-1234 node desempate.mjs    # desempate de la tabla (3.4) y sorteo registrado por el administrador
ADMIN_PASSWORD=Prueba-1234 node tarjetas.mjs     # tarjetas: valor en Ajustes, bloqueo en el siguiente partido, vista admin y pagos
ADMIN_PASSWORD=Prueba-1234 node derrotero.mjs     # derrotero: todos contra todos por grupo, programar un día, rivales pendientes, reprogramar y reporte PDF
ADMIN_PASSWORD=Prueba-1234 node delegado-partido.mjs # el delegado ve en vivo el partido de su equipo, sin poder actuar
ADMIN_PASSWORD=Prueba-1234 node menu.mjs          # menú: hamburguesa en móvil, grupos con submenú en escritorio, opciones según el rol
ADMIN_PASSWORD=Prueba-1234 node equipos.mjs       # equipos: buscar y filtrar por categoría/grupo; en móvil la ficha va en pantalla propia con «← Equipos»
ADMIN_PASSWORD=Prueba-1234 node programacion.mjs  # programación por día (HORA · EQUIPO Vrs EQUIPO · RAMA · CATEG. · GRUPO) con el encabezado de Ajustes
ADMIN_PASSWORD=Prueba-1234 node partidos-dia.mjs  # Partidos: filtro por día (botón por día con partidos por jugar y «Otro día»)
```

Cada ejecución crea datos de prueba: **borra `backend/data/e2e.db*` antes de repetir**.
`movil.mjs` (incluye las vistas del delegado) guarda capturas en `e2e/shots/`.

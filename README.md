# Sistema de Gestión de Campeonato (Fútbol de Salón)

Registro de categorías, equipos y jugadores; partidos con cronómetro en vivo, planilla de juego,
goles, tarjetas (amarilla, azul, roja) y faltas; tabla de posiciones, goleadores y acta imprimible.

- **Backend:** Python, FastAPI, SQLAlchemy (async). SQLite por defecto, PostgreSQL opcional.
- **Frontend:** React, TypeScript, Vite, Tailwind, TanStack Query.

## Roles
| Rol | Puede |
|---|---|
| **Administrador** | Todo: categorías, equipos, jugadores, partidos, ajustes, usuarios, respaldo. |
| **Planillero** | Consultar y operar partidos (cronómetro, planilla, eventos). No crea ni borra datos maestros. |
| **Delegado** | Representa a uno o varios equipos (pueden ser de distintas categorías). Inscribe a los jugadores de **su** equipo; ve las planillas de los demás equipos de sus categorías, los partidos, la tabla, los goleadores y la valla menos vencida. No opera partidos. |

Todo el sistema exige iniciar sesión. Un delegado solo ve datos de las categorías de sus equipos.

**El delegado de un equipo es un usuario del sistema.** El administrador lo crea (o asigna uno existente) desde el propio equipo:
al registrar el equipo puede marcar *Crear el usuario del delegado ahora*, o hacerlo después en la ficha del equipo.
Un delegado puede representar a varios equipos, aun de categorías distintas. Al ingresar cae en **Mi equipo**: posición en la
tabla, planilla, próximo partido, resultados y plantel con goles y tarjetas. Los equipos registrados antes de esto conservan el
nombre del delegado como texto y avisan que aún no tienen usuario.

## Planilla de jugadores
- Cada equipo inscribe como máximo **12 jugadores** (se cambia en *Ajustes → Máximo de jugadores por planilla*).
- El **mínimo de jugadores para jugar** también es configurable en *Ajustes* (0 = sin mínimo; la AMF indica 7). Si no se cumple, el partido no se puede iniciar.
- La planilla **se cierra cuando el equipo inicia el partido que se indique en *Ajustes*** (1 = el primero, 2 = el segundo…; 0 = nunca se cierra sola): desde ahí el delegado ya no puede inscribir, editar ni dar de baja. El administrador sí puede corregirla (respetando el máximo).
- Antes de que un partido inicie, su planilla se sincroniza con los jugadores inscritos (altas, bajas y correcciones).
- Si la categoría tiene *año mínimo de competencia*, se valida el año de nacimiento al inscribir.

## Reglas de juego AMF
Basadas en las [Reglas de Juego de Fútbol de Salón AMF (FECOLFUTSALON, actualizado 2016)](https://www.favafutsal.com/galeria/REGLAS%20DE%20JUEGO%20ACTUALIZADAS%20AMF%202016-1.pdf).
Si tu liga usa otra versión, conviene contrastarla.

| Regla | Qué hace el sistema |
|---|---|
| **Tiempo muerto** (Regla 6) | 1 minuto, **1 por equipo y por tiempo**, no se acumula. Detiene el cronómetro y muestra un contador de 60 s. |
| **Descanso** (Regla 6) | Al terminar el 1.er tiempo arranca **solo** el descanso de 10 min (configurable). El 2.º tiempo lo inicia el planillero. |
| **Faltas del equipo** (Regla 10) | 5 por tiempo, se reinician en el 2.º. Desde la 6.ª: tiro libre sin barrera (avisa en la 5.ª y la 6.ª). |
| **Faltas del jugador** (Regla 9) | Se acumulan en todo el partido. Aviso en la 4.ª; **la 5.ª genera una tarjeta azul automática** (sustitución obligatoria: no vuelve a jugar). Cuenta en la tabla de tarjetas. |
| **Doble amarilla** (Regla 9) | La 2.ª amarilla genera una **azul automática** (descalificación con sustitución). |
| **Azul y roja** | El jugador queda *fuera* del partido y no puede registrar más acciones. El equipo puede sustituirlo (sin inferioridad numérica). |

Las tarjetas automáticas no se borran sueltas: se eliminan quitando la falta o la amarilla que las originó.

## Grupos por categoría
Al **crear una categoría** se define cuántos grupos tiene (1 a 16: Grupo A, B, C…). Con 1 grupo no hay grupos: una sola tabla.
- Cada equipo de una categoría con varios grupos **pertenece a un grupo** (se elige al crearlo o editarlo).
- En la **fase de grupos** solo juegan entre sí equipos del mismo grupo. Los cruces entre grupos son de octavos, cuartos, semifinal…
- La **tabla de posiciones es por grupo** y solo cuenta la fase de grupos (los cruces no suman puntos). Las posiciones empiezan en 1 en cada grupo.
- El **goleador es general de la categoría** (mezcla todos los grupos), igual que la valla menos vencida.
- Un equipo con partidos de la fase de grupos no puede cambiar de grupo; una categoría no puede reducir sus grupos si hay equipos en los que desaparecerían.

## Derrotero (fixture)
La sección **Derrotero** arma el *todos contra todos* de la fase de grupos de cada categoría, grupo por grupo, repartido en fechas
(Fecha 1, Fecha 2…; con número impar de equipos, en cada fecha descansa uno). No hay que generarlo ni guardarlo: se calcula con los equipos activos.
- Cada cruce muestra si está **pendiente**, **programado** (día, hora, cancha) o su **resultado**. Cuenta cualquier partido de la fase de grupos entre esos dos equipos, aunque se haya creado a mano o con local y visitante invertidos.
- El administrador **marca los cruces** que se juegan un mismo día (o toda una fecha), escoge el día, la hora del primer partido, los minutos entre partidos y la cancha, y pulsa *Programar*. Se crean todos o ninguno, con la jornada «Fecha N».
- Avisa si un equipo quedaría con dos partidos el mismo día. Un cruce que ya tiene su partido no se puede volver a programar.
- El filtro por equipo muestra sus cruces y **contra quién le falta jugar**.
- **Reprogramar:** un partido que aún no se juega puede cambiar de día, hora, cancha o jornada con el botón *Reprogramar* (en el derrotero y en *Partidos*). Solo el administrador.
- **Reporte PDF:** el botón *Reporte PDF* abre el derrotero listo para imprimir (de la categoría, o solo del equipo filtrado): cada grupo con sus fechas, quién descansa, día, hora, cancha y resultado, y al final la *programación por día*. Se guarda con *Imprimir / Guardar PDF*.
- En *Nuevo partido*, en la fase de grupos, el rival solo ofrece los equipos del grupo con los que **aún no ha jugado** (ni tiene partido programado).
- **Programación PDF:** todos los partidos de todas las categorías, un bloque por día («LUNES 14 DE DICIEMBRE DE 2026») con
  HORA · EQUIPO *Vrs* EQUIPO · RAMA · CATEG. · GRUPO, filtrable por fechas y categoría. El título de los reportes es el
  **Encabezado del derrotero** de *Ajustes* (vacío = nombre del campeonato). La **rama** (masculina, femenina o mixta) se indica en cada categoría;
  la columna RAMA solo aparece si alguna categoría la tiene.

## Fases y rankings
Cada partido tiene una **fase**: Fase de grupos, Octavos, Cuartos, Semifinal, Tercer puesto o Final.
En *Ajustes* se elige desde qué fase cuenta cada ranking; cuenta esa fase y las posteriores
(«Semifinal» incluye semifinal, tercer puesto y final).

| Ranking | Cálculo | Por defecto |
|---|---|---|
| **Goleador** | más goles; si empatan, menos partidos jugados por su equipo (criterio del Mundial); si siguen iguales comparten posición | desde la fase de grupos |
| **Valla menos vencida** | goles en contra ÷ partidos del equipo (menor promedio primero) | desde la semifinal |

La tabla de posiciones y las tarjetas cuentan todos los partidos.

## Ejecutar en local

```bash
# 1) Backend
cd backend
python -m venv venv
venv/Scripts/pip install -r requirements.txt      # Linux/Mac: venv/bin/pip
venv/Scripts/python -m uvicorn app.main:app --port 8000

# 2) Frontend (para desarrollo con recarga en caliente)
cd frontend
npm install
npm run dev            # http://localhost:5173  (usa el backend en :8000)

# o compilar y que el backend lo sirva todo en http://localhost:8000
npm run build
```

La **primera vez** que arranca sin usuarios crea el administrador inicial:
usuario `admin` y una contraseña aleatoria que se imprime en la consola del servidor
(o la que definas en `ADMIN_PASSWORD`). Cámbiala desde *Mi cuenta*.

## Registro sin señal (corte de luz / internet)

El planillero puede seguir operando el partido con la conexión caída, siempre que **haya abierto el partido
con conexión antes** (la aplicación y los datos del partido quedan guardados en el teléfono):

- Cada acción (iniciar/parar, gol, falta, tarjetas, tiempo muerto, descanso, finalizar, convocar) se guarda en el
  teléfono con su **hora real** y la pantalla sigue calculando marcador, faltas, tarjeta azul automática y cronómetro.
- Al volver la señal se envían **en orden**; el servidor aplica cada una con su hora original (`X-Ocurrido-En`), así el
  cronómetro, el descanso y el minuto de cada evento quedan exactos, y una clave por acción (`X-Accion-Id`) evita duplicados.
- Si el servidor rechaza alguna (p. ej. el partido ya se finalizó desde otro lado) se muestra cuál y por qué.
- Sin señal no se puede: agregar un jugador nuevo, ni reabrir un partido. Se asume **un solo planillero por partido**.
- Conviene que el planillero use un **teléfono con batería** (la luz se va también para el computador y el router).

## Tarjetas: cobro y bloqueo

- En **Ajustes** el administrador define un valor distinto para la tarjeta amarilla, la azul y la roja (la azul incluye la automática por 5.ª falta
  o doble amarilla). Cada tarjeta guarda el valor vigente al registrarse; con valor 0 no hay cobro ni bloqueo.
- En el **siguiente partido** del equipo, el partido avisa qué jugadores tienen tarjetas sin pagar y **no pueden jugar**: quedan sin
  convocar, no se les puede registrar acciones y el delegado también lo ve en «Mi equipo».
- Menú **Tarjetas** (solo administrador): jugadores con tarjetas, filtro por categoría / estado / búsqueda, totales (por cobrar, cobrado,
  bloqueados) y botón para **marcar como pagada** (una, varias, o quitar el pago). Al pagarse, el jugador queda habilitado.
- Una tarjeta ya pagada no se puede eliminar desde el partido (primero se quita el pago).

## Desempate de la tabla (reglamento 3.4)

Con igualdad de puntos, dentro de cada grupo: **entre dos equipos** enfrentamiento directo, diferencia de goles, goles a favor,
menos goles en contra, partidos ganados y sorteo (moneda); **entre tres o más** lo mismo sin el enfrentamiento directo (sorteo por balotas).
La tabla indica el criterio que decidió cada posición. Si empatan en todo, el administrador registra el resultado del sorteo en la propia
tabla (`PUT /api/tabla/sorteo`). Sin partidos jugados no se marcan empates.

## Comentarios del juez y actas

- En la pantalla del partido, el administrador y el planillero escriben los **comentarios del juez** (también sin señal: se guardan en el
  teléfono y se envían al volver). Salen en el **acta final**; si no hay comentarios, el acta deja renglones en blanco para escribirlos a mano.
- Los **delegados** ven las actas y toda la información de los partidos **finalizados de su categoría** (lista «Finalizados de mi categoría»
  con botón «Acta»). Los comentarios del juez solo se muestran al delegado cuando el partido está finalizado. Las actas de otras categorías
  no se abren.

## Número de juego

El número de camiseta **no se inscribe con el jugador** (la inscripción lleva nombre, documento y año de nacimiento). Se carga en la planilla de
**cada partido**: junto a cada jugador convocado hay un recuadro «N°» y el partido no se puede iniciar hasta que todos los convocados tengan
número, distinto dentro de su equipo (el mismo número puede repetirse en el equipo rival). Se puede corregir durante el partido, también sin
señal. El acta y los eventos muestran el número que cada jugador llevó en ese partido; en el siguiente partido se carga de nuevo.

## Configuración (variables de entorno)

| Variable | Por defecto | Descripción |
|---|---|---|
| `DATABASE_URL` | `sqlite+aiosqlite:///./data/campeonato.db` | Ej. PostgreSQL: `postgresql+asyncpg://user:clave@host:5432/campeonato` |
| `ADMIN_USER` / `ADMIN_PASSWORD` | `admin` / aleatoria | Solo se usan si no existe ningún usuario. |
| `SECRET_KEY` | se genera en `data/secret.key` | Firma de sesiones. |
| `TOKEN_HORAS` | `12` | Duración de la sesión. |

## Pruebas del backend

```bash
cd backend
export ADMIN_PASSWORD=Prueba-1234
DATABASE_URL=sqlite+aiosqlite:///./data/prueba.db venv/Scripts/python tests/prueba_flujo.py
# también: tests/prueba_categorias.py, tests/prueba_auth.py, tests/prueba_delegado.py, tests/prueba_amf.py, tests/prueba_sincronizacion.py, tests/prueba_tarjetas.py, tests/prueba_desempate.py, tests/prueba_comentarios.py, tests/prueba_goleador.py, tests/prueba_numeros.py
# (usar una base nueva en cada ejecución)
```

## Datos
La base de datos vive en `backend/data/` y **no se versiona**. Haz copias con el botón
*Ajustes → Descargar respaldo* (JSON).

`prototipo-anterior.html` es el primer prototipo de una sola página, conservado solo como referencia.

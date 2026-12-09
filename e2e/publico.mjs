// Consulta sin usuario: tabla, goleadores y tarjetas en solo lectura. Nada más queda abierto.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json() }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token

await llamar('PUT', '/config', { ...(await llamar('GET', '/config', null, T)), valor_amarilla: 5000 }, T)

// Datos: dos equipos empatados en todo (para que aparezca el sorteo) y un partido con gol y tarjeta
const cat = await llamar('POST', '/categorias', { nombre: 'Libre', valor_inscripcion: 200000 }, T)
const equipo = async (nombre) => {
  const e = await llamar('POST', '/equipos', { nombre, categoria_id: cat.id }, T)
  for (let i = 1; i <= 6; i++) await llamar('POST', `/equipos/${e.id}/jugadores`, { nombre: `${nombre} Jugador ${i}`, numero: i, documento: `9990${e.id}${i}` }, T)
  return e
}
const a = await equipo('Alfa'), b2 = await equipo('Beta')
const partido = await llamar('POST', '/partidos', { local_id: a.id, visitante_id: b2.id, fecha: '2026-12-06', hora: '19:00', fase: 'grupos' }, T)
await llamar('POST', `/partidos/${partido.id}/iniciar`, null, T)
const d = await llamar('GET', `/partidos/${partido.id}`, null, T)
for (const [lado, tipo] of [['local', 'gol'], ['visitante', 'gol'], ['local', 'amarilla']]) {
  await llamar('POST', `/partidos/${partido.id}/eventos`, { tipo, equipo_id: d[lado].id, pj_id: d[lado].jugadores[0].id }, T)
}
// la amarilla cuenta en los dos: así siguen empatados en todo
await llamar('POST', `/partidos/${partido.id}/pausar`, null, T)
await llamar('POST', `/partidos/${partido.id}/finalizar`, null, T)

// ---- API sin sesión
const estado = async (m, p, b) => (await fetch(API + p, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).status
for (const r of ['/publico/config', '/publico/categorias', '/publico/tabla', '/publico/estadisticas', '/publico/tarjetas']) ok(await estado('GET', r) === 200, `sin usuario: ${r} responde`)
const crudo = (await Promise.all(['config', 'categorias', 'tabla', 'estadisticas', 'tarjetas'].map(async (r) => (await fetch(`${API}/publico/${r}`)).text()))).join('\n')
ok(!/documento|9990|pagada_por|valor_inscripcion|password/.test(crudo), 'lo público no lleva cédulas, usuarios ni valores de inscripción')
ok(/Alfa Jugador/.test(crudo), 'sí lleva los nombres de los jugadores')
ok(!/"valor"|5000/.test(crudo), 'no lleva los valores en dinero de las tarjetas')
const cerrados = [['GET', '/tarjetas'], ['POST', '/tarjetas/marcar', { ids: [1] }], ['PUT', '/tabla/sorteo', { equipo_ids: [a.id, b2.id] }], ['DELETE', '/tabla/sorteo'], ['GET', '/tabla'], ['GET', '/equipos'], ['GET', '/partidos'], ['GET', '/caja'], ['GET', '/inscripciones'], ['GET', '/usuarios'], ['GET', '/compras']]
const abiertos = []
for (const [m, r, cuerpo] of cerrados) if (await estado(m, r, cuerpo) !== 401) abiertos.push(m + ' ' + r)
ok(!abiertos.length, 'todo lo demás sigue pidiendo sesión ' + abiertos.join(', '))
ok(await estado('POST', '/publico/tarjetas', {}) === 405 && await estado('PUT', '/publico/tabla', {}) === 405 && await estado('DELETE', '/publico/tarjetas') === 405, 'las direcciones públicas no aceptan cambios')

// ---- pantallas sin sesión (móvil)
const br = await chromium.launch({ channel: 'msedge', headless: true })
const p = await (await br.newContext({ viewport: { width: 360, height: 800 } })).newPage()
const errores = []
p.on('pageerror', (e) => errores.push(e.message))
const texto = async () => (await p.locator('main').innerText()).replace(/\s+/g, ' ')
const ancho = () => p.evaluate(() => document.documentElement.scrollWidth)
const botones = async () => (await p.locator('main button').allInnerTexts()).map((t) => t.trim())

await p.goto(BASE + '/tabla')
await p.getByText('Alfa').first().waitFor()
ok(!/sorteo por lanzamiento|Guardar resultado/.test(await texto()) && (await botones()).join() === 'Compartir', '/tabla: se ve sin usuario, sin el sorteo ni botones')
ok(await ancho() <= 360, '/tabla: sin desborde')
await p.locator('main select').selectOption(String(cat.id))
await p.getByText('Beta').first().waitFor()
ok(true, '/tabla: se puede filtrar por categoría')
await p.getByRole('link', { name: 'Goleadores' }).click()
await p.getByText('Alfa Jugador 1').first().waitFor()
ok(await ancho() <= 360, '/estadisticas: se ve sin usuario y sin desborde')
await p.getByRole('link', { name: 'Tarjetas' }).click()
await p.getByText('Jugadores bloqueados').waitFor()
await p.getByText('Alfa · Libre').waitFor()
const t = await texto()
ok(!/\$|Por cobrar|Cobrado|debe/.test(t) && /No puede jugar/.test(t) && /Pendiente/.test(t), '/tarjetas: sin valores en dinero, con el estado de cada tarjeta')
ok((await botones()).join() === 'Compartir' && !/Marcar pagada|Pagar todas|Reporte|Ajustes/.test(t), '/tarjetas: se ve sin usuario, sin botones de pago ni reporte')
await p.locator('main select').nth(1).selectOption('pagadas')
await p.getByText('No hay tarjetas con estos filtros.').waitFor()
ok(true, '/tarjetas: se puede filtrar por estado')
ok(await ancho() <= 360, '/tarjetas: sin desborde')
for (const r of ['/partidos', '/caja', '/tarjetas/reporte', '/']) {
  await p.goto(BASE + r)
  await p.locator('input[type=password]').waitFor()
}
ok(true, 'las demás pantallas piden iniciar sesión')
await p.goto(BASE + '/tabla')
await p.getByRole('link', { name: 'Ingresar' }).click()
await p.locator('input[type=password]').waitFor()
ok(true, 'el botón «Ingresar» lleva al inicio de sesión')

// ---- el administrador conserva sus controles
const ca = await br.newContext({ viewport: { width: 1100, height: 900 } })
await ca.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const pa = await ca.newPage()
await pa.goto(BASE + '/tabla')
await pa.getByRole('button', { name: 'Guardar resultado del sorteo' }).waitFor()
await pa.goto(BASE + '/tarjetas')
await pa.getByRole('button', { name: 'Marcar pagada' }).waitFor()
ok(true, 'el administrador sigue viendo el sorteo y los botones de pago')
ok(!errores.length, 'sin errores de JavaScript ' + errores.join(' | '))
await br.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

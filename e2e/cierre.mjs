import { chromium } from 'playwright-core'

const BASE = 'http://localhost:8001'
const API = 'http://127.0.0.1:8001/api'
const ok = (c, msg) => { console.log(c ? 'OK   ' : 'FALLA', msg); if (!c) process.exitCode = 1 }
const llamar = async (m, p, b, t) => {
  const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })
  if (!r.ok) throw new Error(m + ' ' + p + ' ' + r.status + ' ' + (await r.text()))
  return r.status === 204 ? null : r.json()
}
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
const A = await llamar('POST', '/equipos', { nombre: 'Halcones', usuario_delegado: { usuario: 'del.h', nombre: 'Delegado H', password: 'clave-del-h-1' } }, T)
const B = await llamar('POST', '/equipos', { nombre: 'Tigres' }, T)
for (const e of [A, B]) await llamar('POST', `/equipos/${e.id}/jugadores`, { numero: 1, nombre: `${e.nombre}1` }, T)
const dT = (await llamar('POST', '/auth/login', { usuario: 'del.h', password: 'clave-del-h-1' })).token
const m1 = await llamar('POST', '/partidos', { local_id: A.id, visitante_id: B.id, fecha: '2026-12-01' }, T)
await llamar('POST', `/partidos/${m1.id}/iniciar`, null, T)   // Halcones ya inició su primer partido

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, ancho = 1280) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1000 } })
  await ctx.addInitScript((t) => localStorage.setItem('pitazo_token', t), token)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message)); return [ctx, p]
}

// ---- el delegado ve el cierre en el 1.er partido (valor por defecto)
let [ctx, pd] = await abrir(dT)
await pd.goto(BASE + '/mi-equipo'); await pd.getByText('Mi planilla').waitFor()
await pd.getByText(/Cerrada: tu equipo ya inició su primer partido/).waitFor({ timeout: 6000 }).catch(() => {})
ok(await pd.getByText(/Cerrada: tu equipo ya inició su primer partido/).count() === 1, 'por defecto el delegado ve "Cerrada: tu equipo ya inició su primer partido"')
await ctx.close()

// ---- el administrador cambia la configuración desde Ajustes
let pa; [ctx, pa] = await abrir(T)
await pa.goto(BASE + '/config')
await pa.getByText('La planilla se cierra al iniciar el partido n.º').waitFor()
ok(true, 'Ajustes muestra el campo "La planilla se cierra al iniciar el partido n.º"')
ok(await pa.getByText(/1 = al primer partido del equipo, 2 = al segundo… 0 = nunca se cierra sola/).count() === 1, 'con su explicación (1 = primero, 2 = segundo, 0 = nunca)')
const campo = pa.getByText('La planilla se cierra al iniciar el partido n.º').locator('xpath=..').locator('input')
ok((await campo.inputValue()) === '1', 'valor actual: 1')
await campo.fill('2')
await pa.getByRole('button', { name: 'Guardar' }).click()
await pa.getByText('Configuración guardada').waitFor()
ok((await llamar('GET', '/config', null, T)).cierre_planilla_partido === 2, 'se guarda: el cierre pasa al 2.º partido')
await pa.screenshot({ path: 'cierre-ajustes.png', fullPage: true })

// ---- el delegado ahora ve su planilla abierta y puede inscribir
;[ctx, pd] = await abrir(dT)
await pd.goto(BASE + '/mi-equipo'); await pd.getByText('Mi planilla').waitFor()
await pd.getByText(/Abierta: se cierra cuando tu equipo inicie su segundo partido/).waitFor({ timeout: 6000 }).catch(() => {})
ok(await pd.getByText(/Abierta: se cierra cuando tu equipo inicie su segundo partido/).count() === 1, 'el delegado ve "Abierta: se cierra cuando tu equipo inicie su segundo partido."')
await pd.getByRole('link', { name: /Inscribir \/ editar jugadores/ }).click()
await pd.locator('#jug-nombre').waitFor()
await pd.locator('#jug-nombre').fill('Refuerzo')
await pd.getByRole('button', { name: /^Agregar$/ }).click()
await pd.getByText('Planilla: 2/12 jugadores').waitFor()
ok(true, 'e inscribe un jugador aunque su equipo ya inició el primer partido')
ok(await pd.getByText(/Abierta: se cierra cuando el equipo inicie su segundo partido/).count() === 1, 'la ficha del equipo también lo indica')
await ctx.close()

// ---- 0 = nunca
await llamar('PUT', '/config', { ...(await llamar('GET', '/config', null, T)), fases: undefined, cierre_planilla_partido: 0 }, T)
;[ctx, pd] = await abrir(dT)
await pd.goto(BASE + '/mi-equipo'); await pd.getByText('Mi planilla').waitFor()
await pd.getByText('Abierta: no se cierra automáticamente.').waitFor({ timeout: 8000 }).catch(() => {})
ok(await pd.getByText('Abierta: no se cierra automáticamente.').count() === 1, 'con 0 dice "Abierta: no se cierra automáticamente."')
await ctx.close()

// ---- móvil
await llamar('PUT', '/config', { ...(await llamar('GET', '/config', null, T)), fases: undefined, cierre_planilla_partido: 2 }, T)
;[ctx, pa] = await abrir(T, 360)
await pa.goto(BASE + '/config'); await pa.getByText('La planilla se cierra al iniciar el partido n.º').waitFor()
const w = await pa.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
ok(w[0] <= w[1] + 1, `Ajustes en móvil 360 px: sin desborde (${w[0]}/${w[1]})`)
await ctx.close()
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

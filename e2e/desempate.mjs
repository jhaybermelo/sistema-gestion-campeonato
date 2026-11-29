// Desempate de la tabla (reglamento 3.4): criterio visible y sorteo registrado por el administrador.
import { chromium } from 'playwright-core'

const BASE = 'http://localhost:8001'
const API = 'http://127.0.0.1:8001/api'
const CLAVE = process.env.ADMIN_PASSWORD
const ok = (c, msg) => { console.log(c ? 'OK   ' : 'FALLA', msg); if (!c) process.exitCode = 1 }
const llamar = async (m, p, b, t) => {
  const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })
  if (!r.ok) throw new Error(m + ' ' + p + ' ' + r.status + ' ' + (await r.text()))
  return r.status === 204 ? null : r.json()
}
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const cat = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const eq = {}
for (const n of 'ABCDE') {
  eq[n] = await llamar('POST', '/equipos', { nombre: n, categoria_id: cat.id }, T)
  await llamar('POST', `/equipos/${eq[n].id}/jugadores`, { numero: 1, nombre: n + '1' }, T)
}
const jugar = async (a, b, ga, gb) => {
  const m = await llamar('POST', '/partidos', { local_id: eq[a].id, visitante_id: eq[b].id, fecha: '2026-12-01' }, T)
  await llamar('POST', `/partidos/${m.id}/iniciar`, null, T)
  const d = await llamar('GET', `/partidos/${m.id}`, null, T)
  for (let i = 0; i < ga; i++) await llamar('POST', `/partidos/${m.id}/eventos`, { tipo: 'gol', equipo_id: eq[a].id, pj_id: d.local.jugadores[0].id }, T)
  for (let i = 0; i < gb; i++) await llamar('POST', `/partidos/${m.id}/eventos`, { tipo: 'gol', equipo_id: eq[b].id, pj_id: d.visitante.jugadores[0].id }, T)
  await llamar('POST', `/partidos/${m.id}/pausar`, null, T); await llamar('POST', `/partidos/${m.id}/finalizar`, null, T)
}
await jugar('A', 'B', 1, 0); await jugar('B', 'C', 3, 0); await jugar('C', 'A', 1, 0); await jugar('D', 'E', 0, 0)
await llamar('POST', '/usuarios', { usuario: 'mesa', nombre: 'Mesa', rol: 'planillero', password: 'clave-mesa-1' }, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, ancho = 1280) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1000 }, isMobile: ancho < 600, hasTouch: ancho < 600 })
  await ctx.addInitScript((t) => localStorage.setItem('pitazo_token', t), token)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message)); return [ctx, p]
}
const nombres = async (p) => (await p.locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim().split(' ')[1])

let [ctx, pa] = await abrir(T)
await pa.goto(BASE + '/tabla')
await pa.getByText('Empate sin resolver (1 pts)').waitFor()
ok((await nombres(pa)).slice(0, 3).join('') === 'BAC', 'A, B y C empatan a 3: B, A, C por diferencia de goles (sin enfrentamiento directo al ser tres)')
ok((await pa.getByText('Desempate: Diferencia de goles').count()) === 2, 'la tabla muestra el criterio ("Desempate: Diferencia de goles")')
ok((await pa.getByText(/lanzamiento de moneda/).count()) === 1, 'D y E empatan en todo: aviso de sorteo por lanzamiento de moneda (son dos)')
await pa.screenshot({ path: 'ds-tabla.png', fullPage: true })
// registrar el sorteo: sale E primero, luego D
await pa.getByRole('button', { name: 'Bajar' }).first().click()
await pa.getByRole('button', { name: 'Guardar resultado del sorteo' }).click()
await pa.getByText('Sorteo registrado').waitFor()
await pa.waitForFunction(() => !document.body.innerText.includes('Empate sin resolver'))
const n2 = await nombres(pa)
ok(n2.join('') === 'BACED', `tras el sorteo la tabla queda ${n2.join('')}: E sobre D`)
ok((await pa.getByText('Desempate: Sorteo (moneda)').count()) === 1, 'se indica "Sorteo (moneda)"')
await ctx.close()

// el planillero ve la tabla pero no el sorteo (y con el empate ya resuelto no hay aviso)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa', password: 'clave-mesa-1' })).token
await llamar('DELETE', '/tabla/sorteo', null, T)
;[ctx, pa] = await abrir(TM)
await pa.goto(BASE + '/tabla')
await pa.getByText('Desempate: Diferencia de goles').first().waitFor()
ok((await pa.getByRole('button', { name: 'Guardar resultado del sorteo' }).count()) === 0, 'el planillero ve el criterio pero no el panel del sorteo')
await ctx.close()

// móvil
;[ctx, pa] = await abrir(T, 360)
await pa.goto(BASE + '/tabla'); await pa.getByText('Empate sin resolver').first().waitFor()
const w = await pa.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
ok(w[0] <= w[1] + 1, `móvil 360 px con el panel de sorteo: sin desborde (${w[0]}/${w[1]})`)
await pa.screenshot({ path: 'ds-movil.png', fullPage: true })
await ctx.close()
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

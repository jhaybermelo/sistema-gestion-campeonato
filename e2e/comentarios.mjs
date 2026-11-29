// Comentarios del juez → acta final; el delegado ve las actas y datos de los partidos finalizados de su categoría.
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
const libre = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const master = await llamar('POST', '/categorias', { nombre: 'Máster' }, T)
const mk = async (n, cat, extra = {}) => {
  const e = await llamar('POST', '/equipos', { nombre: n, categoria_id: cat.id, ...extra }, T)
  for (let i = 1; i <= 3; i++) await llamar('POST', `/equipos/${e.id}/jugadores`, { numero: i, nombre: `${n}${i}` }, T)
  return e
}
const A = await mk('Halcones', libre, { usuario_delegado: { usuario: 'del.hal', nombre: 'Del Halcones', password: 'clave-del-hal-1' } })
const B = await mk('Tigres', libre), C = await mk('Osos', libre)
const M1 = await mk('Veteranos', master), M2 = await mk('Leones', master)
await llamar('POST', '/usuarios', { usuario: 'mesa', nombre: 'Mesa', rol: 'planillero', password: 'clave-mesa-1' }, T)
const crear = async (a, b) => (await llamar('POST', '/partidos', { local_id: a.id, visitante_id: b.id, fecha: '2026-12-01' }, T))
const PBC = await crear(B, C), PM = await crear(M1, M2)
for (const m of [PM]) { await llamar('POST', `/partidos/${m.id}/iniciar`, null, T); await llamar('POST', `/partidos/${m.id}/pausar`, null, T); await llamar('POST', `/partidos/${m.id}/finalizar`, null, T) }
await llamar('POST', `/partidos/${PBC.id}/iniciar`, null, T)
const d = await llamar('GET', `/partidos/${PBC.id}`, null, T)
await llamar('POST', `/partidos/${PBC.id}/eventos`, { tipo: 'gol', equipo_id: B.id, pj_id: d.local.jugadores[0].id }, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, ancho = 1280) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1000 }, isMobile: ancho < 600, hasTouch: ancho < 600 })
  await ctx.addInitScript((t) => localStorage.setItem('pitazo_token', t), token)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message)); p.on('dialog', (x) => x.accept()); return [ctx, p]
}
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa', password: 'clave-mesa-1' })).token
const TD = (await llamar('POST', '/auth/login', { usuario: 'del.hal', password: 'clave-del-hal-1' })).token
const COMENT = 'Partido retrasado 10 min por lluvia.\nSe cambió el balón al minuto 12.'

// ============ 1) el juez (planillero) escribe sus comentarios durante el partido ============
let [ctx, pa] = await abrir(TM)
await pa.goto(BASE + `/partidos/${PBC.id}`)
await pa.getByText('Comentarios del juez').first().waitFor()
const guardar = pa.getByRole('button', { name: 'Guardar comentarios' })
ok(await guardar.isDisabled(), 'el botón "Guardar comentarios" está desactivado mientras no haya cambios')
await pa.getByPlaceholder(/Incidencias, observaciones/).fill(COMENT)
ok(await guardar.isEnabled(), 'al escribir se activa')
await guardar.click()
await pa.getByText('Comentarios guardados').waitFor()
ok((await llamar('GET', `/partidos/${PBC.id}`, null, T)).comentarios === COMENT, 'los comentarios quedaron guardados en el servidor')
await pa.reload()
await pa.getByPlaceholder(/Incidencias, observaciones/).waitFor()
ok((await pa.getByPlaceholder(/Incidencias, observaciones/).inputValue()) === COMENT, 'al recargar la página siguen ahí')
await pa.screenshot({ path: 'co-partido.png', fullPage: true })

// ============ 2) sin señal: se guardan en el teléfono y se envían al volver ============
await ctx.setOffline(true)
await pa.getByPlaceholder(/Incidencias, observaciones/).fill(COMENT + '\nAmarilla al #1 por protestar (sin señal).')
await guardar.click()
await pa.getByText('Comentarios guardados en el teléfono').waitFor({ timeout: 15000 })
ok(true, 'sin señal: "Comentarios guardados en el teléfono: se enviarán al volver la señal"')
await ctx.setOffline(false)
await pa.waitForFunction(() => !document.body.innerText.includes('Sin conexión'), null, { timeout: 20000 })
await pa.waitForTimeout(1000)
ok(/sin señal/.test((await llamar('GET', `/partidos/${PBC.id}`, null, T)).comentarios), 'al volver la señal se enviaron al servidor')
await ctx.close()

// ============ 3) finalizar y ver el acta (administrador) ============
await llamar('POST', `/partidos/${PBC.id}/pausar`, null, T); await llamar('POST', `/partidos/${PBC.id}/finalizar`, null, T)
;[ctx, pa] = await abrir(T)
await pa.goto(BASE + `/partidos/${PBC.id}/acta`)
await pa.getByText('Comentarios del juez').waitFor()
const acta = (await pa.locator('body').innerText()).replace(/\s+/g, ' ')
ok(/Partido retrasado 10 min por lluvia\. Se cambió el balón al minuto 12\. Amarilla al #1 por protestar \(sin señal\)\./.test(acta), 'el acta final trae los comentarios del juez')
await pa.screenshot({ path: 'co-acta.png', fullPage: true })
await pa.goto(BASE + `/partidos/${PM.id}/acta`)
await pa.getByText('Comentarios del juez').waitFor()
ok((await pa.getByLabel('Sin comentarios').count()) === 1, 'sin comentarios: el acta deja renglones en blanco para escribirlos a mano')
await ctx.close()

// ============ 4) el delegado: lista de finalizados, acta y datos de su categoría ============
;[ctx, pa] = await abrir(TD)
await pa.goto(BASE + '/partidos')
await pa.getByText(/Finalizados de mi categoría/).waitFor()
const listado = (await pa.locator('main').innerText()).replace(/\s+/g, ' ')
ok(/Tigres/.test(listado) && /Osos/.test(listado) && !/Veteranos/.test(listado), 've los partidos finalizados de su categoría (Tigres–Osos) y no los de otra (Veteranos–Leones)')
const enlace = pa.getByRole('link', { name: /Acta/ }).first()
ok((await enlace.count()) === 1, 'cada finalizado tiene el acceso "Acta"')
const [nueva] = await Promise.all([ctx.waitForEvent('page'), enlace.click()])
await nueva.getByText('Comentarios del juez').waitFor()
const actaD = (await nueva.locator('body').innerText()).replace(/\s+/g, ' ')
ok(/Partido retrasado 10 min por lluvia/.test(actaD) && /Tigres/.test(actaD) && /Osos/.test(actaD), 'el delegado abre el acta con los comentarios del juez y los datos del partido')
ok(/Tigres 1 - 0 Osos/.test(actaD) && /Tigres1/.test(actaD), 'incluye el marcador y las planillas')
await nueva.close()
// partido de otra categoría: no se puede abrir
await pa.goto(BASE + `/partidos/${PM.id}/acta`)
await pa.getByText(/No se pudo abrir el acta/).waitFor()
ok(true, 'el acta de OTRA categoría no se abre ("No se pudo abrir el acta")')
// en vivo (no finalizado) el delegado no ve los comentarios: se verifica con un partido nuevo en juego
await ctx.close()

// ============ 5) móvil ============
for (const ruta of [`/partidos/${PBC.id}`, `/partidos/${PBC.id}/acta`]) {
  const [c, p] = await abrir(T, 360)
  await p.goto(BASE + ruta); await p.getByText('Comentarios del juez').first().waitFor(); await p.waitForTimeout(500)
  const w = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  ok(w[0] <= w[1] + 1, `móvil 360 px ${ruta.includes('acta') ? 'acta' : 'partido'}: sin desborde (${w[0]}/${w[1]})`)
  await c.close()
}
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

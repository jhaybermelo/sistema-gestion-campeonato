// Número de juego: no se inscribe con el jugador; se carga en la planilla de cada partido antes de iniciar.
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
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const cat = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const L = await llamar('POST', '/equipos', { nombre: 'Halcones', categoria_id: cat.id, usuario_delegado: { usuario: 'del.hal', nombre: 'Del Halcones', password: 'clave-del-hal-1' } }, T)
const V = await llamar('POST', '/equipos', { nombre: 'Tigres', categoria_id: cat.id }, T)
for (const n of ['Ana', 'Beto']) await llamar('POST', `/equipos/${L.id}/jugadores`, { nombre: n }, T)
for (const n of ['Vic', 'Val']) await llamar('POST', `/equipos/${V.id}/jugadores`, { nombre: n }, T)
await llamar('POST', '/usuarios', { usuario: 'mesa', nombre: 'Mesa', rol: 'planillero', password: 'clave-mesa-1' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa', password: 'clave-mesa-1' })).token
const TD = (await llamar('POST', '/auth/login', { usuario: 'del.hal', password: 'clave-del-hal-1' })).token
const P = await llamar('POST', '/partidos', { local_id: L.id, visitante_id: V.id, fecha: '2026-12-01' }, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, ancho = 1280) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1000 }, isMobile: ancho < 600, hasTouch: ancho < 600 })
  await ctx.addInitScript((t) => { if (!localStorage.getItem('pitazo_token')) localStorage.setItem('pitazo_token', t) }, token)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message)); p.on('dialog', (x) => x.accept()); return [ctx, p]
}

// ============ 1) la inscripción (delegado) no pide número ============
let [ctx, pd] = await abrir(TD)
await pd.goto(BASE + '/mi-equipo')
await pd.getByRole('link', { name: /Inscribir/ }).click()
await pd.getByText('Nombre del jugador').waitFor()
ok((await pd.getByText('N°', { exact: true }).count()) === 0, 'el formulario de inscripción no tiene campo de número')
await pd.locator('#jug-nombre').fill('Caro')
await pd.getByRole('button', { name: /Agregar|Inscribir/ }).first().click()
await pd.getByText('Caro').first().waitFor()
ok((await llamar('GET', `/equipos/${L.id}`, null, T)).jugadores.some((j) => j.nombre === 'Caro' && j.numero === null), 'el jugador queda inscrito solo con su nombre')
await ctx.close()

// ============ 2) el planillero carga los números del partido ============
;[ctx, pd] = await abrir(TM)
await pd.goto(BASE + `/partidos/${P.id}`)
const iniciar = pd.getByRole('button', { name: /Iniciar partido/ })
await iniciar.waitFor()
const campos = pd.getByLabel('Número de juego')
await campos.first().waitFor()
ok((await campos.count()) === 5, 'cada jugador convocado muestra su recuadro de número de juego (3 + 2)')
ok(await iniciar.isDisabled(), 'sin números, "Iniciar partido" está desactivado')
ok((await pd.getByText(/Falta el número de juego de 5 jugadores/).count()) === 1, 'y avisa cuántos números faltan')
await pd.screenshot({ path: 'nu-sin.png', fullPage: true })
// Halcones: Ana, Beto, Caro (orden alfabético, sin números); Tigres: Val, Vic
const poner = async (i, n) => { await campos.nth(i).fill(String(n)); await campos.nth(i).press('Enter'); await esperar(350) }
await poner(0, 7)
await poner(1, 7) // repetido en el mismo equipo
await pd.getByText(/ya lo tiene Ana/).waitFor()
ok(true, 'repetir un número en el equipo se rechaza: "El número 7 ya lo tiene Ana"')
await pd.reload(); await campos.first().waitFor()
ok((await campos.nth(0).inputValue()) === '7' && (await campos.nth(1).inputValue()) === '', 'Ana quedó con el 7 y Beto sigue sin número')
await poner(1, 10); await poner(2, 3)
await poner(3, 7) // el 7 se puede repetir en el equipo rival
await poner(4, 9)
await pd.waitForFunction(() => !document.body.innerText.includes('Falta el número de juego'))
ok(await iniciar.isEnabled(), 'con todos numerados se activa "Iniciar partido"')
const d0 = await llamar('GET', `/partidos/${P.id}`, null, T)
ok(d0.local.jugadores.map((j) => j.numero).sort().join() === '10,3,7' && d0.visitante.jugadores.map((j) => j.numero).sort().join() === '7,9', 'el servidor guardó los números (Halcones 3, 7, 10 · Tigres 7, 9)')
// sin señal: un cambio de número se guarda y se envía al volver
await ctx.setOffline(true)
await campos.nth(2).fill('4'); await campos.nth(2).press('Enter')
await pd.getByText('Sin conexión.').waitFor({ timeout: 15000 })
ok(true, 'sin señal también se puede cambiar un número (queda pendiente de enviar)')
await ctx.setOffline(false)
await pd.waitForFunction(() => !document.body.innerText.includes('Sin conexión'), null, { timeout: 25000 })
await esperar(800)
ok((await llamar('GET', `/partidos/${P.id}`, null, T)).local.jugadores.some((j) => j.numero === 4), 'al volver la señal el número 4 llegó al servidor')

// ============ 3) se juega: gol con el número de juego ============
await iniciar.click()
await pd.getByRole('button', { name: /Parar/ }).waitFor()
await pd.getByTitle('Gol', { exact: true }).first().click()
await pd.waitForFunction(() => /1-0/.test(document.querySelector('.tabular-nums').innerText.replace(/\s+/g, '')))
await pd.getByText(/#3 Caro/).first().waitFor()
ok(true, 'el evento sale como "#3 Caro", con el número de juego del partido')
ok((await pd.getByLabel('Número de juego').count()) === 0, 'en juego los números ya no se editan en línea')
await llamar('POST', `/partidos/${P.id}/pausar`, null, T); await llamar('POST', `/partidos/${P.id}/finalizar`, null, T)
await ctx.close()

// ============ 4) acta ============
;[ctx, pd] = await abrir(T)
await pd.goto(BASE + `/partidos/${P.id}/acta`)
await pd.getByText('Acta de juego').waitFor()
const celdas = (await pd.locator('table').first().locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
ok(celdas.some((t) => /^3 Caro/.test(t)) && celdas.some((t) => /^4 Beto/.test(t)) && celdas.some((t) => /^7 Ana/.test(t)), 'el acta lista a cada jugador con el número que llevó en ese partido')
await ctx.close()

// ============ 5) el siguiente partido: números de nuevo ============
const Q = await llamar('POST', '/partidos', { local_id: L.id, visitante_id: V.id, fecha: '2026-12-08' }, T)
;[ctx, pd] = await abrir(TM)
await pd.goto(BASE + `/partidos/${Q.id}`)
await pd.getByLabel('Número de juego').first().waitFor()
const vacios = await pd.getByLabel('Número de juego').evaluateAll((els) => els.filter((e) => e.value === '').length)
ok(vacios === 5, 'en el siguiente partido los números empiezan vacíos: se cargan en cada planilla')
await ctx.close()

// ============ 6) móvil ============
;[ctx, pd] = await abrir(TM, 360)
await pd.goto(BASE + `/partidos/${Q.id}`)
await pd.getByLabel('Número de juego').first().waitFor()
const w = await pd.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
ok(w[0] <= w[1] + 1, `móvil 360 px con los recuadros de número: sin desborde (${w[0]}/${w[1]})`)
await pd.screenshot({ path: 'nu-movil.png', fullPage: true })
await ctx.close()
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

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

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, ancho = 1280) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1100 }, isMobile: ancho < 600, hasTouch: ancho < 600, deviceScaleFactor: ancho < 600 ? 2 : 1 })
  await ctx.addInitScript((t) => localStorage.setItem('pitazo_token', t), token)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message)); return [ctx, p]
}

// ================= 1) crear la categoría con 3 grupos, desde la pantalla =================
let [ctx, pa] = await abrir(T)
await pa.goto(BASE + '/categorias')
await pa.getByPlaceholder(/Máster, Libre/).fill('Libre')
const campoGrupos = pa.getByText('Número de grupos').locator('xpath=..').locator('input')
ok((await campoGrupos.inputValue()) === '1' && await pa.getByText(/1 = sin grupos: una sola tabla/).count() === 1, 'por defecto 1 grupo ("sin grupos: una sola tabla")')
await campoGrupos.fill('3')
await pa.getByText(/Habrá 3 grupos/).waitFor()
ok(await pa.getByText('Grupo A, Grupo B, Grupo C').count() === 1, 'al escribir 3 explica: Grupo A, Grupo B, Grupo C, cada uno con su tabla')
await pa.getByRole('button', { name: /Crear categoría/ }).click()
await pa.getByText('Categoría creada').waitFor()
await pa.waitForFunction(() => /3 grupos \(A, B, C\)/.test(document.querySelector('main').innerText.replace(/\s+/g, ' ')), null, { timeout: 8000 }).catch(() => {})
const textoLista = (await pa.locator('main').innerText()).replace(/\s+/g, ' ')
ok(/3 grupos \(A, B, C\)/.test(textoLista), 'la lista muestra "3 grupos (A, B, C)"')
const cat = (await llamar('GET', '/categorias', null, T))[0]

// ================= 2) crear equipos eligiendo grupo =================
await pa.goto(BASE + '/equipos')
await pa.getByPlaceholder('Nombre del equipo').fill('Halcones')
await pa.locator('form select').first().selectOption({ label: 'Libre · 3 grupos' })
await pa.getByText('Grupo', { exact: true }).first().waitFor()
const crear = pa.getByRole('button', { name: /Registrar equipo/ })
ok(await crear.isDisabled(), 'con una categoría de 3 grupos, el equipo no se puede crear sin elegir grupo')
await pa.locator('form select').nth(1).selectOption({ label: 'Grupo B' })
ok(await crear.isEnabled(), 'al elegir el grupo se habilita el botón')
await crear.click()
await pa.getByText('Equipo creado').waitFor()
await pa.getByText('Libre · Grupo B').first().waitFor({ timeout: 6000 }).catch(() => {})
ok(await pa.getByText('Libre · Grupo B').count() > 0, 'la ficha del equipo muestra "Libre · Grupo B"')
await pa.screenshot({ path: 'gr-equipo.png' })
const halcones = (await llamar('GET', '/equipos', null, T)).find((e) => e.nombre === 'Halcones')
ok(halcones.grupo === 'B', 'el equipo quedó en el Grupo B')
for (let i = 1; i <= 3; i++) await llamar('POST', `/equipos/${halcones.id}/jugadores`, { numero: i, nombre: `Halcones-${i}` }, T)
await ctx.close()

// ================= datos del torneo (por API) =================
const mk = async (n, g, extra = {}) => {
  const e = await llamar('POST', '/equipos', { nombre: n, categoria_id: cat.id, grupo: g, ...extra }, T)
  for (let i = 1; i <= 3; i++) await llamar('POST', `/equipos/${e.id}/jugadores`, { numero: i, nombre: `${n}-${i}` }, T)
  return e
}
const A1 = await mk('A1', 'A', { usuario_delegado: { usuario: 'del.a1', nombre: 'Delegado A1', password: 'clave-del-a1-1' } })
const A2 = await mk('A2', 'A'), A3 = await mk('A3', 'A')
const B2 = await mk('B2', 'B'); const C1 = await mk('C1', 'C'), C2 = await mk('C2', 'C')
const jugar = async (l, v, gl, gv, fase = 'grupos') => {
  const m = await llamar('POST', '/partidos', { local_id: l.id, visitante_id: v.id, fecha: '2026-12-01', fase }, T)
  await llamar('POST', `/partidos/${m.id}/iniciar`, null, T)
  const d = await llamar('GET', `/partidos/${m.id}`, null, T)
  for (let i = 0; i < gl; i++) await llamar('POST', `/partidos/${m.id}/eventos`, { tipo: 'gol', equipo_id: l.id, pj_id: d.local.jugadores[0].id }, T)
  for (let i = 0; i < gv; i++) await llamar('POST', `/partidos/${m.id}/eventos`, { tipo: 'gol', equipo_id: v.id, pj_id: d.visitante.jugadores[0].id }, T)
  await llamar('POST', `/partidos/${m.id}/pausar`, null, T); await llamar('POST', `/partidos/${m.id}/finalizar`, null, T)
}
await jugar(A1, A2, 2, 0); await jugar(A1, A3, 1, 1); await jugar(A2, A3, 3, 0)   // A: A1 4 pts, A2 3, A3 1
await jugar(halcones, B2, 1, 0)                                                  // B: Halcones 3, B2 0
await jugar(A1, halcones, 5, 0, 'octavos')                                       // cruce: no suma en las tablas

// ================= 3) crear partido: el rival sale del mismo grupo =================
;[ctx, pa] = await abrir(T)
await pa.goto(BASE + '/partidos')
await pa.getByRole('button', { name: /Nuevo partido/ }).click()
await pa.locator('.fixed select').first().waitFor()
const sel = pa.locator('.fixed select')
await sel.nth(0).selectOption({ label: 'A1 — Libre · Grupo A' })
const opcionesVisit = async () => (await sel.nth(1).locator('option').allInnerTexts()).join(' | ')
let ov = await opcionesVisit()
ok(!/C1|B2|Halcones/.test(ov), `fase de grupos: el rival solo puede ser del Grupo A, sin rivales ya enfrentados (${ov.replace(/ — Libre/g, '')})`)
ok(await pa.getByText('Fase de grupos: solo rivales del Grupo A con los que aún no ha jugado.').count() === 1, 'y la pantalla lo explica')
const selFase = sel.nth(2)
await selFase.selectOption({ label: 'Octavos de final' })
ov = await opcionesVisit()
ok(/C1/.test(ov) && /B2/.test(ov) && /Halcones/.test(ov), 'en octavos se pueden elegir equipos de otros grupos (cruces)')
await pa.screenshot({ path: 'gr-partido.png' })
await ctx.close()

// ================= 4) tabla: una por grupo =================
;[ctx, pa] = await abrir(T)
await pa.goto(BASE + '/tabla')
await pa.getByRole('heading', { name: 'Grupo A' }).waitFor()
const titulos = await pa.getByRole('heading', { level: 3 }).allInnerTexts()
ok(['Grupo A', 'Grupo B', 'Grupo C'].every((g) => titulos.some((t) => t.includes(g))), `la tabla muestra una tabla por grupo (${titulos.map((t) => t.replace(/\s+/g, ' ')).join(' / ')})`)
const tablas = pa.locator('table')
ok((await tablas.count()) === 3, 'hay 3 tablas')
const filasA = await tablas.nth(0).locator('tbody tr').allInnerTexts()
const norm = (s) => s.replace(/\s+/g, ' ').trim()
ok(norm(filasA[0]).startsWith('1 A1') && norm(filasA[1]).startsWith('2 A2') && norm(filasA[2]).startsWith('3 A3'), `Grupo A ordenado: ${filasA.map(norm).join(' || ')}`)
ok(/A1.*\b4$/.test(norm(filasA[0])), 'A1 tiene 4 puntos: el 5-0 de octavos no suma')
const filasB = await tablas.nth(1).locator('tbody tr').allInnerTexts()
ok(norm(filasB[0]).startsWith('1 Halcones') && /3$/.test(norm(filasB[0])), 'Grupo B: Halcones 1.º con 3 puntos (las posiciones empiezan en 1 en cada grupo)')
ok(await pa.getByText(/Solo cuentan los partidos finalizados de la fase de grupos, dentro de cada grupo/).count() === 1, 'la nota aclara que solo cuenta la fase de grupos')
await pa.screenshot({ path: 'gr-tabla.png', fullPage: true })
// filtrar por categoría con selector
await pa.locator('select').selectOption({ label: 'Libre (3 grupos)' })
await pa.getByRole('heading', { name: 'Grupo C' }).waitFor()
ok(true, 'el selector de categoría ofrece "Libre (3 grupos)"')

// ================= 5) goleador general de la categoría =================
await pa.goto(BASE + '/estadisticas')
await pa.locator('main').getByText('Goleadores').first().waitFor()
await pa.waitForTimeout(700)
const g = await pa.locator('main').innerText()
ok(/A1-1/.test(g) && /Halcones-1/.test(g), 'el goleador es general: aparecen jugadores del Grupo A (A1-1) y del Grupo B (Halcones-1) en la misma lista')
await ctx.close()

// ================= 6) el delegado ve su posición DENTRO de su grupo =================
const dT = (await llamar('POST', '/auth/login', { usuario: 'del.a1', password: 'clave-del-a1-1' })).token
;[ctx, pa] = await abrir(dT)
await pa.goto(BASE + '/mi-equipo')
await pa.getByText('Posición en la tabla').waitFor()
await pa.getByText(/1º/).first().waitFor()
const mi = await pa.locator('main').innerText()
ok(/1º\s*de 3\s*·\s*Grupo A/.test(mi), 'Mi equipo: "1º de 3 · Grupo A" (posición entre los 3 equipos de su grupo, no de los 6 de la categoría)')
ok(/Libre\s*·\s*Grupo A/.test(mi), 'y el equipo se identifica como "Libre · Grupo A"')
await ctx.close()

// ================= 7) móvil =================
for (const ruta of ['/tabla', '/categorias', '/equipos']) {
  const [c2, p2] = await abrir(T, 360)
  await p2.goto(BASE + ruta); await p2.waitForTimeout(900)
  const w = await p2.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  ok(w[0] <= w[1] + 1, `móvil 360 px ${ruta}: sin desborde (${w[0]}/${w[1]})`)
  if (ruta === '/tabla') await p2.screenshot({ path: 'gr-tabla-movil.png', fullPage: true })
  await c2.close()
}
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

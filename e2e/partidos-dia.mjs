// Partidos: filtro por día para ver quién juega una fecha dada.
import { chromium } from 'playwright-core'
import fs from 'node:fs'

const BASE = 'http://localhost:8001'
const API = 'http://127.0.0.1:8001/api'
const CLAVE = process.env.ADMIN_PASSWORD
const OUT = 'shots'
fs.mkdirSync(OUT, { recursive: true })
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => {
  const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })
  if (!r.ok) throw new Error(m + ' ' + p + ' ' + r.status + ' ' + (await r.text()))
  return r.status === 204 ? null : r.json()
}

const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const cat = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const eq = {}
for (const n of ['Alfa', 'Beta', 'Gama', 'Delta', 'Épsilon', 'Zeta']) eq[n] = await llamar('POST', '/equipos', { nombre: n, categoria_id: cat.id }, T)
const crear = (l, v, fecha, hora) => llamar('POST', '/partidos', { local_id: eq[l].id, visitante_id: eq[v].id, fecha, hora, fase: 'grupos' }, T)
await crear('Alfa', 'Beta', '2026-12-03', '18:00')
await crear('Gama', 'Delta', '2026-12-03', '19:00')
await crear('Épsilon', 'Zeta', '2026-12-04', '18:00')
const viejo = await crear('Alfa', 'Gama', '2026-11-29', '20:00')
await llamar('POST', `/partidos/${viejo.id}/iniciar`, null, T)
await llamar('POST', `/partidos/${viejo.id}/finalizar`, null, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
for (const [ancho, alto] of [[1280, 900], [390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 600, hasTouch: ancho < 600, deviceScaleFactor: ancho < 600 ? 2 : 1 })
  await ctx.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), T)
  const p = await ctx.newPage()
  const tarjetas = async () => (await p.locator('main').innerText()).match(/\w+ vs \w+|[\wÉé]+\s*vs\s*[\wÉé]+/g)?.length ?? 0
  await p.goto(BASE + '/partidos')
  const filtro = p.getByRole('group', { name: 'Filtrar por día' })
  await filtro.waitFor()
  const botones = await filtro.getByRole('button').allInnerTexts()
  ok(botones.length === 2 && /Todos/.test(botones[0]) && /Elegir día/.test(botones[1]), `${ancho}px: solo «Todos» y el botón del calendario (${botones.map((b) => b.trim()).join(' | ')})`)
  await filtro.getByRole('button', { name: /Elegir día/ }).click()
  const cal = p.getByRole('dialog', { name: 'Calendario de partidos' })
  await cal.waitFor()
  ok(await cal.getByRole('button', { name: '3 de diciembre, 2 partidos' }).count() === 1 && await cal.getByRole('button', { name: '4 de diciembre, 1 partido' }).count() === 1, 'el calendario marca los días con partidos y cuántos hay')
  await p.screenshot({ path: `${OUT}/partidos-calendario-${ancho}.png` })
  const caja = await cal.boundingBox()
  ok(caja.x >= 0 && caja.x + caja.width <= ancho, 'el calendario cabe en la pantalla')
  await cal.getByRole('button', { name: '3 de diciembre, 2 partidos' }).click()
  await p.getByText('JUEVES 3 DE DICIEMBRE DE 2026: 2 partidos').waitFor()
  ok(await cal.count() === 0, 'al elegir el día el calendario se cierra')
  const txt = await p.locator('main').innerText()
  ok(/Alfa/.test(txt) && /Delta/.test(txt) && !/Zeta/.test(txt), 'el jueves muestra solo Alfa–Beta y Gama–Delta')
  ok(p.url().includes('dia=2026-12-03'), 'el día queda en la dirección')
  await p.screenshot({ path: `${OUT}/partidos-dia-${ancho}.png` })
  await filtro.getByRole('button', { name: /jue/i }).click()
  await p.getByRole('button', { name: 'Mes anterior' }).click()
  await p.getByRole('button', { name: '29 de noviembre, 1 partido' }).click()
  await p.getByText('DOMINGO 29 DE NOVIEMBRE DE 2026: 1 partido').waitFor()
  ok(/Finalizados \(1\)/i.test(await p.locator('main').innerText()), 'navegando al mes anterior se ven también días pasados con su resultado')
  await filtro.getByRole('button', { name: /dom/i }).click()
  await p.getByRole('button', { name: 'Mes siguiente' }).click()
  await p.getByRole('button', { name: '25 de diciembre' }).click()
  await p.getByText('no hay partidos este día.').waitFor()
  ok(true, 'un día sin partidos lo dice')
  await filtro.getByRole('button', { name: 'Todos' }).click()
  await p.getByText(/DE 2026:/).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
  const todo = await p.locator('main').innerText()
  ok(!todo.includes('DE 2026:') && /Zeta/.test(todo) && /Delta/.test(todo) && !p.url().includes('dia='), '«Todos» quita el filtro')
  const w = await p.evaluate(() => document.documentElement.scrollWidth)
  ok(w <= ancho, `sin desborde horizontal (${w}px)`)
  await ctx.close()
}
await browser.close()
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK')
process.exit(fallas ? 1 : 0)

// Menú: hamburguesa en móvil y grupos con submenú en escritorio, según el rol.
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

const token = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const abrir = async (t, ancho, alto = 900) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 600, hasTouch: ancho < 600, deviceScaleFactor: ancho < 600 ? 2 : 1 })
  await ctx.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), t)
  return [ctx, await ctx.newPage()]
}

// ---- escritorio
{
  const [c, p] = await abrir(token, 1280)
  await p.goto(BASE + '/partidos')
  await p.getByRole('button', { name: /Administración/ }).waitFor()
  ok(await p.getByRole('link', { name: 'Usuarios' }).count() === 0, 'escritorio: el submenú Administración arranca cerrado')
  await p.getByRole('button', { name: /Administración/ }).click()
  await p.screenshot({ path: `${OUT}/menu-escritorio-admin.png` })
  await p.getByRole('menuitem', { name: 'Usuarios' }).click()
  await p.waitForURL('**/usuarios'); await p.waitForTimeout(200)
  ok(await p.getByRole('menuitem', { name: 'Usuarios' }).count() === 0, 'al elegir una opción navega y el submenú se cierra')
  const cls = await p.getByRole('button', { name: /Administración/ }).getAttribute('class')
  ok(cls.includes('bg-emerald-500'), 'el grupo de la página activa queda resaltado')
  await p.getByRole('button', { name: /Estadísticas/ }).click()
  await p.mouse.click(640, 600)
  ok(await p.getByRole('menuitem', { name: 'Tabla' }).count() === 0, 'clic fuera cierra el submenú')
  await c.close()
}

// ---- móvil
{
  const [c, p] = await abrir(token, 390, 844)
  await p.goto(BASE + '/partidos')
  await p.getByRole('button', { name: 'Abrir menú' }).waitFor()
  ok(await p.getByRole('button', { name: /Administración/ }).count() === 0, 'móvil: no se ve el menú de escritorio')
  await p.screenshot({ path: `${OUT}/menu-movil-cerrado.png` })
  await p.getByRole('button', { name: 'Abrir menú' }).click()
  await p.getByRole('link', { name: 'Ajustes' }).waitFor()
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${OUT}/menu-movil-abierto.png` })
  await p.getByRole('link', { name: 'Tabla' }).click()
  await p.waitForURL('**/tabla')
  await p.waitForTimeout(300)
  ok(await p.getByRole('link', { name: 'Ajustes' }).count() === 0, 'al elegir una opción navega y el panel se cierra')
  const ancho = await p.evaluate(() => document.documentElement.scrollWidth)
  ok(ancho <= 390, `sin desborde horizontal (${ancho}px)`)
  await c.close()
}

// ---- delegado: Administración tiene solo "Equipos" → aparece suelto
{
  const cat = await llamar('POST', '/categorias', { nombre: 'MenuCat' }, token)
  const eq = await llamar('POST', '/equipos', { nombre: 'MenuEq', categoria_id: cat.id }, token)
  await llamar('POST', '/usuarios', { usuario: 'del.menu', nombre: 'Delegado Menú', password: 'clave-del-menu', rol: 'delegado', equipo_ids: [eq.id] }, token)
  const td = (await llamar('POST', '/auth/login', { usuario: 'del.menu', password: 'clave-del-menu' })).token
  const [c, p] = await abrir(td, 1280)
  await p.goto(BASE + '/mi-equipo')
  await p.getByRole('link', { name: 'Equipos' }).waitFor()
  ok(await p.getByRole('button', { name: /Administración/ }).count() === 0, 'delegado: sin grupo Administración, "Equipos" va suelto')
  await p.screenshot({ path: `${OUT}/menu-escritorio-delegado.png` })
  await c.close()
}

await browser.close()
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK')
process.exit(fallas ? 1 : 0)

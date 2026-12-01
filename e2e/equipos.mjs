// Equipos: filtro (texto, categoría, grupo) y, en móvil, ficha del equipo en pantalla propia con «← Equipos» y botón atrás.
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
const libre = await llamar('POST', '/categorias', { nombre: 'Libre' }, token)
const master = await llamar('POST', '/categorias', { nombre: 'Máster', num_grupos: 2 }, token)
const nombresLibre = ['Halcones', 'Tigres', 'Cóndores', 'Leones', 'Pumas', 'Águilas', 'Lobos', 'Toros']
for (const n of nombresLibre) await llamar('POST', '/equipos', { nombre: n, categoria_id: libre.id }, token)
for (const [n, g] of [['Veteranos Unidos', 'A'], ['Amigos FC', 'A'], ['Real Barrio', 'B'], ['Atlético Sur', 'B']]) await llamar('POST', '/equipos', { nombre: n, categoria_id: master.id, grupo: g }, token)
const leones = (await llamar('GET', '/equipos', null, token)).find((e) => e.nombre === 'Leones')

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const abrir = async (ancho, alto) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 600, hasTouch: ancho < 600, deviceScaleFactor: ancho < 600 ? 2 : 1 })
  await ctx.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), token)
  return [ctx, await ctx.newPage()]
}
const nombresVisibles = (p) => p.locator('.card button span.font-medium').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => e.textContent))

// ---- filtro (escritorio)
{
  const [c, p] = await abrir(1280, 900)
  await p.goto(BASE + '/equipos')
  await p.getByPlaceholder('Buscar equipo…').waitFor()
  await p.getByPlaceholder('Buscar equipo…').fill('condor')
  ok(JSON.stringify(await nombresVisibles(p)) === '["Cóndores"]', 'buscar «condor» (sin tilde) encuentra «Cóndores»')
  ok(await p.getByText('Equipos (1 de 12)').count() === 1, 'el título muestra «1 de 12»')
  await p.getByPlaceholder('Buscar equipo…').fill('')
  await p.getByLabel('Filtrar por categoría').selectOption({ label: 'Máster' })
  ok((await nombresVisibles(p)).length === 4, 'filtro por categoría Máster: 4 equipos')
  await p.getByLabel('Filtrar por grupo').selectOption('B')
  const b = await nombresVisibles(p)
  ok(b.length === 2 && b.includes('Real Barrio') && b.includes('Atlético Sur'), `filtro por grupo B: ${b.join(', ')}`)
  await p.getByPlaceholder('Buscar equipo…').fill('zzz')
  await p.getByText('Ningún equipo coincide con el filtro.').waitFor()
  await p.getByRole('button', { name: 'Quitar filtros' }).click()
  ok((await nombresVisibles(p)).length === 12, '«Quitar filtros» vuelve a mostrar los 12')
  await p.getByRole('button', { name: /Leones/ }).click()
  await p.getByRole('heading', { name: 'Leones' }).waitFor()
  ok(await p.getByPlaceholder('Buscar equipo…').isVisible(), 'escritorio: la lista sigue visible junto a la ficha')
  await p.screenshot({ path: `${OUT}/equipos-escritorio.png` })
  await c.close()
}

// ---- móvil: lista → ficha → volver
{
  const [c, p] = await abrir(390, 844)
  await p.goto(BASE + '/equipos')
  await p.getByPlaceholder('Buscar equipo…').waitFor()
  ok(!(await p.getByPlaceholder('Nombre del equipo').isVisible()), 'móvil: el formulario «Nuevo equipo» arranca plegado')
  ok(await p.getByText('Selecciona un equipo').isHidden(), 'móvil: sin el recuadro vacío «Selecciona un equipo»')
  await p.screenshot({ path: `${OUT}/equipos-movil-lista.png` })
  await p.getByPlaceholder('Buscar equipo…').fill('leo')
  await p.getByRole('button', { name: /Leones/ }).click()
  await p.getByRole('heading', { name: 'Leones' }).waitFor()
  const top = await p.locator('#jug-nombre').evaluate((e) => e.getBoundingClientRect().top)
  ok(top < 844, `móvil: el formulario para inscribir jugadores se ve sin desplazarse (y=${Math.round(top)})`)
  ok(!(await p.getByPlaceholder('Buscar equipo…').isVisible()), 'móvil: con un equipo elegido la lista se oculta')
  ok(p.url().includes('equipo=' + leones.id), 'el equipo elegido queda en la dirección')
  await p.screenshot({ path: `${OUT}/equipos-movil-ficha.png` })
  await p.getByRole('button', { name: 'Equipos', exact: true }).click()
  await p.getByPlaceholder('Buscar equipo…').waitFor()
  ok(await p.getByPlaceholder('Buscar equipo…').inputValue() === 'leo', '«← Equipos» vuelve a la lista conservando la búsqueda')
  await p.getByRole('button', { name: /Leones/ }).click()
  await p.getByRole('heading', { name: 'Leones' }).waitFor()
  await p.goBack()
  await p.getByPlaceholder('Buscar equipo…').waitFor()
  ok(true, 'el botón atrás del navegador vuelve a la lista')
  await p.getByRole('button', { name: /Nuevo equipo/ }).click()
  ok(await p.getByPlaceholder('Nombre del equipo').isVisible(), 'tocar «Nuevo equipo» despliega el formulario')
  const ancho = await p.evaluate(() => document.documentElement.scrollWidth)
  ok(ancho <= 390, `sin desborde horizontal (${ancho}px)`)
  await c.close()
}

await browser.close()
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK')
process.exit(fallas ? 1 : 0)

// Programación por día (formato HORA · EQUIPO · Vs · EQUIPO · RAMA · CATEG. · GRUPO) con el encabezado definido en Ajustes.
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
const libre = await llamar('POST', '/categorias', { nombre: 'Libre', num_grupos: 2 }, T)
const fem = await llamar('POST', '/categorias', { nombre: 'Femenino Libre', rama: 'femenina' }, T)
const eq = {}
for (const [n, c, g] of [['Alfa', libre, 'B'], ['Cascajo', libre, 'B'], ['Con Goles La Loka', libre, 'A'], ['Los Joes', libre, 'A'], ['San Andrés', fem, null], ['Nazareth', fem, null]])
  eq[n] = await llamar('POST', '/equipos', { nombre: n, categoria_id: c.id, grupo: g }, T)
const crear = (l, v, fecha, hora) => llamar('POST', '/partidos', { local_id: eq[l].id, visitante_id: eq[v].id, fecha, hora, fase: 'grupos' }, T)
await crear('Con Goles La Loka', 'Los Joes', '2026-12-14', '19:30')
await crear('Alfa', 'Cascajo', '2026-12-14', '18:45')
await crear('San Andrés', 'Nazareth', '2026-12-14', '20:15')
await crear('Cascajo', 'Alfa', '2026-12-15', '09:00')

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
await ctx.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), T)
const p = await ctx.newPage()

// Ajustes: el administrador escribe el encabezado
await p.goto(BASE + '/config')
const campo = p.getByPlaceholder('Campeonato de Fútbol de Salón')
await campo.fill('Campeonato Copa de Fin de Año Bomboná')
await p.getByRole('button', { name: 'Guardar', exact: true }).click()
await p.waitForTimeout(800)
ok((await llamar('GET', '/config', null, T)).encabezado_derrotero === 'Campeonato Copa de Fin de Año Bomboná', 'Ajustes guarda el encabezado del derrotero')

// Categorías: la rama se elige en el formulario
await p.goto(BASE + '/categorias')
await p.getByText('Rama femenina').waitFor()
ok(true, 'la lista de categorías muestra la rama')

// Derrotero → Programación PDF
await p.goto(BASE + '/derrotero')
const [rep] = await Promise.all([ctx.waitForEvent('page'), p.getByRole('link', { name: /Programación PDF/ }).click()])
await rep.goto(BASE + '/programacion/reporte?desde=2026-12-01')
await rep.getByRole('columnheader', { name: 'LUNES 14 DE DICIEMBRE DE 2026' }).waitFor()
const t = (await rep.locator('body').innerText()).replace(/\s+/g, ' ')
ok(/CAMPEONATO COPA DE FIN DE AÑO BOMBONÁ/.test(t), 'el encabezado es el definido en Ajustes')
const i1 = t.indexOf('6:45 P.M.'), i2 = t.indexOf('7:30 P.M.'), i3 = t.indexOf('8:15 P.M.')
ok(i1 > 0 && i1 < i2 && i2 < i3, 'los partidos del día salen ordenados por hora, con formato A.M./P.M.')
ok(/6:45 P\.M\. ALFA Vs CASCAJO LIBRE B/.test(t), `fila: HORA EQUIPO Vs EQUIPO CATEG. GRUPO`)
ok(/8:15 P\.M\. SAN ANDRÉS Vs NAZARETH FEM\. FEMENINO LIBRE/.test(t), 'la rama sale como FEM. en la columna RAMA')
ok(/HORA EQUIPO EQUIPO RAMA CATEG\. GRUPO/.test(t), 'encabezados de columna como en el modelo')
ok(/MARTES 15 DE DICIEMBRE DE 2026 .*9:00 A\.M\. CASCAJO Vs ALFA/.test(t), 'cada día tiene su propio bloque')
await rep.screenshot({ path: `${OUT}/programacion.png`, fullPage: true })
await rep.goto(BASE + `/programacion/reporte?desde=2026-12-14&hasta=2026-12-14&cat=${fem.id}`)
await rep.locator('td', { hasText: 'SAN ANDRÉS' }).waitFor()
const t2 = (await rep.locator('body').innerText()).replace(/\s+/g, ' ')
ok(!/ALFA/.test(t2) && !/MARTES/.test(t2), 'los filtros de fechas y categoría acotan la programación')
// JSON del día para generar el flyer con una IA
await rep.goto(BASE + '/programacion/reporte?desde=2026-12-14&hasta=2026-12-14')
await rep.locator('td', { hasText: 'ALFA' }).first().waitFor()
const [desc] = await Promise.all([rep.waitForEvent('download'), rep.getByRole('button', { name: 'Descargar JSON' }).click()])
const js = JSON.parse(fs.readFileSync(await desc.path(), 'utf8'))
ok(desc.suggestedFilename() === 'programacion-2026-12-14.json', 'el archivo se llama programacion-<fecha>.json')
ok(js.campeonato === 'Campeonato Copa de Fin de Año Bomboná' && js.dias.length === 1 && js.dias[0].partidos.length === 3, 'el JSON trae el campeonato y los 3 partidos del día')
ok(js.dias[0].dia === 'LUNES 14 DE DICIEMBRE DE 2026' && js.dias[0].partidos[0].hora === '6:45 P.M.' && js.dias[0].partidos[0].equipo_local === 'Alfa' && js.dias[0].partidos[2].rama === 'Femenina', 'orden por hora, hora legible, equipos y rama')
await rep.emulateMedia({ media: 'print' })
const pdf = await rep.pdf({ format: 'Letter', path: `${OUT}/programacion.pdf` })
ok(pdf.subarray(0, 4).toString() === '%PDF', 'se genera el PDF')

// Móvil: tarjetas por partido en pantalla (sin tabla apretada); al imprimir sigue la tabla
const cm = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
await cm.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), T)
const pm = await cm.newPage()
await pm.goto(BASE + '/programacion/reporte?desde=2026-12-01')
await pm.getByText('LUNES 14 DE DICIEMBRE DE 2026').first().waitFor()
ok(await pm.locator('table').first().isHidden(), 'móvil: la tabla de 7 columnas no se muestra en pantalla')
const tm = (await pm.locator('body').innerText()).replace(/\s+/g, ' ')
ok(/6:45 P\.M\. ALFA Vs CASCAJO LIBRE · Grupo B/i.test(tm), 'móvil: cada partido es una tarjeta con hora, equipos, categoría y grupo')
ok(await pm.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde horizontal')
await pm.screenshot({ path: `${OUT}/programacion-movil.png`, fullPage: true })
await pm.emulateMedia({ media: 'print' })
ok(await pm.locator('table').first().isVisible(), 'al imprimir desde el celular sale la tabla completa')
await cm.close()

await browser.close()
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK')
process.exit(fallas ? 1 : 0)

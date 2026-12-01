import { chromium } from 'playwright-core'

const BASE = 'http://localhost:8001'
const API = 'http://127.0.0.1:8001/api'
const CLAVE = process.env.ADMIN_PASSWORD
const FOTOS = process.env.FOTOS // carpeta opcional para capturas
const ok = (c, msg) => { console.log(c ? 'OK   ' : 'FALLA', msg); if (!c) process.exitCode = 1 }
const llamar = async (m, p, b, t) => {
  const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })
  if (!r.ok) throw new Error(m + ' ' + p + ' ' + r.status + ' ' + (await r.text()))
  return r.status === 204 ? null : r.json()
}
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token

// Categoría con 2 grupos: A con 5 equipos (descansa uno por fecha) y B con 4.
const cat = await llamar('POST', '/categorias', { nombre: 'Fixture', num_grupos: 2 }, T)
const eq = {}
for (const [n, g] of [['Leones', 'A'], ['Tigres', 'A'], ['Pumas', 'A'], ['Osos', 'A'], ['Lobos', 'A'], ['Águilas', 'B'], ['Halcones', 'B'], ['Cóndores', 'B'], ['Búhos', 'B']])
  eq[n] = await llamar('POST', '/equipos', { nombre: n, categoria_id: cat.id, grupo: g }, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (ancho = 1280) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1100 }, isMobile: ancho < 600, hasTouch: ancho < 600, deviceScaleFactor: ancho < 600 ? 2 : 1 })
  await ctx.addInitScript((t) => localStorage.setItem('pitazo_token', t), T)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message)); return [ctx, p]
}

let [ctx, pa] = await abrir()
await pa.goto(BASE + '/derrotero')
await pa.getByRole('heading', { name: 'Grupo A' }).waitFor()
const texto = async () => (await pa.locator('main').innerText()).replace(/\s+/g, ' ')
let t = await texto()
ok(/Grupo A 0 de 10 partidos programados/.test(t) && /Grupo B 0 de 6 partidos programados/.test(t), 'Grupo A: 10 partidos; Grupo B: 6; ninguno programado')
ok((t.match(/Descansa:/g) || []).length === 5, 'en el Grupo A (5 equipos) descansa un equipo en cada una de las 5 fechas')
if (FOTOS) await pa.screenshot({ path: FOTOS + '/derrotero-1.png', fullPage: true })

// Marcar toda la Fecha 1 del Grupo A y programarla el 13/12 desde las 14:00
const fecha1 = pa.locator('div.rounded-xl', { has: pa.getByText('Fecha 1', { exact: true }) }).first()
await fecha1.getByTitle('Marcar toda la fecha').check()
await pa.getByLabel('Día').fill('2026-12-13')
await pa.getByLabel('Hora del 1.er partido').fill('14:00')
await pa.getByLabel('Cancha (opcional)').fill('Coliseo')
t = await texto()
ok(/14:00 · .* vs .*\(Fecha 1\)/.test(t) && /15:00 · /.test(t), 'el panel lista los 2 partidos con hora 14:00 y 15:00')
if (FOTOS) await pa.screenshot({ path: FOTOS + '/derrotero-2.png', fullPage: false })
await pa.getByRole('button', { name: /Programar 2 partidos el 13\/12\/2026/ }).click()
await pa.getByText('2 partidos programados el 13/12/2026').waitFor()
await pa.waitForFunction(() => /Grupo A 2 de 10/.test(document.querySelector('main').innerText.replace(/\s+/g, ' ')))
t = await texto()
ok(/13\/12\/2026 14:00 · Coliseo/.test(t) && /13\/12\/2026 15:00 · Coliseo/.test(t), 'la Fecha 1 aparece programada con día, hora y cancha')
const partidos = await llamar('GET', '/partidos', null, T)
ok(partidos.length === 2 && partidos.every((p) => p.jornada === 'Fecha 1' && p.fase === 'grupos'), 'se crearon 2 partidos de la fase de grupos con jornada "Fecha 1"')

// Aviso si un equipo queda dos veces el mismo día
const jugo = partidos[0]
const otro = Object.values(eq).find((e) => e.grupo === 'A' && e.id !== jugo.local_id && e.id !== jugo.visitante_id && !partidos.some((p) => p.local_id === e.id || p.visitante_id === e.id))
await pa.locator('select').nth(1).selectOption(String(jugo.local_id))
t = await texto()
ok(/Le falta jugar contra:/.test(t) && !t.includes(`Le falta jugar contra: ${jugo.visitante}`), `filtrando por ${jugo.local}: muestra solo sus rivales pendientes`)
await pa.locator('li', { hasText: otro.nombre }).locator('input[type=checkbox]').first().check()
await pa.getByLabel('Día').fill('2026-12-13')
ok(await pa.getByText(`${jugo.local} ya tiene un partido programado el 13/12/2026`).count() === 1, 'avisa si el equipo ya juega ese día')
if (FOTOS) await pa.screenshot({ path: FOTOS + '/derrotero-3.png', fullPage: false })
await pa.getByRole('button', { name: 'Quitar selección' }).click()

// Reprogramar desde el derrotero: cambia el día, la hora y la cancha
await pa.getByRole('button', { name: `Reprogramar ${jugo.local} vs ${jugo.visitante}` }).click()
const dlg = pa.getByRole('dialog', { name: 'Reprogramar partido' })
ok(/antes: 13\/12\/2026 14:00 · Coliseo/.test(await dlg.innerText()), 'el diálogo muestra la programación anterior')
await dlg.getByLabel('Nuevo día').fill('2026-12-20')
await dlg.getByLabel('Hora (opcional)').fill('16:30')
await dlg.getByLabel('Cancha (opcional)').fill('Polideportivo')
await dlg.getByRole('button', { name: 'Guardar cambios' }).click()
await pa.getByText('Partido reprogramado para el 20/12/2026 a las 16:30').waitFor()
await pa.getByText('20/12/2026 16:30 · Polideportivo').waitFor()
const rp = (await llamar('GET', `/partidos/${jugo.id}`, null, T))
ok(rp.fecha === '2026-12-20' && rp.hora === '16:30' && rp.cancha === 'Polideportivo' && rp.jornada === 'Fecha 1' && rp.fase === 'grupos', 'el partido quedó reprogramado (conserva jornada y fase)')

// Reporte PDF del equipo filtrado
const [rep] = await Promise.all([pa.context().waitForEvent('page'), pa.getByRole('link', { name: /Reporte PDF/ }).click()])
await rep.getByText('Derrotero — Fase de grupos').waitFor()
const tr = (await rep.locator('body').innerText()).replace(/\s+/g, ' ')
ok(tr.includes(`Equipo: ${jugo.local}`) && /Domingo 20\/12\/2026 16:30 Polideportivo/.test(tr) && /Por programar/.test(tr), 'el reporte del equipo muestra sus partidos, el reprogramado y los que faltan por programar')
ok(/DOMINGO 20 DE DICIEMBRE DE 2026/.test(tr) && new RegExp(`4:30 P\.M\. ${jugo.local} Vrs ${jugo.visitante}`, 'i').test(tr), 'la programación sale por día con hora A.M./P.M. y «Vrs»')
ok(await rep.getByRole('button', { name: /Imprimir \/ Guardar PDF/ }).count() === 1, 'el reporte tiene el botón Imprimir / Guardar PDF')
await rep.emulateMedia({ media: 'print' })
const pdf = await rep.pdf({ format: 'Letter', ...(FOTOS ? { path: FOTOS + '/derrotero-equipo.pdf' } : {}) })
ok(pdf.length > 5000 && pdf.subarray(0, 4).toString() === '%PDF', `se genera el PDF (${Math.round(pdf.length / 1024)} KB)`)
await rep.goto(BASE + `/derrotero/${cat.id}/reporte`)
await rep.getByText('Derrotero — Fase de grupos').waitFor()
if (FOTOS) { await rep.emulateMedia({ media: 'screen' }); await rep.screenshot({ path: FOTOS + '/derrotero-reporte.png', fullPage: true }); await rep.pdf({ format: 'Letter', path: FOTOS + '/derrotero-categoria.pdf' }) }
const tc = (await rep.locator('body').innerText()).replace(/\s+/g, ' ')
ok(/Grupo A \(2 de 10 partidos programados\)/.test(tc) && /Grupo B \(0 de 6/.test(tc) && /Descansa: /.test(tc), 'el reporte de la categoría trae los dos grupos con sus fechas y quién descansa')
await rep.close()

// Nuevo partido: el rival solo ofrece equipos del grupo con los que aún no ha jugado
await pa.goto(BASE + '/partidos')
await pa.getByRole('button', { name: /Nuevo partido/ }).click()
await pa.locator('select').first().selectOption(String(jugo.local_id))
const visit = await pa.locator('select').nth(1).locator('option').allInnerTexts()
ok(!visit.some((o) => o.startsWith(jugo.visitante)) && visit.length === 1 + 3, `el rival no ofrece a ${jugo.visitante} (ya programado) y sí a los otros 3 del grupo`)
ok(await pa.getByText(`Ya jugó o tiene programado contra: ${jugo.visitante}`).count() === 1, 'y explica contra quién ya jugó')
if (FOTOS) await pa.screenshot({ path: FOTOS + '/derrotero-4.png', fullPage: false })
await pa.keyboard.press('Escape'); await pa.goto(BASE + '/partidos')
await pa.getByRole('button', { name: /Reprogramar/ }).first().waitFor()
ok(await pa.getByRole('button', { name: /Reprogramar/ }).count() === 2, 'en Partidos cada partido programado tiene el botón Reprogramar')
await ctx.close()

// Móvil: sin desbordes
;[ctx, pa] = await abrir(390)
await pa.goto(BASE + '/derrotero')
await pa.getByRole('heading', { name: 'Grupo A' }).waitFor()
await pa.locator('[title="Marcar toda la fecha"]').first().check()
const ancho = await pa.evaluate(() => document.documentElement.scrollWidth)
ok(ancho <= 390, `móvil 390 px: sin desborde horizontal (${ancho}px)`)
if (FOTOS) await pa.screenshot({ path: FOTOS + '/derrotero-movil.png', fullPage: false })
await ctx.close()

await browser.close()
ok(errores.length === 0, `sin errores de JavaScript ${errores.join(' | ')}`)

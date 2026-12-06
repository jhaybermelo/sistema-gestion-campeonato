// Inscripciones: valor por categoría (Categorías), abonos en Nequi/efectivo y saldo por pagar.
import { chromium } from 'playwright-core'

const BASE = 'http://localhost:8001'
const API = 'http://127.0.0.1:8001/api'
const CLAVE = process.env.ADMIN_PASSWORD
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => {
  const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })
  if (!r.ok) throw new Error(m + ' ' + p + ' ' + r.status + ' ' + (await r.text()))
  return r.status === 204 ? null : r.json()
}
const falla = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(b) }); return [r.status, (await r.json()).detail] }

const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const libre = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const master = await llamar('POST', '/categorias', { nombre: 'Máster' }, T)
const alfa = await llamar('POST', '/equipos', { nombre: 'Alfa', categoria_id: libre.id }, T)
const beta = await llamar('POST', '/equipos', { nombre: 'Beta', categoria_id: libre.id }, T)
const gama = await llamar('POST', '/equipos', { nombre: 'Gama', categoria_id: master.id }, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 } })
await ctx.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), T)
const p = await ctx.newPage()

// 1) El valor se configura en Categorías
await p.goto(BASE + '/categorias')
await p.locator('div.py-2\\.5', { hasText: 'Libre' }).getByRole('button').first().click()
await p.getByPlaceholder('Ej: 250000').fill('250000')
await p.getByRole('button', { name: /Guardar|Actualizar/ }).first().click()
await p.getByText('Categoría actualizada').waitFor()
ok((await llamar('GET', '/categorias', null, T)).find((c) => c.nombre === 'Libre').valor_inscripcion === 250000, 'el valor de inscripción se guarda en la categoría')

// 2) Sin valor no se puede abonar
const [s0, d0] = await falla('POST', `/equipos/${gama.id}/abonos`, { monto: 1000, metodo: 'nequi' }, T)
ok(s0 === 400 && /valor de inscripción/.test(d0), 'categoría sin valor: no deja abonar')

// 3) Abonar desde la pantalla
await p.goto(BASE + '/inscripciones')
const tarj = (n) => p.locator('.card', { has: p.getByText(n, { exact: true }) }).filter({ hasText: 'Inscripción' })
await tarj('Alfa').first().waitFor()
ok(/Queda por pagar \$250\.000/.test(await tarj('Alfa').first().innerText()), 'Alfa muestra que queda por pagar $250.000')
await tarj('Alfa').first().getByRole('button', { name: 'Abonar' }).click()
await p.getByLabel('Valor del abono ($)').fill('100000')
await p.getByText('Con este abono quedará por pagar $150.000').waitFor()
ok(true, 'el formulario anticipa cuánto quedará por pagar')
await p.getByRole('button', { name: 'Nequi' }).click()
await p.getByLabel('Nota (opcional)').fill('primer abono')
await p.getByRole('button', { name: 'Registrar abono' }).click()
await p.getByText('Abono registrado. Queda por pagar $150.000').waitFor()
ok(true, 'al abonar avisa cuánto queda por pagar')
await tarj('Alfa').first().getByText('primer abono').waitFor()
let t = await tarj('Alfa').first().innerText()
ok(/Abonado \$100\.000/.test(t) && /Nequi/.test(t) && /primer abono/.test(t) && /Con abonos/.test(t), 'el abono queda en la lista con su medio de pago')

// 4) No se puede abonar más de lo que falta; efectivo y pago completo
const [s1, d1] = await falla('POST', `/equipos/${alfa.id}/abonos`, { monto: 150001, metodo: 'efectivo' }, T)
ok(s1 === 409 && /supera/.test(d1), 'abonar de más se rechaza')
await tarj('Alfa').first().getByRole('button', { name: 'Abonar' }).click()
await p.getByRole('button', { name: /Pagar todo lo que falta/ }).click()
await p.getByRole('button', { name: 'Registrar abono' }).click()
await p.getByText('¡Inscripción pagada completa!').waitFor()
await tarj('Alfa').first().getByText('Pagada', { exact: true }).waitFor()
t = await tarj('Alfa').first().innerText()
ok(/Pagada/.test(t) && /Efectivo/.test(t) && !/Queda por pagar/.test(t), 'al completar queda Pagada y el abono en efectivo registrado')

// 5) Totales por medio de pago y filtros
await llamar('POST', `/equipos/${beta.id}/abonos`, { monto: 50000, metodo: 'efectivo' }, T)
await p.goto(BASE + '/inscripciones')
await p.getByText('Recaudado').waitFor()
const r = (await p.locator('main').innerText()).replace(/\s+/g, ' ')
ok(/Recaudado \$300\.000 Nequi \$100\.000 · Efectivo \$200\.000/.test(r), 'totales: recaudado y desglose Nequi / efectivo (' + r.match(/Recaudado.{0,60}/)?.[0] + ')')
ok(/Por cobrar \$200\.000/.test(r), 'por cobrar $200.000')
await p.locator('select').nth(1).selectOption({ label: 'Pagadas' })
await p.waitForFunction(() => !document.querySelector('main').innerText.includes('Beta'))
ok(/Alfa/.test(await p.locator('main').innerText()), 'el filtro «Pagadas» deja solo a Alfa')
await p.locator('select').nth(1).selectOption({ label: 'Todos' })

// 6) Eliminar un abono y no borrar equipos con abonos
const [s2] = await (async () => { const x = await fetch(API + `/equipos/${alfa.id}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + T } }); return [x.status] })()
ok(s2 === 409, 'un equipo con abonos no se puede eliminar')
p.once('dialog', (d) => d.accept())
await tarj('Beta').first().getByRole('button', { name: 'Eliminar abono' }).click()
await p.getByText('Abono eliminado. Queda por pagar $250.000').waitFor()
ok(true, 'eliminar un abono recalcula lo que queda por pagar')
await p.screenshot({ path: 'shots/inscripciones.png', fullPage: true })

// 7) Solo el administrador: un planillero no ve inscripciones, ni abona, ni ve el valor de la categoría
await llamar('POST', '/usuarios', { usuario: 'planillero1', nombre: 'Planillero', password: 'Clave-12345', rol: 'planillero' }, T)
const TP = (await llamar('POST', '/auth/login', { usuario: 'planillero1', password: 'Clave-12345' })).token
const pedir = async (m, ruta, b) => (await fetch(API + ruta, { method: m, headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + TP }, body: b ? JSON.stringify(b) : undefined })).status
ok(await pedir('GET', '/inscripciones') === 403 && await pedir('POST', `/equipos/${alfa.id}/abonos`, { monto: 1000, metodo: 'nequi' }) === 403 && await pedir('DELETE', '/abonos/1') === 403, 'planillero: 403 al ver inscripciones, abonar o eliminar abonos')
ok((await llamar('GET', '/categorias', null, TP)).every((c) => !('valor_inscripcion' in c)), 'planillero: la lista de categorías no trae el valor de inscripción')
const cp = await browser.newContext({ viewport: { width: 1100, height: 800 } })
await cp.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), TP)
const pp = await cp.newPage()
await pp.goto(BASE + '/inscripciones')
await pp.waitForURL('**/partidos')
ok(await pp.getByRole('link', { name: 'Inscripciones' }).count() === 0 && await pp.getByRole('button', { name: 'Administración' }).count() === 0, 'planillero: lo redirige a Partidos y el menú no muestra Inscripciones')
await cp.close()

// 8) Móvil sin desborde y solo para administradores
const cm = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await cm.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), T)
const pm = await cm.newPage()
await pm.goto(BASE + '/inscripciones')
await pm.getByText('Alfa', { exact: true }).first().waitFor()
ok(await pm.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde horizontal')
await browser.close()
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK')
process.exit(fallas ? 1 : 0)

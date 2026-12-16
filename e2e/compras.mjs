// Compras a proveedores: productos, abonos, deuda y su efecto en la caja y el reporte.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json() }
const estado = async (m, p, b, t) => (await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + t }, body: b ? JSON.stringify(b) : undefined })).status
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).token

const b = await chromium.launch({ channel: 'msedge', headless: true })
const abrir = async (w, h) => { const c = await b.newContext({ viewport: { width: w, height: h } }); await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T); return c.newPage() }
const p = await abrir(1100, 1000)
const texto = async () => (await p.locator('main').innerText()).replace(/\s+/g, ' ')

await p.goto(BASE + '/compras')
await p.getByRole('button', { name: 'Nueva compra' }).click()
await p.locator('#co-prov').fill('Distribuidora')
await p.locator('#co-fecha').fill('2026-12-06')
const lista = [['Agua', 11, 18000], ['Cifrut', 7, 18000], ['Jugo Hit', 5, 30000], ['Coca-Cola', 7, 31000], ['Glacial', 9, 25000], ['Poker', 10, 72000], ['Gatorade', 12, 38000]]
for (const [i, [n, c, v]] of lista.entries()) {
  if (i) await p.getByRole('button', { name: 'Agregar producto' }).click()
  await p.locator(`#co-p${i}`).fill(n); await p.locator(`#co-c${i}`).fill(String(c)); await p.locator(`#co-v${i}`).fill(String(v))
}
ok(/61 pacas · Total \$2\.092\.000/.test(await texto()), 'el formulario suma 61 pacas y $2.092.000')
await p.getByRole('button', { name: 'Registrar compra' }).click()
await p.getByText('Compra registrada').waitFor()
await p.getByText('Debemos $2.092.000').waitFor()
let caja = await llamar('GET', '/caja', null, T)
ok(caja.resumen.disponible === 0 && caja.resumen.debemos_proveedores === 2092000, 'sin abonos no sale nada de la caja y se debe todo')

await p.getByRole('button', { name: 'Abonar' }).click()
await p.getByLabel('Valor del abono ($)').fill('1000000')
await p.getByRole('button', { name: 'Registrar abono' }).click()
await p.getByText('Debemos $1.092.000').first().waitFor()
caja = await llamar('GET', '/caja', null, T)
ok(caja.resumen.disponible === -1000000 && caja.resumen.gastos === 1000000 && caja.resumen.debemos_proveedores === 1092000, 'el abono sale de la caja como gasto y la deuda baja')
await p.getByRole('button', { name: 'Editar abono' }).click()
await p.getByRole('button', { name: 'Nequi' }).click()
await p.getByRole('button', { name: 'Guardar cambios' }).click()
await p.getByText(/Abono actualizado/).waitFor()
caja = await llamar('GET', '/caja', null, T)
ok(caja.resumen.por_metodo.nequi.gastos === 1000000 && caja.resumen.por_metodo.efectivo.gastos === 0, 'cambiar el abono a Nequi se refleja en la caja')

const c = (await llamar('GET', '/compras', null, T)).compras[0]
const cuerpo = { proveedor: c.proveedor, fecha: c.fecha, items: [{ producto: 'Agua', cantidad: 1, precio: 18000 }] }
ok(await estado('PUT', `/compras/${c.id}`, cuerpo, T) === 409, 'el total no puede quedar por debajo de lo abonado')
ok(await estado('POST', `/compras/${c.id}/abonos`, { monto: 1092001, metodo: 'nequi' }, T) === 409, 'no deja abonar más de lo que se debe')
ok(await estado('DELETE', `/compras/${c.id}`, null, T) === 409, 'una compra con abonos no se elimina')
ok(await estado('GET', '/compras', null, TM) === 403, 'planillero: 403')

// devolución: una paca menos de Gatorade
await p.getByRole('button', { name: 'Editar compra de Distribuidora' }).click()
await p.locator('#co-c6').fill('11')
await p.getByRole('button', { name: 'Guardar cambios' }).click()
await p.getByText('Compra actualizada').waitFor()
await p.getByText('Debemos $1.054.000').first().waitFor()
ok(true, 'corregir las pacas recalcula total y deuda')

await p.goto(BASE + '/caja')
await p.getByText('Abono a Distribuidora').waitFor()
ok(/Debemos a proveedores: \$1\.054\.000/.test(await texto()), 'la caja muestra el abono y lo que se debe')
await p.goto(BASE + '/caja/reporte')
await p.getByText('Detalle por día').waitFor()
const rep = (await p.locator('body').innerText()).replace(/\s+/g, ' ')
ok(!/proveedores/i.test(rep) && /Abono a Distribuidora/.test(rep), 'el reporte de caja menor trae el abono como gasto y no la deuda')
await p.goto(BASE + '/compras'); await p.getByRole('link', { name: 'Reporte PDF' }).click(); await p.getByText('Total que debemos').waitFor()
ok(/Total que debemos \$1\.054\.000/.test((await p.locator('body').innerText()).replace(/\s+/g, ' ')), 'el reporte de compras trae la deuda')

const m = await abrir(390, 844)
await m.goto(BASE + '/compras'); await m.getByText('Distribuidora').waitFor()
ok(await m.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: la lista no se desborda')
await m.getByRole('button', { name: 'Editar compra de Distribuidora' }).click()
await m.waitForTimeout(500)
ok(await m.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: el formulario no se desborda')
await m.screenshot({ path: 'shots/compras-movil.png', fullPage: true })
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

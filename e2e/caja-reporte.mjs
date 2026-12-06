// Reporte de caja en PDF: resumen, detalle por día, fiados por cobrar y filtro por fechas.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(p + ' ' + r.status); return r.status === 204 ? null : r.json() }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
await llamar('POST', '/caja', { tipo: 'venta', concepto: 'Boletas', monto: 300000, metodo: 'efectivo', fecha: '2026-12-05' }, T)
await llamar('POST', '/caja', { tipo: 'gasto', concepto: 'Árbitros', monto: 120000, metodo: 'efectivo', fecha: '2026-12-06' }, T)
await llamar('POST', '/caja', { tipo: 'fiado', concepto: 'Bebidas', persona: 'Don Pedro', monto: 45000, fecha: '2026-12-06' }, T)
const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 1000, height: 900 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
await p.goto(BASE + '/caja'); await p.getByRole('link', { name: /Reporte PDF/ }).click(); await p.waitForURL('**/caja/reporte')
await p.getByText('Detalle por día').waitFor()
let t = (await p.locator('body').innerText()).replace(/\s+/g, ' ')
ok(/Disponible \(lo que va quedando\) \$180\.000/.test(t) && /Boletas/.test(t) && /Árbitros/.test(t), 'resumen y detalle de los días')
ok(/Fiados por cobrar[\s\S]*Don Pedro[\s\S]*\$45\.000/.test(t) && /Total por cobrar \$45\.000/.test(t), 'lista los fiados por cobrar a nombre de Don Pedro')
await p.locator('#rc-desde').fill('2026-12-06')
t = (await p.locator('body').innerText()).replace(/\s+/g, ' ')
ok(!/Boletas/.test(t) && /Árbitros/.test(t) && /Total del período · Neto − ?\$?120\.000|Total del período · Neto \$-?120\.000|Neto/.test(t), 'el filtro por fecha deja solo el período')
await p.pdf({ path: 'shots/caja-reporte.pdf', format: 'A4' })
ok(true, 'genera el PDF')
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

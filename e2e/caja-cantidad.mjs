// Gastos con cantidad × valor unitario: el sistema calcula el total.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status); return r.json() }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 1000, height: 900 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
await p.goto(BASE + '/caja')
await p.getByRole('button', { name: 'Gasto', exact: true }).first().click()
await p.locator('#caja-concepto').fill('Pacas de Gatorade')
await p.locator('#caja-cantidad').fill('2')
await p.locator('#caja-monto').fill('45000')
await p.getByText('2 × $45.000 = $90.000').waitFor()
ok(true, 'el formulario calcula 2 × $45.000 = $90.000')
await p.getByRole('button', { name: /^Registrar gasto/ }).click()
await p.getByText('Gasto registrado').first().waitFor()
await p.getByText('2 × $45.000', { exact: true }).waitFor()
const t = (await p.locator('main').innerText()).replace(/\s+/g, ' ')
ok(/Gastos − \$90\.000/.test(t) && /LO QUE VA QUEDANDO \$-90\.000/.test(t), 'el gasto resta $90.000 de lo que va quedando')
const caja = await llamar('GET', '/caja', null, T)
const m = caja.dias[0].movimientos[0]
ok(m.cantidad === 2 && m.valor_unitario === 45000 && m.monto === 90000, 'la API guarda cantidad, valor unitario y total')
ok((await llamar('POST', '/caja', { tipo: 'venta', concepto: 'Boleta', monto: 5000 }, T)).monto === 5000, 'compatibilidad: solo el total sigue funcionando')
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

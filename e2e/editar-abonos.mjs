// Editar abonos (medio de pago, valor, fecha, nota) en inscripciones y puntos de venta.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status); return r.json() }
const estado = async (m, p, b, t) => (await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(b) })).status
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
const cat = await llamar('POST', '/categorias', { nombre: 'Libre', valor_inscripcion: 200000 }, T)
const eq = await llamar('POST', '/equipos', { nombre: 'Alfa', categoria_id: cat.id }, T)
const f1 = await llamar('POST', `/equipos/${eq.id}/abonos`, { monto: 100000, metodo: 'efectivo' }, T)
const pv = await llamar('POST', '/puntos-venta', { nombre: 'Fritos', valor: 50000 }, T)
await llamar('POST', `/puntos-venta/${pv.id}/abonos`, { monto: 50000, metodo: 'efectivo' }, T)

const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 1000, height: 900 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
await p.goto(BASE + '/inscripciones')
await p.getByRole('button', { name: 'Editar abono' }).click()
await p.getByRole('button', { name: 'Nequi' }).click()
await p.getByRole('button', { name: 'Guardar cambios' }).click()
await p.getByText(/Abono actualizado\. Queda por pagar \$100\.000/).waitFor()
let g = (await llamar('GET', '/inscripciones', null, T)).equipos[0]
ok(g.abonos[0].metodo === 'nequi' && g.abonos[0].monto === 100000, 'inscripción: el abono pasa de efectivo a Nequi')
await p.getByRole('button', { name: 'Editar abono' }).click()
await p.getByLabel('Valor del abono ($)').fill('200000')
await p.getByText('Con este abono quedará por pagar $0').waitFor()
await p.getByRole('button', { name: 'Guardar cambios' }).click()
await p.getByText(/Quedó pagado completo/).waitFor()
ok(true, 'inscripción: subir el valor hasta completar el pago')
ok(await estado('PUT', `/abonos/${g.abonos[0].id}`, { monto: 200001, metodo: 'nequi' }, T) === 409, 'inscripción: no deja pasar del valor')
await p.goto(BASE + '/puntos-venta')
await p.getByRole('button', { name: 'Editar abono' }).click()
await p.getByRole('button', { name: 'Nequi' }).click()
await p.getByLabel('Valor del abono ($)').fill('30000')
await p.getByRole('button', { name: 'Guardar cambios' }).click()
await p.getByText(/Abono actualizado\. Queda por pagar \$20\.000/).waitFor()
const pp = (await llamar('GET', '/puntos-venta', null, T)).puntos[0]
ok(pp.abonos[0].metodo === 'nequi' && pp.abonos[0].monto === 30000 && pp.saldo === 20000, 'punto de venta: cambia medio y valor, recalcula el saldo')
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

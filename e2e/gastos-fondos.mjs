// Gastos del dinero de inscripciones y de puntos de venta: no tocan la caja menor.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const pedir = (m, p, b, t) => fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })
const llamar = async (...a) => (await pedir(...a)).json()
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
const c = await llamar('POST', '/categorias', { nombre: 'Libre', valor_inscripcion: 200000 }, T)
const e = await llamar('POST', '/equipos', { nombre: 'Alfa', categoria_id: c.id }, T)
await llamar('POST', `/equipos/${e.id}/abonos`, { monto: 200000, metodo: 'efectivo' }, T)
const pv = await llamar('POST', '/puntos-venta', { nombre: 'Fritos Rosa', valor: 150000 }, T)
await llamar('POST', `/puntos-venta/${pv.id}/abonos`, { monto: 150000, metodo: 'nequi' }, T)
await llamar('POST', '/caja', { tipo: 'venta', concepto: 'Boletas', monto: 300000 }, T)
ok((await pedir('POST', '/caja', { fondo: 'puntos', tipo: 'venta', concepto: 'x', monto: 5 }, T)).status === 400, 'en esos fondos solo se registran gastos')

const b = await chromium.launch({ channel: 'msedge', headless: true })
const x = await b.newContext({ viewport: { width: 390, height: 844 } })
await x.addInitScript((t) => localStorage.setItem('pitazo_token', t), T)
const p = await x.newPage()
const texto = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ')
const gastar = async (ruta, concepto, valor) => {
  await p.goto(BASE + ruta)
  const s = p.getByRole('region', { name: 'Gastos de este dinero' })
  await s.getByRole('button', { name: 'Registrar gasto' }).click()
  await s.getByLabel('En qué se gastó').fill(concepto)
  await s.getByLabel('Cantidad').fill('2')
  await s.getByLabel('Valor unitario ($)').fill(String(valor))
  await s.getByRole('button', { name: 'Guardar gasto' }).click()
  await s.getByText(concepto).first().waitFor()
  return s
}
let s = await gastar('/inscripciones', 'Premios', 40000)
ok(/Recaudado \$200\.000 Gastado − \$80\.000 Queda \$120\.000/.test((await s.innerText()).replace(/\s+/g, ' ')), 'inscripciones: recaudado, gastado y lo que queda')
ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: no se desborda')
s = await gastar('/puntos-venta', 'Carpas', 25000)
ok(/Recaudado \$150\.000 Gastado − \$50\.000 Queda \$100\.000/.test((await s.innerText()).replace(/\s+/g, ' ')) && !/Premios/.test(await s.innerText()), 'puntos de venta: solo sus gastos')

const caja = await llamar('GET', '/caja', null, T)
ok(caja.resumen.disponible === 300000 && caja.resumen.gastos === 0 && caja.dias.every((d) => d.movimientos.every((m) => m.concepto === 'Boletas')), 'la caja menor no cambia')
ok(caja.resumen.total_general === 520000 && caja.resumen.gastos_fondos === 130000, 'el total general sí los resta')

await p.goto(BASE + '/inscripciones/reporte'); await p.getByText('En qué se gastó').waitFor()
ok(/Premios[\s\S]*Queda \$120\.000/.test(await texto()), 'reporte de inscripciones con los gastos')
await p.goto(BASE + '/puntos-venta/reporte'); await p.getByText('En qué se gastó').waitFor()
ok(/Carpas[\s\S]*Queda \$100\.000/.test(await texto()), 'reporte de puntos de venta con los gastos')

await p.goto(BASE + '/puntos-venta')
p.once('dialog', (d) => d.accept())
await p.getByRole('button', { name: 'Eliminar gasto Carpas' }).click()
await p.getByText('Aún no hay gastos registrados.').waitFor()
ok(true, 'se puede eliminar un gasto')
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

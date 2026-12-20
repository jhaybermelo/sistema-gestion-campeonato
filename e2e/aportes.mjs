// Aportes de personas o empresas para la premiación: registro, edición, gastos de ese dinero y total general.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, datos: r.status === 204 || !r.ok ? null : await r.json() } }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).datos.token
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).datos.token
await llamar('POST', '/caja', { tipo: 'venta', concepto: 'Boletas', cantidad: 1, valor_unitario: 50000, metodo: 'efectivo' }, T)

const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 390, height: 844 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
const errores = []
p.on('pageerror', (e) => errores.push(e.message))
await p.goto(BASE + '/aportes')
await p.getByText('Aún no hay aportes registrados.').waitFor()
ok(true, 'la página abre vacía')

await p.getByRole('button', { name: 'Registrar aporte' }).first().click()
await p.getByLabel('Quién aporta').fill('Ferretería El Tornillo')
await p.getByLabel('Valor ($)').fill('200000')
await p.getByLabel('Nota (opcional)').fill('Trofeo del campeón')
await p.getByRole('button', { name: 'Nequi' }).first().click()
await p.getByRole('button', { name: 'Registrar aporte' }).last().click()
await p.getByText('Ferretería El Tornillo').waitFor()
ok(await p.getByText('Trofeo del campeón').count() === 1, 'el aporte queda en la lista con su nota')
ok((await llamar('GET', '/aportes', null, T)).datos.por_metodo.nequi === 200000, 'se guardó con medio de pago Nequi')

await p.getByLabel('Quién aporta').fill('Don Pedro')
await p.getByLabel('Valor ($)').fill('50000')
await p.getByRole('button', { name: 'Registrar aporte' }).last().click()
await p.getByText('Don Pedro').waitFor()
const r = (await llamar('GET', '/aportes', null, T)).datos
ok(r.total === 250000 && r.aportes.length === 2, 'el total suma los aportes (250.000)')

// Editar
await p.getByRole('button', { name: 'Editar aporte de Don Pedro' }).click()
await p.getByLabel('Valor ($)').last().fill('80000')
await p.getByRole('button', { name: 'Guardar cambios' }).click()
await p.waitForFunction(async () => true)
await p.getByRole('button', { name: 'Editar aporte de Don Pedro' }).waitFor()
ok((await llamar('GET', '/aportes', null, T)).datos.total === 280000, 'editar el valor de un aporte actualiza el total')

// Gastos de ese dinero
await p.getByRole('button', { name: /Registrar gasto/ }).click()
await p.getByLabel('En qué se gastó').fill('Trofeos')
await p.getByLabel('Valor unitario ($)').fill('100000')
await p.getByRole('button', { name: 'Guardar gasto' }).click()
await p.getByText('Trofeos').waitFor()
ok(await p.getByText('Queda').locator('..').getByText('$180.000').count() > 0, 'el gasto se descuenta: queda $180.000')
const caja = (await llamar('GET', '/caja', null, T)).datos
ok(caja.resumen.disponible === 50000, 'la caja menor no se mueve (' + caja.resumen.disponible + ')')
ok(caja.resumen.aportes === 280000 && caja.resumen.total_general === 50000 + 280000 - 100000, 'el total general suma los aportes y resta sus gastos (' + caja.resumen.total_general + ')')
ok(caja.dias.flatMap((d) => d.movimientos).every((m) => m.concepto !== 'Trofeos'), 'el gasto de premiación no aparece en la caja menor')
ok(caja.resumen.por_metodo.nequi.general === 280000 && caja.resumen.por_metodo.efectivo.general === 50000 - 100000, 'el total general por medio de pago también los incluye')

ok((await llamar('GET', '/aportes', null, TM)).status === 403 && (await llamar('GET', '/aportes')).status === 401, 'solo admin y ventas lo ven')
ok((await llamar('POST', '/aportes', { aportante: 'X', monto: 0, metodo: 'efectivo' }, T)).status === 422, 'rechaza un valor en cero')
ok([400, 422].includes((await llamar('POST', '/aportes', { aportante: '   ', monto: 1000, metodo: 'efectivo' }, T)).status), 'rechaza un aportante vacío')
ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde')

p.once('dialog', (d) => d.accept())
await p.getByRole('button', { name: 'Eliminar aporte de Don Pedro' }).click()
await p.getByText('Don Pedro').waitFor({ state: 'detached' })
ok((await llamar('GET', '/aportes', null, T)).datos.total === 200000, 'se puede eliminar un aporte')
await p.screenshot({ path: '_aportes.png', fullPage: true })
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

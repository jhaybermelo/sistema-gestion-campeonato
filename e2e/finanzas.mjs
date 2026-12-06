// Finanzas: rol ventas, puntos de venta con abonos y caja diaria (ventas y gastos).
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
const estado = async (m, p, b, t) => (await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + t }, body: b ? JSON.stringify(b) : undefined })).status

const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const libre = await llamar('POST', '/categorias', { nombre: 'Libre', valor_inscripcion: 200000 }, T)
const alfa = await llamar('POST', '/equipos', { nombre: 'Alfa', categoria_id: libre.id }, T)
await llamar('POST', '/usuarios', { usuario: 'ventas1', nombre: 'Ventas Uno', password: 'Clave-12345', rol: 'ventas' }, T)
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TV = (await llamar('POST', '/auth/login', { usuario: 'ventas1', password: 'Clave-12345' })).token
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).token

// ---- permisos por rol (API)
ok(await estado('GET', '/inscripciones', null, TV) === 200 && await estado('GET', '/puntos-venta', null, TV) === 200 && await estado('GET', '/caja', null, TV) === 200, 'ventas: entra a inscripciones, puntos de venta y caja')
ok(await estado('GET', '/inscripciones', null, TM) === 403 && await estado('GET', '/puntos-venta', null, TM) === 403 && await estado('GET', '/caja', null, TM) === 403 && await estado('POST', '/caja', { tipo: 'venta', concepto: 'x', monto: 1, metodo: 'nequi' }, TM) === 403, 'planillero: 403 en todo lo del dinero')
ok(await estado('POST', '/categorias', { nombre: 'Otra' }, TV) === 403 && await estado('POST', '/usuarios', { usuario: 'zzz', nombre: 'z', password: 'Clave-12345', rol: 'admin' }, TV) === 403, 'ventas: no administra categorías ni usuarios')
const pf = await llamar('POST', '/partidos', { local_id: alfa.id, visitante_id: (await llamar('POST', '/equipos', { nombre: 'Beta', categoria_id: libre.id }, T)).id, fecha: '2026-12-10', hora: '19:00', fase: 'grupos' }, T)
ok(await estado('POST', `/partidos/${pf.id}/iniciar`, null, TV) === 403, 'ventas: no opera partidos')
ok((await llamar('GET', '/categorias', null, TV)).every((c) => c.valor_inscripcion !== undefined), 'ventas: ve el valor de inscripción')

// ---- puntos de venta (API)
const pv = await llamar('POST', '/puntos-venta', { nombre: 'Fritos Rosa', responsable: 'Rosa', descripcion: 'empanadas', valor: 100000 }, TV)
ok(pv.saldo === 100000 && pv.estado === 'pendiente', 'se crea un punto de venta con su valor y saldo')
ok(await estado('POST', '/puntos-venta', { nombre: 'fritos rosa' }, T) === 409, 'no permite dos puntos con el mismo nombre')
ok(await estado('POST', `/puntos-venta/${pv.id}/abonos`, { monto: 100001, metodo: 'nequi' }, T) === 409, 'abonar de más se rechaza')

// ---- pantallas
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const abrir = async (tk, w = 1100, h = 1000) => { const c = await browser.newContext({ viewport: { width: w, height: h } }); await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), tk); return [c, await c.newPage()] }
let [cv, p] = await abrir(TV)
await p.goto(BASE + '/')
await p.waitForURL('**/caja')
ok(true, 'ventas entra directo a la Caja diaria')
const nav = (await p.locator('header').innerText()).replace(/\s+/g, ' ')
ok(/Finanzas/.test(nav) && !/Administración/.test(nav), 'menú de ventas: Finanzas, sin Administración')
await p.getByRole('button', { name: 'Finanzas' }).click()
ok(await p.locator('a[href="/inscripciones"]').count() > 0 && await p.locator('a[href="/puntos-venta"]').count() > 0 && await p.locator('a[href="/usuarios"]').count() === 0, 'el submenú Finanzas trae inscripciones y puntos de venta')

// Puntos de venta: abonar
await p.goto(BASE + '/puntos-venta')
const card = p.locator('.card', { has: p.getByText('Fritos Rosa', { exact: true }) }).filter({ hasText: 'Debe pagar' }).first()
await card.waitFor()
await card.getByRole('button', { name: 'Abonar' }).click()
await p.getByLabel('Valor del abono ($)').fill('40000')
await p.getByText('Con este abono quedará por pagar $60.000').waitFor()
await p.getByRole('button', { name: 'Nequi' }).click()
await p.getByRole('button', { name: 'Registrar abono' }).click()
await p.getByText('Abono registrado. Queda por pagar $60.000').waitFor()
await card.getByText('Abonado').waitFor()
ok(/Nequi/.test(await card.innerText()) && /Con abonos/.test(await card.innerText()), 'el punto de venta abona con Nequi y muestra lo que queda por pagar')
await card.getByRole('button', { name: 'Abonar' }).click()
await p.getByRole('button', { name: /Pagar todo lo que falta/ }).click()
await p.getByRole('button', { name: 'Registrar abono' }).click()
await p.getByText('¡Punto de venta al día!').waitFor()
await card.getByText('Pagado', { exact: true }).waitFor()
ok(true, 'al completar el pago el punto queda «Pagado»')
ok(await estado('DELETE', `/puntos-venta/${pv.id}`, null, T) === 409, 'un punto con abonos no se puede eliminar')

// Caja: venta y gasto del día
await llamar('POST', '/equipos/' + alfa.id + '/abonos', { monto: 50000, metodo: 'efectivo' }, T)
await p.goto(BASE + '/caja')
const mover = async (tipo, concepto, monto, metodo) => {
  await p.getByRole('button', { name: tipo, exact: true }).first().click()
  await p.locator('#caja-concepto').fill(concepto)
  await p.locator('#caja-monto').fill(String(monto))
  await p.getByRole('group', { name: 'Medio de pago' }).getByRole('button', { name: metodo }).click()
  await p.getByRole('button', { name: new RegExp('^Registrar ' + tipo.toLowerCase()) }).click()
  await p.getByText(tipo === 'Venta' ? 'Venta registrada' : 'Gasto registrado').first().waitFor()
  await p.getByText(concepto, { exact: true }).waitFor()
}
await mover('Venta', 'Boletas', 300000, 'Efectivo')
await mover('Venta', 'Bebidas', 80000, 'Nequi')
await mover('Gasto', 'Árbitros', 120000, 'Efectivo')
const t = (await p.locator('main').innerText()).replace(/\s+/g, ' ')
ok(/Ventas \$380\.000 Gastos \$120\.000 Del día \$260\.000 Acumulado \$260\.000/.test(t), 'el día suma ventas, gastos, neto y acumulado (' + t.match(/Ventas \$[\d.]+ Gastos.{0,50}/)?.[0] + ')')
// disponible = inscripción 50.000 + puntos 100.000 + ventas 380.000 - gastos 120.000 = 410.000
ok(/LO QUE VA QUEDANDO \$410\.000/.test(t) && /Efectivo \$290\.000 Nequi \$120\.000/.test(t), 'lo que va quedando: $410.000 (efectivo $290.000 · Nequi $120.000)')
ok(/Inscripciones \$50\.000 Puntos de venta \$100\.000 Ventas \$380\.000 Gastos − \$120\.000/.test(t), 'el resumen incluye inscripciones y puntos de venta')
p.once('dialog', (d) => d.accept())
await p.getByRole('button', { name: 'Eliminar Árbitros' }).click()
await p.getByText('Movimiento eliminado').waitFor()
await p.getByText(/LO QUE VA QUEDANDO\s*\$530\.000/).waitFor()
ok(true, 'eliminar un gasto recalcula lo que va quedando')
// Fiados: a nombre de quién, no cuentan hasta que pagan
await p.getByRole('button', { name: 'Fiado', exact: true }).first().click()
await p.locator('#caja-concepto').fill('Cerveza y empanadas')
await p.locator('#caja-monto').fill('45000')
ok(await p.getByRole('button', { name: /^Registrar fiado/ }).isDisabled(), 'un fiado sin nombre no se puede registrar')
await p.locator('#caja-persona').fill('Don Pedro')
await p.getByRole('button', { name: /^Registrar fiado/ }).click()
await p.getByText('Fiado registrado').first().waitFor()
await p.getByText('Fiados por cobrar:').waitFor()
let tf = (await p.locator('main').innerText()).replace(/\s+/g, ' ')
ok(/Fiados por cobrar: \$45\.000/.test(tf) && /LO QUE VA QUEDANDO \$530\.000/.test(tf) && /Don Pedro/.test(tf), 'el fiado queda a nombre de Don Pedro, por cobrar, y no suma a la caja')
const fcard = p.locator('.card', { has: p.getByText('Don Pedro').first() }).filter({ hasText: 'Fiados' }).last()
await fcard.getByRole('button', { name: 'Nequi' }).click()
await p.getByText('Fiado pagado: entró a la caja').waitFor()
await p.getByText(/LO QUE VA QUEDANDO\s*\$575\.000/).waitFor()
tf = (await p.locator('main').innerText()).replace(/\s+/g, ' ')
ok(/Nequi \$165\.000/.test(tf) && !/Fiados por cobrar/.test(tf), 'al pagar entra a la caja como venta por Nequi ($575.000 · Nequi $165.000)')
p.once('dialog', (d) => d.accept())
await p.getByRole('button', { name: 'Pagados' }).click()
await p.getByRole('button', { name: /Deshacer/ }).click()
await p.getByText(/Fiados por cobrar: \$45\.000/).waitFor()
ok(true, 'deshacer el pago devuelve el fiado a por cobrar')
ok(await estado('POST', '/caja', { tipo: 'fiado', concepto: 'x', monto: 5, metodo: 'efectivo' }, TV) === 400, 'la API exige el nombre en un fiado')
await p.screenshot({ path: 'shots/caja.png', fullPage: true })
await cv.close()

// Planillero redirigido y sin menú de finanzas
const [cm, pm] = await abrir(TM)
await pm.goto(BASE + '/caja')
await pm.waitForURL('**/partidos')
ok(!/Finanzas/.test(await pm.locator('header').innerText()), 'planillero: redirigido a Partidos y sin menú Finanzas')
await cm.close()

// Móvil sin desborde
const [cx, px] = await abrir(TV, 390, 844)
for (const r of ['/caja', '/puntos-venta', '/inscripciones']) {
  await px.goto(BASE + r); await px.waitForTimeout(600)
  ok(await px.evaluate(() => document.documentElement.scrollWidth) <= 390, `móvil ${r}: sin desborde horizontal`)
}
await px.goto(BASE + '/caja'); await px.screenshot({ path: 'shots/caja-movil.png', fullPage: true })
await cx.close()
await browser.close()
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK')
process.exit(fallas ? 1 : 0)

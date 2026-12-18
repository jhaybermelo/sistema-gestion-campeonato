// Soporte (foto o PDF) de los gastos de la caja menor (y de los gastos de inscripciones / puntos de venta).
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json() }
const crudo = (m, p, cuerpo, t) => fetch(API + p, { method: m, headers: { 'content-type': 'image/jpeg', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: cuerpo })
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).token
const venta = await llamar('POST', '/caja', { tipo: 'venta', concepto: 'Boletas', cantidad: 1, valor_unitario: 50000, metodo: 'efectivo' }, T)

const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 390, height: 844 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
const errores = []
p.on('pageerror', (e) => errores.push(e.message))
await p.goto(BASE + '/caja')
const png = await p.evaluate(() => { const l = document.createElement('canvas'); l.width = 2400; l.height = 3200; const x = l.getContext('2d'); x.fillStyle = '#0a7'; x.fillRect(0, 0, 2400, 3200); return l.toDataURL('image/png').split(',')[1] })
const foto = { name: 'recibo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }

// Solo los gastos piden soporte: en una venta no aparece el campo
ok((await p.getByLabel(/Soporte \(opcional\)/).count()) === 0, 'en una venta no se pide soporte')
await p.getByRole('button', { name: 'Gasto', exact: true }).click()
await p.getByLabel('En qué se gastó').fill('Árbitros')
await p.getByLabel('Valor unitario ($)').fill('30000')
await p.getByLabel(/Soporte \(opcional\)/).setInputFiles(foto)
await p.getByRole('button', { name: 'Registrar gasto' }).click()
await p.getByRole('button', { name: 'Ver soporte' }).waitFor()
ok(true, 'al registrar el gasto se adjunta la foto y queda con "Ver soporte"')
ok((await p.getByRole('button', { name: 'Subir soporte' }).count()) === 0 && (await p.getByLabel(/Soporte \(opcional\)/).inputValue() === ''), 'el campo queda vacío para el siguiente gasto')
await p.getByRole('button', { name: 'Ver soporte' }).click()
const img = p.getByAltText('Comprobante del gasto')
await img.waitFor()
const dim = await img.evaluate(async (i) => { await i.decode(); return [i.naturalWidth, i.naturalHeight] })
ok(dim[0] === 1200 && dim[1] === 1600, 'se ve en pantalla y se redujo a 1600 px (' + dim + ')')
ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde')
p.once('dialog', (d) => d.accept())
await p.getByRole('dialog').getByRole('button', { name: 'Eliminar' }).click()
await p.getByRole('button', { name: 'Subir soporte' }).waitFor()
ok(true, 'se puede eliminar el soporte')

// Gasto registrado sin soporte: se le sube después (PDF)
await p.getByLabel('En qué se gastó').fill('Balones')
await p.getByLabel('Valor unitario ($)').fill('20000')
await p.getByRole('button', { name: 'Registrar gasto' }).click()
await p.getByText('Balones').waitFor()
const subir = p.getByRole('button', { name: 'Subir soporte' })
ok((await subir.count()) === 2, 'los gastos sin soporte muestran "Subir soporte"; la venta no')
await p.getByLabel('Archivo del soporte').last().setInputFiles({ name: 'recibo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%prueba\n') })
await p.getByRole('button', { name: 'Ver soporte' }).waitFor()
ok(true, 'a un gasto ya registrado se le puede subir un PDF')

const caja = await llamar('GET', '/caja', null, T)
const gastos = caja.dias.flatMap((d) => d.movimientos).filter((m) => m.tipo === 'gasto')
const conSop = gastos.find((g) => g.soporte)
const url = `/caja/${conSop.id}/soporte`
ok(gastos.length === 2 && gastos.filter((g) => g.soporte).length === 1, 'la API informa qué gastos tienen soporte')
ok((await crudo('PUT', `/caja/${venta.id}/soporte`, '%PDF-1.4', T)).status === 404, 'una venta no admite soporte')
ok((await crudo('PUT', url, '<html><script>alert(1)</script>', T)).status === 415, 'rechaza lo que no es foto ni PDF')
ok((await crudo('PUT', url, Buffer.alloc(5 * 1024 * 1024 + 10, 0xff), T)).status === 413, 'rechaza más de 5 MB')
ok((await crudo('GET', url, undefined, TM)).status === 403 && (await crudo('GET', url)).status === 401, 'solo admin y ventas pueden verlo')
ok((await crudo('GET', url, undefined, T)).headers.get('content-type') === 'application/pdf', 'se sirve con su tipo real')
await llamar('DELETE', `/caja/${conSop.id}`, null, T)
ok((await crudo('GET', url, undefined, T)).status === 404, 'al eliminar el gasto se elimina el soporte')

// Gastos de inscripciones: mismo soporte
await p.goto(BASE + '/inscripciones')
await p.getByRole('button', { name: /Registrar gasto/ }).click()
await p.getByLabel('En qué se gastó').fill('Premios')
await p.getByLabel('Valor unitario ($)').fill('10000')
await p.getByLabel(/Soporte \(opcional\)/).setInputFiles(foto)
await p.getByRole('button', { name: 'Guardar gasto' }).click()
await p.getByRole('button', { name: 'Ver soporte' }).waitFor()
ok(true, 'en los gastos de inscripciones también se adjunta el soporte')
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

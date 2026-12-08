// Soporte (foto o PDF) de los abonos a proveedores.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json() }
const crudo = (m, p, cuerpo, t) => fetch(API + p, { method: m, headers: { 'content-type': 'image/jpeg', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: cuerpo })
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).token
await llamar('POST', '/compras', { proveedor: 'Jose Navarro', items: [{ producto: 'Gatorade', cantidad: 12, precio: 38000 }] }, T)

const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 390, height: 844 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
// Una foto grande de prueba, como la de un celular
await p.goto(BASE + '/compras')
const png = await p.evaluate(() => { const l = document.createElement('canvas'); l.width = 3000; l.height = 4000; const x = l.getContext('2d'); x.fillStyle = '#7b2d8e'; x.fillRect(0, 0, 3000, 4000); x.fillStyle = '#fff'; x.font = '200px sans-serif'; x.fillText('Nequi $1.000.000', 300, 2000); return l.toDataURL('image/png').split(',')[1] })
const foto = { name: 'comprobante.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }

await p.getByRole('button', { name: 'Abonar' }).click()
await p.getByLabel('Valor del abono ($)').fill('100000')
await p.getByLabel(/Soporte \(opcional\)/).setInputFiles(foto)
await p.getByRole('button', { name: 'Registrar abono' }).click()
await p.getByRole('button', { name: 'Ver soporte' }).waitFor()
ok(true, 'al registrar el abono se puede adjuntar la foto')
await p.getByRole('button', { name: 'Ver soporte' }).click()
const img = p.getByAltText('Comprobante del abono')
await img.waitFor()
const dim = await img.evaluate(async (i) => { await i.decode(); return [i.naturalWidth, i.naturalHeight] })
ok(dim[0] === 1200 && dim[1] === 1600, 'se ve en pantalla y la foto se redujo a 1600 px (' + dim + ')')
ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde')
p.once('dialog', (d) => d.accept())
await p.getByRole('dialog').getByRole('button', { name: 'Eliminar' }).click()
await p.getByRole('button', { name: 'Subir soporte' }).waitFor()
ok(true, 'se puede eliminar el soporte')
await p.getByLabel('Archivo del soporte').setInputFiles({ name: 'recibo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%prueba\n') })
await p.getByRole('button', { name: 'Ver soporte' }).click()
await p.getByText('El soporte es un PDF').waitFor()
ok(true, 'a un abono ya registrado se le puede subir un PDF')
await p.getByRole('button', { name: 'Cerrar soporte' }).click()

const abono = (await llamar('GET', '/compras', null, T)).compras[0].abonos[0]
const url = `/abonos-compra/${abono.id}/soporte`
ok((await crudo('PUT', url, '<html><script>alert(1)</script>', T)).status === 415, 'rechaza lo que no es foto ni PDF, aunque diga que es imagen')
ok((await crudo('PUT', url, Buffer.alloc(5 * 1024 * 1024 + 10, 0xff), T)).status === 413, 'rechaza más de 5 MB')
ok((await crudo('GET', url, undefined, TM)).status === 403 && (await crudo('GET', url)).status === 401, 'solo admin y ventas pueden verlo')
ok((await crudo('GET', url, undefined, T)).headers.get('content-type') === 'application/pdf', 'se sirve con su tipo real')
await llamar('DELETE', `/abonos-compra/${abono.id}`, null, T)
ok((await crudo('GET', url, undefined, T)).status === 404, 'al eliminar el abono se elimina el soporte')
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

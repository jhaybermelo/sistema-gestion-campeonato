// Reportes PDF del administrador: tabla, goleadores y tarjetas.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.json() }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
await llamar('PUT', '/config', { ...(await llamar('GET', '/config', null, T)), valor_amarilla: 5000 }, T)
const libre = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const sub17 = await llamar('POST', '/categorias', { nombre: 'Sub 17' }, T)
const equipo = async (nombre, cat) => {
  const e = await llamar('POST', '/equipos', { nombre, categoria_id: cat.id }, T)
  for (let i = 1; i <= 6; i++) await llamar('POST', `/equipos/${e.id}/jugadores`, { nombre: `${nombre} Jugador ${i}`, numero: i }, T)
  return e
}
const jugar = async (a, b) => {
  const m = await llamar('POST', '/partidos', { local_id: a.id, visitante_id: b.id, fecha: '2026-12-06', hora: '19:00', fase: 'grupos' }, T)
  await llamar('POST', `/partidos/${m.id}/iniciar`, null, T)
  const d = await llamar('GET', `/partidos/${m.id}`, null, T)
  for (const [lado, tipo] of [['local', 'gol'], ['local', 'gol'], ['visitante', 'gol'], ['visitante', 'amarilla']]) {
    await llamar('POST', `/partidos/${m.id}/eventos`, { tipo, equipo_id: d[lado].id, pj_id: d[lado].jugadores[0].id }, T)
  }
  await llamar('POST', `/partidos/${m.id}/pausar`, null, T)
  await llamar('POST', `/partidos/${m.id}/finalizar`, null, T)
}
await jugar(await equipo('Halcones', libre), await equipo('Tigres', libre))
await jugar(await equipo('Pumas', sub17), await equipo('Lobos', sub17))
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).token

const br = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, w = 1000) => {
  const c = await br.newContext({ viewport: { width: w, height: 900 } })
  if (token) await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), token)
  const p = await c.newPage(); p.on('pageerror', (e) => errores.push(e.message)); return p
}
const texto = async (p) => (await p.locator('body').innerText()).replace(/\s+/g, ' ')

const p = await abrir(T)
for (const [ruta, esperado] of [['/tabla', /TABLA DE POSICIONES/i], ['/estadisticas', /GOLEADORES Y VALLA MENOS VENCIDA/i], ['/tarjetas', /TARJETAS PENDIENTES DE PAGO/i]]) {
  await p.goto(BASE + ruta)
  const enlace = p.getByRole('link', { name: /Reporte/ })
  const [r] = await Promise.all([p.context().waitForEvent('page'), enlace.click()])
  await r.getByText(esperado).first().waitFor()
  const t = await texto(r)
  ok((ruta === '/tarjetas' ? /Tigres/ : /Halcones/).test(t) && /Imprimir \/ Guardar PDF/.test(t), `${ruta}: el administrador abre su reporte`)
  await r.emulateMedia({ media: 'print' })
  ok(!/Imprimir/.test(await texto(r)), `${ruta}: al imprimir no salen los controles`)
  const pdf = await r.pdf({ path: `shots/rep${ruta.replace('/', '-')}.pdf`, format: 'A4' })
  ok(pdf.length > 5000, `${ruta}: genera el PDF (${pdf.length} bytes)`)
  await r.close()
}
await p.goto(BASE + `/estadisticas/reporte?cat=${sub17.id}`)
await p.getByText(/Sub 17 · Goleadores/i).waitFor()
let t = await texto(p)
ok(/Pumas Jugador 1/.test(t) && !/Halcones/.test(t), 'goleadores filtrado por categoría')
await p.goto(BASE + '/estadisticas/reporte')
await p.getByText(/Libre · Goleadores/i).waitFor()
t = await texto(p)
ok(/Libre · Goleadores/i.test(t) && /Sub 17 · Goleadores/i.test(t) && /Valla menos vencida/i.test(t), 'con «Todas» sale una clasificación por categoría')
await p.goto(BASE + `/tabla/reporte?cat=${libre.id}`)
await p.getByText('Halcones').waitFor()
ok(!/Pumas/.test(await texto(p)), 'tabla filtrada por categoría')

for (const [quien, tk] of [['planillero', TM], ['sin usuario', null]]) {
  const q = await abrir(tk)
  let visto = false
  for (const ruta of ['/tabla/reporte', '/estadisticas/reporte', '/tarjetas/reporte']) {
    await q.goto(BASE + ruta); await q.waitForTimeout(900)
    if (/Imprimir \/ Guardar PDF/.test(await texto(q))) visto = true
  }
  await q.goto(BASE + '/tabla'); await q.getByText('Halcones').waitFor()
  ok(!visto && await q.getByRole('link', { name: /Reporte/ }).count() === 0, `${quien}: sin reportes ni botón`)
}
const m = await abrir(T, 360)
for (const ruta of ['/tabla', '/estadisticas', '/tabla/reporte', '/estadisticas/reporte']) {
  await m.goto(BASE + ruta); await m.getByText('Halcones').first().waitFor()
  ok(await m.evaluate(() => document.documentElement.scrollWidth) <= 360, `móvil ${ruta}: sin desborde`)
}
ok(!errores.length, 'sin errores de JavaScript ' + errores.join(' | '))
await br.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

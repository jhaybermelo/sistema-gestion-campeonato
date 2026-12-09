// Los filtros van en la dirección: un enlace enviado abre la pantalla ya filtrada.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.json() }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
const libre = await llamar('POST', '/categorias', { nombre: 'Libre', valor_inscripcion: 100000 }, T)
const sub17 = await llamar('POST', '/categorias', { nombre: 'Sub 17', valor_inscripcion: 100000 }, T)
await llamar('POST', '/equipos', { nombre: 'Halcones', categoria_id: libre.id }, T)
await llamar('POST', '/equipos', { nombre: 'Tigres', categoria_id: sub17.id }, T)

const br = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, w = 390) => {
  const c = await br.newContext({ viewport: { width: w, height: 850 }, permissions: ['clipboard-read', 'clipboard-write'] })
  if (token) await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), token)
  const p = await c.newPage(); p.on('pageerror', (e) => errores.push(e.message)); return p
}
const url = (p) => { const u = new URL(p.url()); return u.pathname + u.search }
const main = async (p) => (await p.locator('main').innerText()).replace(/\s+/g, ' ')

const p = await abrir(null)
await p.goto(BASE + '/tabla')
await p.getByText('Halcones').waitFor()
await p.locator('main select').selectOption(String(sub17.id))
await p.waitForURL(`**/tabla?cat=${sub17.id}`)
ok(true, 'al elegir la categoría queda en la dirección: ' + url(p))
await p.getByRole('button', { name: 'Compartir' }).click()
await p.getByText('Enlace copiado').waitFor()
const copiado = await p.evaluate(() => navigator.clipboard.readText())
ok(copiado.endsWith(`/tabla?cat=${sub17.id}`), '«Compartir» copia el enlace filtrado')
ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde')

const q = await abrir(null)
await q.goto(copiado)
await q.getByText('Tigres').waitFor()
ok(await q.locator('main select').inputValue() === String(sub17.id) && !/Halcones/.test(await main(q)), 'otra persona abre el enlace y ve solo esa categoría')
await q.getByRole('link', { name: 'Tarjetas' }).click()
await q.waitForURL(`**/tarjetas?cat=${sub17.id}`)
ok(true, 'al pasar a Tarjetas se conserva la categoría')
await q.locator('main select').nth(1).selectOption('todas')
await q.getByPlaceholder('Nombre o equipo').fill('tig')
await q.waitForURL(/q=tig/)
ok(url(q) === `/tarjetas?cat=${sub17.id}&estado=todas&q=tig`, 'tarjetas guarda categoría, estado y búsqueda: ' + url(q))
await q.reload(); await q.getByPlaceholder('Nombre o equipo').waitFor()
ok(await q.getByPlaceholder('Nombre o equipo').inputValue() === 'tig' && await q.locator('main select').nth(1).inputValue() === 'todas', 'al recargar siguen los filtros')
await q.locator('main select').nth(0).selectOption('')
ok(url(q) === '/tarjetas?estado=todas&q=tig', 'quitar la categoría la saca de la dirección')

const a = await abrir(T, 1100)
await a.goto(BASE + `/estadisticas?cat=${libre.id}`)
await a.locator('main select').waitFor()
await a.waitForTimeout(500)
ok(await a.locator('main select').inputValue() === String(libre.id), 'goleadores abre filtrado')
await a.goto(BASE + `/derrotero?cat=${sub17.id}`)
await a.locator('main select').first().waitFor()
await a.waitForTimeout(800)
ok(await a.locator('main select').first().inputValue() === String(sub17.id) && url(a) === `/derrotero?cat=${sub17.id}`, 'derrotero respeta la categoría del enlace')
await a.goto(BASE + `/inscripciones?cat=${sub17.id}`)
await a.getByText('Tigres').waitFor()
ok(!/Halcones/.test(await main(a)), 'inscripciones abre filtrado')
await a.goto(BASE + `/equipos?cat=${sub17.id}`)
await a.getByText('Tigres').first().waitFor()
await a.getByText('Tigres').first().click()
await a.waitForURL(/equipo=/)
ok(url(a).includes(`cat=${sub17.id}`), 'equipos: al abrir un equipo no se pierde el filtro: ' + url(a))
ok(!errores.length, 'sin errores de JavaScript ' + errores.join(' | '))
await br.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

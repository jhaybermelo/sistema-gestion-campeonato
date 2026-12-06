// Saque inicial: se marca quién saca primero y la planilla indica quién saca en el segundo tiempo (solo informativo).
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

const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const cat = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const a = await llamar('POST', '/equipos', { nombre: 'Alfa', categoria_id: cat.id }, T)
const b = await llamar('POST', '/equipos', { nombre: 'Beta', categoria_id: cat.id }, T)
const par = await llamar('POST', '/partidos', { local_id: a.id, visitante_id: b.id, fecha: '2026-12-10', hora: '19:00', fase: 'grupos' }, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } })
await ctx.addInitScript((tk) => localStorage.setItem('pitazo_token', tk), T)
const p = await ctx.newPage()
await p.goto(BASE + `/partidos/${par.id}`)
await p.getByText('Saque inicial:').first().waitFor()
ok(!/Saca en el 2º tiempo/.test(await p.locator('main').innerText()), 'sin marcar no se muestra quién saca en el segundo tiempo')
await p.getByRole('button', { name: 'Beta', exact: true }).first().click()
await p.getByText(/Saca en el 2º tiempo: Alfa/).waitFor()
ok(true, 'si saca Beta, en el 2º tiempo saca Alfa')
ok((await llamar('GET', `/partidos/${par.id}`, null, T)).saque_inicial_id === b.id, 'el saque queda guardado en el servidor')
await p.getByRole('button', { name: 'Alfa', exact: true }).first().click()
await p.getByText(/Saca en el 2º tiempo: Beta/).waitFor()
ok(true, 'se puede cambiar el saque inicial')
await p.getByRole('button', { name: 'Alfa', exact: true }).first().click()
await p.getByText(/Saca en el 2º tiempo/).waitFor({ state: 'detached' })
ok(true, 'tocar de nuevo al equipo quita la marca')
await p.screenshot({ path: 'shots/saque.png' }).catch(() => {})
await browser.close()
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK')
process.exit(fallas ? 1 : 0)

// Goleadores: al tocar un jugador se ve de dónde salen sus goles (día, rival, fase y minuto), con y sin usuario.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json() }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token

const cat = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const eq = {}
for (const n of ['Alfa', 'Beta']) {
  eq[n] = await llamar('POST', '/equipos', { nombre: n, categoria_id: cat.id }, T)
  for (let i = 1; i <= 5; i++) await llamar('POST', `/equipos/${eq[n].id}/jugadores`, { nombre: `${n} Jugador ${i}`, numero: i }, T)
}
const jugar = async (fecha, fase, goles) => {
  const m = await llamar('POST', '/partidos', { local_id: eq.Alfa.id, visitante_id: eq.Beta.id, fecha, fase }, T)
  await llamar('POST', `/partidos/${m.id}/iniciar`, null, T)
  const d = await llamar('GET', `/partidos/${m.id}`, null, T)
  for (const [lado, num, cant] of goles) {
    const pj = d[lado].jugadores.find((j) => j.numero === num).id
    for (let k = 0; k < cant; k++) await llamar('POST', `/partidos/${m.id}/eventos`, { tipo: 'gol', equipo_id: d[lado].id, pj_id: pj }, T)
  }
  await llamar('POST', `/partidos/${m.id}/pausar`, null, T); await llamar('POST', `/partidos/${m.id}/finalizar`, null, T)
}
await jugar('2026-12-01', 'grupos', [['local', 1, 2], ['visitante', 1, 1]])
await jugar('2026-12-08', 'semifinal', [['local', 1, 1]])

const browser = await chromium.launch({ channel: 'msedge' })
const errores = []
for (const conUsuario of [false, true]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } })
  if (conUsuario) await ctx.addInitScript((t) => localStorage.setItem('pitazo_token', t), T)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message))
  const etiqueta = conUsuario ? 'con usuario' : 'sin usuario'
  await p.goto(BASE + '/estadisticas'); await p.getByRole('link', { name: 'Alfa Jugador 1' }).first().waitFor()
  await p.getByRole('link', { name: 'Alfa Jugador 1' }).first().click()
  await p.getByRole('heading', { name: /Alfa Jugador 1/ }).waitFor()
  const t = (await p.locator('main').innerText()).replace(/\s+/g, ' ')
  ok(/3 goles/.test(t) && /Beta/.test(t) && /Semifinal/i.test(t) && /Grupos/i.test(t), `${etiqueta}: el detalle muestra los 3 goles con rival y fase (` + t.slice(0, 160) + ')')
  ok(await p.locator('tbody tr').count() === 3, `${etiqueta}: una fila por gol`)
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), `${etiqueta}: sin desborde en el celular`)
  if (conUsuario) await p.screenshot({ path: 'gd-movil.png', fullPage: true })
  await p.getByRole('button', { name: /Goleadores/ }).click()
  await p.waitForURL(/\/estadisticas/)
  ok(true, `${etiqueta}: el botón vuelve a los goleadores`)
  // valla menos vencida: al tocar un equipo se ve a qué partidos corresponden sus goles en contra
  await p.goto(BASE + '/estadisticas'); await p.getByRole('link', { name: 'Beta', exact: true }).first().waitFor()
  await p.getByRole('link', { name: 'Beta', exact: true }).first().click()
  await p.getByRole('heading', { name: /Beta/ }).waitFor()
  const tv = (await p.locator('main').innerText()).replace(/\s+/g, ' ')
  ok(/3 goles en contra en 2 partidos/.test(tv) && /Alfa/.test(tv) && /Semifinal/i.test(tv) && await p.locator('tbody tr').count() === 2, `${etiqueta}: la valla de Beta detalla sus 3 goles en contra en 2 partidos (` + tv.slice(0, 150) + ')')
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), `${etiqueta}: la valla se ve sin desborde`)
  if (conUsuario) await p.screenshot({ path: 'gd-valla-movil.png', fullPage: true })
  await ctx.close()
}
await browser.close()
ok(errores.length === 0, 'sin errores de JavaScript ' + errores.join(' | '))
console.log(fallas ? `\n${fallas} FALLAS` : '\nGOLEADOR DETALLE OK'); process.exit(fallas ? 1 : 0)

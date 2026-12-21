// Programar los cruces de eliminación directa desde la página Cruces.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const llamar = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(m + p + ' ' + r.status + ' ' + await r.text()); return r.status === 204 ? null : r.json() }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).token

async function categoria(nombre) {
  const cid = (await llamar('POST', '/categorias', { nombre, num_grupos: 2 }, T)).id
  const e = {}
  for (const g of 'AB') for (const n of [1, 2]) {
    e[g + n] = (await llamar('POST', '/equipos', { nombre: `${nombre} ${g}${n}`, categoria_id: cid, grupo: g }, T)).id
    await llamar('POST', `/equipos/${e[g + n]}/jugadores`, { nombre: `J${g}${n}`, numero: n }, T)
  }
  return { cid, e }
}
async function jugar(a, b) {
  const p = await llamar('POST', '/partidos', { local_id: a, visitante_id: b, fecha: '2026-12-12' }, T)
  await llamar('POST', `/partidos/${p.id}/iniciar`, null, T)
  const d = await llamar('GET', `/partidos/${p.id}`, null, T)
  await llamar('POST', `/partidos/${p.id}/eventos`, { tipo: 'gol', equipo_id: a, pj_id: d.local.jugadores[0].id }, T)
  await llamar('POST', `/partidos/${p.id}/finalizar`, null, T)
}
const L = await categoria('Libre')
await jugar(L.e.A1, L.e.A2); await jugar(L.e.B1, L.e.B2)   // grupos terminados: semis A1-B2 y B1-A2
const M = await categoria('Master')                           // sin partidos de grupos: cruces sin definir

const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 390, height: 844 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
const errores = []
p.on('pageerror', (e) => errores.push(e.message))
await p.goto(BASE + '/cruces')
const libre = p.getByRole('region', { name: 'Libre', exact: true })
await libre.getByText('Semifinal 1').first().waitFor()
const botones = libre.getByRole('button', { name: /Programar este cruce/ })
ok((await botones.count()) === 2, 'los dos cruces definidos de Libre ofrecen "Programar este cruce"')
ok((await p.getByRole('region', { name: 'Master', exact: true }).getByRole('button', { name: /Programar este cruce/ }).count()) === 0, 'un cruce sin equipos definidos no se puede programar')

await botones.first().click()
const dlg = p.getByRole('dialog', { name: 'Programar cruce' })
await dlg.waitFor()
ok(await dlg.getByText('todavía es provisional').count() === 0, 'con los grupos terminados no hay aviso de provisional')
await dlg.getByLabel('Día').fill('2026-12-27')
await dlg.getByLabel('Hora (opcional)').fill('15:30')
await dlg.getByLabel('Cancha (opcional)').fill('Cancha 1')
await dlg.getByRole('button', { name: 'Programar partido' }).click()
await libre.getByRole('link', { name: 'Abrir partido' }).waitFor()
const ps = await llamar('GET', '/partidos', null, T)
const semi = ps.find((x) => x.fase === 'semifinal')
ok(semi && semi.local_id === L.e.A1 && semi.visitante_id === L.e.B2 && semi.fecha === '2026-12-27' && semi.hora === '15:30' && semi.cancha === 'Cancha 1' && semi.jornada === 'Semifinal 1',
   'se creó la semifinal 1 con los equipos del cruce, su día, hora, cancha y jornada')
ok((await botones.count()) === 1, 'el cruce programado ya no ofrece programar otra vez')
ok(await libre.getByText('Cancha 1').count() === 1 && await libre.getByText(/27\/12\/2026 15:30/).count() === 1, 'el cruce muestra su fecha y cancha')

// Reprogramar desde el cruce
await libre.getByRole('button', { name: /Reprogramar/ }).click()
const rep = p.getByRole('dialog', { name: 'Reprogramar partido' })
await rep.getByLabel('Hora (opcional)').fill('18:00')
await rep.getByRole('button', { name: 'Guardar cambios' }).click()
await libre.getByText(/27\/12\/2026 18:00/).waitFor()
ok(true, 'se puede reprogramar desde el cruce')

// Partido creado que ya no coincide con ningún cruce
await llamar('POST', '/partidos', { local_id: M.e.A1, visitante_id: M.e.A2, fecha: '2026-12-28', fase: 'semifinal' }, T)
await p.reload()
await p.getByText('ya no coincide con ningún cruce').waitFor()
ok(true, 'un partido de la fase que no coincide con los cruces se avisa')

ok((await llamar('GET', '/cruces', null, TM)).length === 2, 'el planillero ve los cruces')
const pm = await c.newPage()
await pm.addInitScript((x) => localStorage.setItem('pitazo_token', x), TM)
await pm.goto(BASE + '/cruces')
await pm.getByRole('region', { name: 'Libre', exact: true }).getByText('Semifinal 1').first().waitFor()
ok((await pm.getByRole('button', { name: /Programar este cruce|Reprogramar/ }).count()) === 0, 'solo el administrador ve los botones de programar')
const pub = await b.newPage({ viewport: { width: 390, height: 844 } })
await pub.goto(BASE + '/cruces')
await pub.getByRole('region', { name: 'Libre', exact: true }).getByText('Semifinal 1').first().waitFor()
ok((await pub.getByRole('button', { name: /Programar|Reprogramar/ }).count()) === 0 && (await pub.getByRole('link', { name: 'Abrir partido' }).count()) === 0, 'sin usuario no hay botones ni enlaces a partidos')
ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde')
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

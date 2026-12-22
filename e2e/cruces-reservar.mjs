// Programar llaves que todavía no tienen equipos («Ganador llave 1 vs Ganador llave 2») y sacarlas en la programación.
import { chromium } from 'playwright-core'
const BASE = 'http://localhost:8001', API = 'http://127.0.0.1:8001/api'
let fallas = 0
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++ }
const crudo = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); let d = null; try { d = await r.json() } catch {} return { status: r.status, datos: d } }
const llamar = async (m, p, b, t) => { const r = await crudo(m, p, b, t); if (r.status >= 400) throw new Error(m + p + ' ' + r.status + ' ' + JSON.stringify(r.datos)); return r.datos }
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: process.env.ADMIN_PASSWORD })).token
await llamar('POST', '/usuarios', { usuario: 'mesa1', nombre: 'Mesa', password: 'Clave-12345', rol: 'planillero' }, T)
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa1', password: 'Clave-12345' })).token

async function categoria(nombre, grupos) {
  const cid = (await llamar('POST', '/categorias', { nombre, num_grupos: grupos.length }, T)).id
  const e = {}
  for (const g of grupos) for (const n of [1, 2]) {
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
const S = await categoria('Segunda', 'ABCD')   // 4 grupos: cuartos, semifinales y final
const L = await categoria('Libre', 'AB')       // 2 grupos

const b = await chromium.launch({ channel: 'msedge', headless: true })
const c = await b.newContext({ viewport: { width: 1100, height: 900 } })
await c.addInitScript((x) => localStorage.setItem('pitazo_token', x), T)
const p = await c.newPage()
const errores = []
p.on('pageerror', (e) => errores.push(e.message))
await p.goto(BASE + '/cruces')
const seg = p.getByRole('region', { name: 'Segunda', exact: true })
await seg.getByText('Llave 1').first().waitFor()
ok((await seg.getByRole('button', { name: 'Programar (equipos por definir)' }).count()) === 4 + 2 + 1, 'las 7 llaves de Segunda (cuartos, semifinales y final) se pueden programar aunque no tengan equipos')

// Semifinal 1 de Segunda: «Ganador llave 1 vs Ganador llave 2»
await seg.getByRole('button', { name: 'Programar (equipos por definir)' }).nth(4).click()
const dlg = p.getByRole('dialog', { name: 'Programar cruce' })
ok(await dlg.getByText('Ganador llave 1').count() > 0 && await dlg.getByText('Ganador llave 2').count() > 0 && await dlg.getByText('todavía no están definidos').count() === 1, 'la ventana muestra «Ganador llave 1 vs Ganador llave 2» y explica que se reserva el horario')
await dlg.getByLabel('Día').fill('2026-12-29')
await dlg.getByLabel('Hora (opcional)').fill('19:00')
await dlg.getByLabel('Cancha (opcional)').fill('Cancha 2')
await dlg.getByRole('button', { name: 'Guardar horario' }).click()
await seg.getByText(/29\/12\/2026 19:00 · reservado/).waitFor()
ok(true, 'la llave queda con su día y hora reservados')
ok((await llamar('GET', '/partidos', null, T)).length === 0, 'no se creó ningún partido todavía')

// Una de cuartos también
await seg.getByRole('button', { name: 'Programar (equipos por definir)' }).first().click()
await dlg.getByLabel('Día').fill('2026-12-27')
await dlg.getByLabel('Hora (opcional)').fill('16:00')
await dlg.getByRole('button', { name: 'Guardar horario' }).click()
await seg.getByText(/27\/12\/2026 16:00 · reservado/).waitFor()

const prog = await llamar('GET', '/cruces/programacion', null, T)
const sf = prog.find((x) => x.fase === 'semifinal')
ok(prog.length === 2 && sf.local === 'Ganador llave 1' && sf.visitante === 'Ganador llave 2' && sf.cancha === 'Cancha 2' && sf.fase_nombre === 'Semifinal', 'la programación incluye las llaves reservadas con su descripción')
const c1 = prog.find((x) => x.fase === 'cuartos')
ok(c1.local === '1º del grupo A' && c1.visitante === '2º del grupo D', 'una llave de cuartos sin partidos se describe por sus puestos (1º del grupo A vs 2º del grupo D)')

// Programación impresa
const rep = await c.newPage()
await rep.goto(BASE + '/programacion/reporte?desde=2026-12-01')
await rep.locator('td', { hasText: 'Ganador llave 1' }).first().waitFor()
const texto = await rep.locator('body').innerText()
const t = texto.toLowerCase()  // la tabla imprime en mayúsculas
ok(t.includes('ganador llave 2') && t.includes('semifinal') && t.includes('1º del grupo a') && /7:00 p\.m\./.test(t), 'la programación imprimible muestra las llaves por definir con su hora')

// Permisos y validaciones
ok((await crudo('PUT', '/cruces/reserva', { categoria_id: S.cid, fase: 'final', indice: 0, fecha: '2026-12-30' }, TM)).status === 403, 'el planillero no puede reservar horarios')
ok((await crudo('PUT', '/cruces/reserva', { categoria_id: L.cid, fase: 'cuartos', indice: 0, fecha: '2026-12-30' }, T)).status === 400, 'una categoría de 2 grupos no tiene cuartos')
ok((await crudo('PUT', '/cruces/reserva', { categoria_id: S.cid, fase: 'final', indice: 1, fecha: '2026-12-30' }, T)).status === 400, 'no existe una segunda final')
ok((await llamar('GET', '/cruces/programacion', null, TM)).length === 2, 'el planillero ve la programación')

// Reservar y, ya definidos los equipos, crear el partido con ese mismo horario
await p.goto(BASE + '/cruces')
const lib = p.getByRole('region', { name: 'Libre', exact: true })
await lib.getByText('Semifinal 1').first().waitFor()
await lib.getByRole('button', { name: 'Programar (equipos por definir)' }).first().click()
await dlg.getByLabel('Día').fill('2026-12-28')
await dlg.getByLabel('Hora (opcional)').fill('15:30')
await dlg.getByLabel('Cancha (opcional)').fill('Cancha 1')
await dlg.getByRole('button', { name: 'Guardar horario' }).click()
await lib.getByText(/28\/12\/2026 15:30 · reservado/).waitFor()
await jugar(L.e.A1, L.e.A2); await jugar(L.e.B1, L.e.B2)   // se definen los equipos
await p.reload()
await lib.getByRole('button', { name: 'Crear el partido con este horario' }).waitFor()
await lib.getByRole('button', { name: 'Crear el partido con este horario' }).click()
ok(await dlg.getByLabel('Día').inputValue() === '2026-12-28' && await dlg.getByLabel('Hora (opcional)').inputValue() === '15:30' && await dlg.getByLabel('Cancha (opcional)').inputValue() === 'Cancha 1', 'al definirse los equipos, la ventana trae el horario reservado')
await dlg.getByRole('button', { name: 'Programar partido' }).click()
await lib.getByRole('link', { name: 'Abrir partido' }).waitFor()
const semi = (await llamar('GET', '/partidos', null, T)).find((x) => x.fase === 'semifinal')
ok(semi.fecha === '2026-12-28' && semi.hora === '15:30' && semi.cancha === 'Cancha 1' && semi.local_id === L.e.A1 && semi.visitante_id === L.e.B2, 'se creó el partido real con ese horario y los equipos del cruce')
const prog2 = await llamar('GET', '/cruces/programacion', null, T)
ok(!prog2.some((x) => x.categoria_id === L.cid), 'la reserva desaparece (no sale doble en la programación)')

// Quitar un horario reservado
p.once('dialog', (d) => d.accept())
await seg.getByRole('button', { name: 'Quitar horario' }).first().click()
await p.waitForTimeout(800)
ok((await llamar('GET', '/cruces/programacion', null, T)).filter((x) => x.categoria_id === S.cid).length === 1, 'se puede quitar un horario reservado')

// Sin usuario se ve el horario pero no los botones
const pub = await b.newPage({ viewport: { width: 390, height: 844 } })
await pub.goto(BASE + '/cruces')
const pseg = pub.getByRole('region', { name: 'Segunda', exact: true })
await pseg.getByText('Llave 1').first().waitFor()
ok(await pub.getByText(/29\/12\/2026 19:00 · reservado/).count() === 1 && (await pub.getByRole('button', { name: /Programar|Quitar horario|Cambiar/ }).count()) === 0, 'sin usuario se ve el horario reservado, sin botones')
ok(await pub.evaluate(() => document.documentElement.scrollWidth) <= 390, 'móvil: sin desborde')
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await b.close()
console.log(fallas ? fallas + ' FALLAS' : 'TODO OK'); process.exit(fallas ? 1 : 0)

// Tarjetas: valor en Ajustes, aviso y bloqueo en el siguiente partido, vista solo-admin con filtros y pago.
import { chromium } from 'playwright-core'

const BASE = 'http://localhost:8001'
const API = 'http://127.0.0.1:8001/api'
const CLAVE = process.env.ADMIN_PASSWORD
const ok = (c, msg) => { console.log(c ? 'OK   ' : 'FALLA', msg); if (!c) process.exitCode = 1 }
const llamar = async (m, p, b, t) => {
  const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })
  if (!r.ok) throw new Error(m + ' ' + p + ' ' + r.status + ' ' + (await r.text()))
  return r.status === 204 ? null : r.json()
}
const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const abrir = async (token, ancho = 1280) => {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: 1000 }, isMobile: ancho < 600, hasTouch: ancho < 600 })
  await ctx.addInitScript((t) => localStorage.setItem('pitazo_token', t), token)
  const p = await ctx.newPage(); p.on('pageerror', (e) => errores.push(e.message)); p.on('dialog', (d) => d.accept()); return [ctx, p]
}
const texto = async (p) => (await p.locator('main').innerText()).replace(/\s+/g, ' ')

// ============ 1) Ajustes: el admin define el valor de las tarjetas ============
let [ctx, pa] = await abrir(T)
await pa.goto(BASE + '/config')
await pa.getByText('Valor de las tarjetas').waitFor()
await pa.getByText('Tarjeta amarilla ($)').locator('xpath=..').locator('input').fill('5000')
await pa.getByText('Tarjeta azul ($)').locator('xpath=..').locator('input').fill('10000')
await pa.getByText('Tarjeta roja ($)').locator('xpath=..').locator('input').fill('20000')
await pa.getByRole('button', { name: 'Guardar' }).click()
await pa.getByText('Configuración guardada').waitFor()
const cfg = await llamar('GET', '/config', null, T)
ok(cfg.valor_amarilla === 5000 && cfg.valor_azul === 10000 && cfg.valor_roja === 20000, 'Ajustes: valor de la amarilla ($5.000), de la azul ($10.000) y de la roja ($20.000) guardado')
await ctx.close()

// ============ datos: dos categorías, el primer partido con tarjetas ============
const c1 = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
const c2 = await llamar('POST', '/categorias', { nombre: 'Máster' }, T)
const mk = async (n, cat, extra = {}) => {
  const e = await llamar('POST', '/equipos', { nombre: n, categoria_id: cat.id, ...extra }, T)
  for (let i = 1; i <= 6; i++) await llamar('POST', `/equipos/${e.id}/jugadores`, { numero: i, nombre: `${n}${i}` }, T)
  return e
}
const L = await mk('Halcones', c1, { usuario_delegado: { usuario: 'del.hal', nombre: 'Delegado Halcones', password: 'clave-del-hal-1' } })
const V = await mk('Tigres', c1)
const M1 = await mk('Veteranos', c2), M2 = await mk('Leones', c2)
await llamar('POST', '/usuarios', { usuario: 'mesa', nombre: 'Mesa', rol: 'planillero', password: 'clave-mesa-1' }, T)
const jugar = async (a, b, tarjetas) => {
  const m = await llamar('POST', '/partidos', { local_id: a.id, visitante_id: b.id, fecha: '2026-12-01' }, T)
  await llamar('POST', `/partidos/${m.id}/iniciar`, null, T)
  const d = await llamar('GET', `/partidos/${m.id}`, null, T)
  for (const [lado, idx, tipo] of tarjetas) {
    const j = d[lado].jugadores[idx]
    await llamar('POST', `/partidos/${m.id}/eventos`, { tipo, equipo_id: d[lado].id, pj_id: j.id }, T)
  }
  await llamar('POST', `/partidos/${m.id}/pausar`, null, T); await llamar('POST', `/partidos/${m.id}/finalizar`, null, T)
  return m
}
await jugar(L, V, [['local', 0, 'amarilla'], ['local', 1, 'azul'], ['visitante', 2, 'amarilla'], ['visitante', 1, 'roja']])
await jugar(M1, M2, [['local', 0, 'azul']])
const sig = await llamar('POST', '/partidos', { local_id: L.id, visitante_id: V.id, fecha: '2026-12-08' }, T)

// ============ 2) el siguiente partido informa y bloquea (planillero) ============
const TM = (await llamar('POST', '/auth/login', { usuario: 'mesa', password: 'clave-mesa-1' })).token
;[ctx, pa] = await abrir(TM)
await pa.goto(BASE + `/partidos/${sig.id}`)
await pa.getByText('Jugadores con tarjetas pendientes de pago').waitFor()
const aviso = (await pa.getByRole('alert').innerText()).replace(/\s+/g, ' ')
ok(/#1 Halcones1 \(Halcones\): 1 amarilla · debe \$5\.000/.test(aviso), 'el partido avisa: Halcones1 tiene 1 amarilla, debe $5.000')
ok(/#2 Halcones2 \(Halcones\): 1 azul · debe \$10\.000/.test(aviso) && /Tigres3/.test(aviso), 'avisa también la azul de Halcones2 y la amarilla de Tigres3 (rival)')
ok(/#2 Tigres2 \(Tigres\): 1 roja · debe \$20\.000/.test(aviso), 'la roja también tiene su valor ($20.000) y bloquea')
ok(!/Veteranos/.test(aviso), 'no mezcla a jugadores de otra categoría')
ok((await pa.getByText('NO PUEDE JUGAR', { exact: false }).count()) === 4, 'cada jugador sancionado lleva la marca "NO PUEDE JUGAR"')
await pa.getByRole('button', { name: /Editar planilla/ }).first().click()
ok((await pa.locator('input[type=checkbox][disabled]').count()) >= 2, 'en la planilla, la casilla de convocar de los sancionados está bloqueada')
await pa.screenshot({ path: 'tj-partido.png', fullPage: true })
await ctx.close()

// ============ 3) solo administradores ven "Tarjetas" ============
{
  const [c, p] = await abrir(TM)
  await p.goto(BASE + '/partidos'); await p.waitForTimeout(800)
  const n = await p.locator('a[href="/tarjetas"]').count()
  ok(n > 0, 'el planillero encuentra Tarjetas en el menú (solo consulta)')
  await p.goto(BASE + '/tarjetas'); await p.waitForTimeout(800)
  ok(await p.getByRole('button', { name: /Marcar pagada|Pagar todas|Quitar pago/ }).count() === 0 && new URL(p.url()).pathname === '/tarjetas', '/tarjetas es solo de consulta para el planillero')
  await c.close()
}
const TD = (await llamar('POST', '/auth/login', { usuario: 'del.hal', password: 'clave-del-hal-1' })).token
const [cd, pd] = await abrir(TD)
await pd.goto(BASE + '/mi-equipo')
await pd.getByText('Jugadores con tarjetas pendientes de pago').waitFor()
const txtD = await texto(pd)
ok(/Halcones1: 1 amarilla · debe \$5\.000/.test(txtD) && !/Tigres3/.test(txtD), 'el delegado ve en "Mi equipo" solo las tarjetas pendientes de SU equipo')
ok((await pd.locator('a[href="/tarjetas"]').count()) > 0, 'el delegado encuentra Tarjetas en el menú (solo consulta)')
await cd.close()

// ============ 4) vista del administrador ============
;[ctx, pa] = await abrir(T)
await pa.goto(BASE + '/tarjetas')
await pa.getByRole('heading', { name: 'Tarjetas' }).waitFor()
await pa.getByText('Halcones1').first().waitFor()
let txt = await texto(pa)
ok(/Halcones1/.test(txt) && /Tigres3/.test(txt) && /Veteranos1/.test(txt), 'lista a los jugadores con tarjetas pendientes (de todas las categorías)')
ok(/Por cobrar \$50\.000/.test(txt) && /Jugadores bloqueados 5/.test(txt), 'resumen: por cobrar $50.000 y 5 jugadores bloqueados (' + txt.match(/Por cobrar.{0,60}/)?.[0] + ')')
await pa.screenshot({ path: 'tj-admin.png', fullPage: true })
// Reporte (PDF / JSON)
await pa.getByRole('link', { name: /Reporte \(PDF \/ JSON\)/ }).waitFor()
const rp = await ctx.newPage()
await rp.goto(BASE + '/tarjetas/reporte?estado=pendientes')
await rp.getByRole('button', { name: 'Descargar JSON' }).waitFor()
const tr = (await rp.locator('body').innerText()).replace(/\s+/g, ' ')
ok(/TARJETAS PENDIENTES DE PAGO/.test(tr) && /Halcones1/.test(tr) && /Total · 5 jugadores/.test(tr) && /Pendiente de pago/.test(tr) && !/\$|Debe|Valor|cobrar|cobrado/i.test(tr), 'el reporte lista a los 5 jugadores, con su estado y SIN precios')
const [dj] = await Promise.all([rp.waitForEvent('download'), rp.getByRole('button', { name: 'Descargar JSON' }).click()])
const jj = JSON.parse((await import('node:fs')).readFileSync(await dj.path(), 'utf8'))
ok(dj.suggestedFilename() === 'tarjetas-pendientes.json' && jj.tipo === 'tarjetas' && jj.jugadores.length === 5 && !/valor|debe|cobr/i.test(JSON.stringify(jj)) && jj.jugadores.every((j) => j.al_dia === false), 'el JSON trae 5 jugadores, sin precios')
await rp.close()
await pa.locator('select').first().selectOption({ label: 'Máster' })
await pa.waitForFunction(() => { const t = document.querySelector('main').innerText; return t.includes('Veteranos1') && !t.includes('Halcones1') })
ok(true, 'filtrar por categoría "Máster" muestra solo a Veteranos1')
await pa.locator('select').first().selectOption({ label: 'Libre' })
await pa.waitForFunction(() => { const t = document.querySelector('main').innerText; return t.includes('Halcones1') && !t.includes('Veteranos1') })
ok(true, 'y por "Libre" solo a los de Libre')
await pa.locator('select').nth(2).selectOption({ label: 'Tigres' })
await pa.waitForFunction(() => { const t = document.querySelector('main').innerText; return t.includes('Tigres3') && !t.includes('Halcones1') })
ok(/eq=\d+/.test(pa.url()), 'filtrar por equipo "Tigres" muestra solo a sus jugadores y queda en la URL')
await pa.locator('select').nth(2).selectOption({ label: 'Todos' })
await pa.waitForFunction(() => document.querySelector('main').innerText.includes('Halcones1'))
await pa.getByPlaceholder('Nombre, número o equipo').fill('tigres')
await pa.waitForFunction(() => { const t = document.querySelector('main').innerText; return t.includes('Tigres3') && !t.includes('Halcones1') })
ok(true, 'la búsqueda por equipo funciona')
await pa.getByPlaceholder('Nombre, número o equipo').fill('')
await pa.waitForFunction(() => document.querySelector('main').innerText.includes('Halcones1'))
await pa.locator('.card', { hasText: 'Halcones1' }).filter({ hasText: 'Marcar pagada' }).first().getByRole('button', { name: 'Marcar pagada' }).click()
await pa.getByText('Tarjeta marcada como pagada').waitFor()
await pa.waitForFunction(() => !document.querySelector('main').innerText.includes('Halcones1'))
ok(true, 'al marcar la amarilla como pagada, Halcones1 sale de "Pendientes"')
await pa.locator('select').nth(1).selectOption({ label: 'Pagadas' })
await pa.waitForFunction(() => document.querySelector('main').innerText.includes('Halcones1'))
const tp = await texto(pa)
ok(/Pagada · /.test(tp) && /Al día/.test(tp), 'en "Pagadas" aparece con su fecha y como "Al día"')
await pa.screenshot({ path: 'tj-pagadas.png', fullPage: true })
await ctx.close()

// ============ 5) efecto en el partido siguiente ============
;[ctx, pa] = await abrir(TM)
await pa.goto(BASE + `/partidos/${sig.id}`)
await pa.getByText('Jugadores con tarjetas pendientes de pago').waitFor()
const aviso2 = (await pa.getByRole('alert').innerText()).replace(/\s+/g, ' ')
ok(!/Halcones1/.test(aviso2) && /Halcones2/.test(aviso2), 'tras el pago, Halcones1 deja de figurar como bloqueado (Halcones2 sigue)')
await ctx.close()

// ============ 6) se pagan las demás ============
;[ctx, pa] = await abrir(T)
await pa.goto(BASE + '/tarjetas')
await pa.getByText('Halcones2').first().waitFor()
for (const n of ['Halcones2', 'Tigres2', 'Tigres3', 'Veteranos1']) {
  await pa.locator('.card', { hasText: n }).filter({ hasText: 'Marcar pagada' }).first().getByRole('button', { name: 'Marcar pagada' }).click()
  await pa.waitForFunction((x) => !document.querySelector('main').innerText.includes(x), n)
}
await pa.waitForFunction(() => document.querySelector('main').innerText.includes('No hay tarjetas pendientes de pago'))
ok(true, 'pagadas todas: la vista muestra "No hay tarjetas pendientes de pago"')
await ctx.close()
;[ctx, pa] = await abrir(TM)
await pa.goto(BASE + `/partidos/${sig.id}`)
await pa.getByRole('button', { name: /Iniciar partido/ }).waitFor()
ok((await pa.getByText('Jugadores con tarjetas pendientes de pago').count()) === 0, 'ya no hay aviso de tarjetas en el partido')
await ctx.close()

// ============ 7) móvil ============
for (const ruta of ['/tarjetas', '/config']) {
  const [c, p] = await abrir(T, 360)
  await p.goto(BASE + ruta); await p.waitForTimeout(900)
  const w = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  ok(w[0] <= w[1] + 1, `móvil 360 px ${ruta}: sin desborde (${w[0]}/${w[1]})`)
  await c.close()
}
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

// Registro sin señal: el planillero sigue operando con la conexión caída; al volver, todo se envía en orden
// con la hora real. Usa el modo "sin conexión" del navegador (como cuando se va la luz y el router se apaga).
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
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))

const T = (await llamar('POST', '/auth/login', { usuario: 'admin', password: CLAVE })).token
const H = await llamar('POST', '/equipos', { nombre: 'Halcones' }, T)
const G = await llamar('POST', '/equipos', { nombre: 'Tigres' }, T)
for (let i = 1; i <= 6; i++) {
  await llamar('POST', `/equipos/${H.id}/jugadores`, { numero: i, nombre: `Hal${i}` }, T)
  await llamar('POST', `/equipos/${G.id}/jugadores`, { numero: i, nombre: `Tig${i}` }, T)
}
const m = await llamar('POST', '/partidos', { local_id: H.id, visitante_id: G.id, fecha: '2026-12-01' }, T)
const det = () => llamar('GET', `/partidos/${m.id}`, null, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []
const ctx = await browser.newContext({ viewport: { width: 400, height: 900 }, isMobile: true, hasTouch: true })
await ctx.addInitScript((t) => { if (!localStorage.getItem('pitazo_token')) localStorage.setItem('pitazo_token', t) }, T)
const page = await ctx.newPage()
page.on('pageerror', (e) => errores.push(e.message))
page.on('dialog', (d) => d.accept())

const reloj = async () => (await page.locator('.font-mono').first().innerText()).trim()
const marcador = async () => (await page.locator('.tabular-nums').first().innerText()).replace(/\s+/g, '')

// ================= 1) con conexión: se abre el partido, se inicia, un gol =================
await page.goto(BASE + `/partidos/${m.id}`)
await page.getByRole('button', { name: /Iniciar partido/ }).click()
await page.getByRole('button', { name: /Parar/ }).waitFor()
const t0 = Date.now()
await page.getByTitle('Gol', { exact: true }).nth(0).click()
await page.waitForFunction(() => /1-0/.test(document.querySelector('.tabular-nums').innerText.replace(/\s+/g, '')))
ok(true, 'con conexión todo funciona como siempre (gol 1-0)')
// el service worker deja la app lista para abrir sin señal
await page.reload()
await page.getByRole('button', { name: /Parar/ }).waitFor()
await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active, null, { timeout: 8000 }).catch(() => {})
ok(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active), 'el service worker quedó activo (la app abre sin señal)')
await esperar(1500)

// ================= 2) se va la señal =================
await ctx.setOffline(true)
await esperar(500)
//console.log('PROBE', await page.evaluate(() => fetch('/api/config').then((r) => r.status).catch((e) => 'ERR ' + e)))
//console.log('XHR', await page.evaluate(() => new Promise((res) => { const x = new XMLHttpRequest(); x.open('GET', '/api/config'); x.timeout = 4000; x.onload = () => res('load ' + x.status); x.onerror = () => res('error'); x.ontimeout = () => res('timeout'); x.send() })))
//console.log('DIS', await page.getByTitle('Gol', { exact: true }).nth(1).isDisabled())
await page.getByTitle('Gol', { exact: true }).nth(1).click({ timeout: 5000 }); console.log('CLICKED') // Hal2 → la acción falla por red y se guarda en el teléfono
await page.getByText('Sin conexión.').waitFor({ timeout: 10000 }).catch(async (e) => { await page.screenshot({ path: 'fallo.png', fullPage: true }); console.log(await page.evaluate(() => JSON.stringify([localStorage.getItem('pitazo_cola'), document.body.innerText.slice(0, 600)]))); throw e })
ok(true, 'aparece el aviso "Sin conexión"')
const tGol2 = Date.now()
await page.waitForFunction(() => /^2-0/.test(document.querySelector('.tabular-nums').innerText.replace(/\s+/g, '')))
ok((await marcador()).startsWith('2-0'), 'sin señal el marcador se actualiza igual (2-0)')
ok(await page.getByText(/Pendientes de enviar:/).count() === 1, 'indica cuántas acciones están pendientes de enviar')

await esperar(3000)
// 5 faltas a Tig1 → 5.ª = azul automática, sale del partido (todo calculado en el teléfono)
for (let i = 0; i < 5; i++) await page.getByTitle('Falta', { exact: true }).nth(6).click()
await page.waitForFunction(() => document.body.innerText.includes('FUERA'))
ok(true, 'sin señal: la 5.ª falta personal saca al jugador (FUERA) con tarjeta azul automática')
ok(await page.getByText('(5.ª falta personal)').count() === 1, 'y la azul automática aparece en la lista de eventos')
ok(await page.getByTitle('Falta', { exact: true }).nth(6).isDisabled(), 'el jugador expulsado queda bloqueado')

// gol de Tigres y se deshace inmediatamente (aún no se envió: simplemente se descarta)
await page.getByTitle('Gol', { exact: true }).nth(6).isDisabled().then(() => {})
await esperar(4500) // que caduquen los avisos anteriores
await page.getByTitle('Gol', { exact: true }).nth(7).click() // Tig2
await page.waitForFunction(() => /2-1/.test(document.querySelector('.tabular-nums').innerText.replace(/\s+/g, '')))
await page.getByRole('button', { name: 'Deshacer' }).first().click() // el aviso más reciente
await page.waitForFunction(() => /2-0/.test(document.querySelector('.tabular-nums').innerText.replace(/\s+/g, '')))
ok(true, 'un gol registrado sin señal se puede deshacer antes de enviarse (vuelve a 2-0)')

// el cronómetro: parar y reanudar sin señal
const antes = await reloj()
await page.getByRole('button', { name: /Parar/ }).click()
await page.getByRole('button', { name: /Reanudar/ }).waitFor()
await esperar(2500)
const parado1 = await reloj(); await esperar(1500); const parado2 = await reloj()
ok(parado1 === parado2, `sin señal el cronómetro se detiene al pulsar Parar (${parado1})`)
await page.getByRole('button', { name: /Reanudar/ }).click()
await page.getByRole('button', { name: /Parar/ }).waitFor()
await esperar(2500)
ok((await reloj()) !== parado2, 'y vuelve a correr al reanudar')

// tiempo muerto de Halcones sin señal: se bloquea el botón y aparece la cuenta de 60 s
await page.getByRole('button', { name: /Tiempo muerto/ }).first().click()
await page.getByText(/TIEMPO MUERTO/).waitFor()
ok(await page.getByRole('button', { name: /Tiempo muerto \(usado\)/ }).count() === 1, 'sin señal: tiempo muerto con su cuenta de 60 s y el botón queda "(usado)"')

// ================= 3) se recarga la página SIN señal =================
await page.reload()
await page.getByText('Sin conexión.').waitFor({ timeout: 15000 })
ok(true, 'recargar sin señal: la aplicación abre (service worker) y no cierra la sesión')
ok((await marcador()).startsWith('2-0'), 'y conserva lo registrado: marcador 2-0')
ok(await page.getByText(/Pendientes de enviar:/).count() === 1, 'las acciones pendientes siguen guardadas en el teléfono')
await page.screenshot({ path: 'ss-offline.png', fullPage: true })

// ================= 4) mientras tanto, otro equipo/administrador finaliza... no: vuelve la señal =================
const antesServidor = await det()
ok(antesServidor.eventos.length === 1, `el servidor sigue con solo lo enviado con conexión (${antesServidor.eventos.length} evento)`)
await ctx.setOffline(false)
await page.getByText('Conexión recuperada', { exact: false }).waitFor({ timeout: 20000 })
ok(true, 'al volver la señal: aviso "Conexión recuperada: se enviaron todas las acciones"')
await esperar(800)
const d = await det()
const goles = d.eventos.filter((e) => e.tipo === 'gol')
const faltas = d.eventos.filter((e) => e.tipo === 'falta')
ok(goles.length === 2 && d.goles_local === 2 && d.goles_visitante === 0, `el servidor quedó 2-0 sin duplicados (${goles.length} goles)`)
ok(faltas.length === 5, 'las 5 faltas llegaron')
ok(d.eventos.filter((e) => e.tipo === 'azul' && e.motivo === 'quinta_falta').length === 1, 'la azul automática se generó una sola vez')
ok(d.visitante.jugadores.find((j) => j.nombre === 'Tig1').fuera === true, 'Tig1 figura fuera del partido')
ok(d.eventos.filter((e) => e.tipo === 'tiempo_muerto').length === 1, 'el tiempo muerto quedó registrado')
const seg2 = goles[1].segundo, esperado = Math.round((tGol2 - t0) / 1000)
ok(Math.abs(seg2 - esperado) <= 3, `el 2.º gol quedó en el segundo ${seg2} de juego (real ≈ ${esperado}), no en el momento de la sincronización`)
ok(await page.getByText('Sin conexión.').count() === 0 && await page.getByText(/Enviando/).count() === 0, 'los avisos desaparecen')
ok((await page.locator('.tabular-nums').first().innerText()).replace(/\s+/g, '').startsWith('2-0'), 'la pantalla muestra lo que confirmó el servidor (2-0)')

// ================= 5) acción rechazada al reenviar: se avisa claramente =================
await ctx.setOffline(true)
await page.getByTitle('Gol', { exact: true }).nth(2).click() // Hal3, sin señal
await page.getByText('Sin conexión.').waitFor({ timeout: 10000 })
await llamar('POST', `/partidos/${m.id}/pausar`, null, T)
await llamar('POST', `/partidos/${m.id}/finalizar`, null, T) // alguien finaliza el partido desde otro lado
await ctx.setOffline(false)
await page.getByText(/El servidor no pudo aplicar/).waitFor({ timeout: 20000 })
ok(await page.getByText(/ya finalizó/).count() > 0, 'si el servidor rechaza una acción guardada, se muestra cuál y por qué (partido ya finalizado)')
ok((await det()).goles_local === 2, 'y no se aplicó (sigue 2-0)')
await page.getByRole('button', { name: 'Entendido' }).click()
ok(await page.getByText(/El servidor no pudo aplicar/).count() === 0, '"Entendido" limpia el aviso')

// ================= 6) móvil: sin desborde con el aviso =================
await ctx.setOffline(true)
await page.reload()
await page.getByText('Sin conexión.').waitFor({ timeout: 15000 }).catch(() => {})
const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
ok(w[0] <= w[1] + 1, `móvil 400 px con el aviso: sin desborde (${w[0]}/${w[1]})`)
await ctx.setOffline(false)

ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

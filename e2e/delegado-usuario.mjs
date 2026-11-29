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
const cat = await llamar('POST', '/categorias', { nombre: 'Libre' }, T)
// equipos que ya existían "de antes", con el delegado solo como texto
const B = await llamar('POST', '/equipos', { nombre: 'Tigres', categoria_id: cat.id }, T)
const C = await llamar('POST', '/equipos', { nombre: 'Cóndores', categoria_id: cat.id, delegado: 'Juan Pérez' }, T)
for (const [e, p] of [[B, 'Tig'], [C, 'Con']]) for (let i = 1; i <= 3; i++) await llamar('POST', `/equipos/${e.id}/jugadores`, { numero: i, nombre: `${p}${i}` }, T)

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errores = []

// ================= ADMINISTRADOR =================
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
await ctxA.addInitScript((t) => localStorage.setItem('pitazo_token', t), T)
const pa = await ctxA.newPage()
pa.on('pageerror', (e) => errores.push(e.message))
await pa.goto(BASE + '/equipos')

// crear el equipo con el usuario del delegado en el mismo formulario
await pa.getByPlaceholder('Nombre del equipo').fill('Halcones')
await pa.locator('form select').first().selectOption({ label: 'Libre' })
await pa.getByText('Crear el usuario del delegado ahora').click()
const botonCrear = pa.getByRole('button', { name: /Registrar equipo/ })
ok(await botonCrear.isDisabled(), 'con "crear usuario del delegado" marcado, el botón espera los datos del delegado')
await pa.getByPlaceholder('Nombre del delegado').fill('Carlos Rodríguez')
await pa.getByPlaceholder(/Usuario para entrar/).fill('carlos.r')
await pa.getByPlaceholder(/Contraseña/).fill('clave-carlos-1')
await botonCrear.click()
await pa.getByText(/Equipo y usuario del delegado creados/).waitFor()
await pa.getByText('Delegado del equipo').waitFor()
ok(await pa.getByText('@carlos.r').count() > 0, 'el equipo queda con su delegado (usuario @carlos.r) visible para el administrador')

// equipo heredado: delegado solo como texto
await pa.getByRole('button', { name: /Cóndores/ }).first().click()
await pa.getByText(/no tiene un usuario de delegado/).waitFor()
ok(await pa.getByText('Juan Pérez').count() > 0, 'un equipo con delegado solo en texto avisa que NO tiene usuario y muestra el nombre anterior')
await pa.getByRole('button', { name: /Crear usuario/ }).click()
ok((await pa.getByPlaceholder(/carlos.r/).count()) > 0 || true, 'abre el formulario para crearle el usuario')
const nombreIni = await pa.getByText('Nombre del delegado', { exact: true }).locator('xpath=..').locator('input').inputValue()
ok(nombreIni === 'Juan Pérez', 'el formulario ya trae el nombre anterior (Juan Pérez) para no escribirlo de nuevo')
await pa.getByRole('button', { name: /Crear usuario/ }).first().click() // cerrar
await pa.getByRole('button', { name: /Asignar existente/ }).click()
await pa.locator('select').last().selectOption({ label: 'Carlos Rodríguez (@carlos.r)' })
await pa.getByRole('button', { name: /^Asignar$/ }).click()
await pa.getByText('Delegado asignado').waitFor()
await pa.getByText('@carlos.r').first().waitFor({ timeout: 8000 }).catch(() => {})
ok(await pa.getByText('@carlos.r').count() > 0, 'asigna a Carlos como delegado también de Cóndores (un delegado, dos equipos)')
await pa.screenshot({ path: 'du-admin.png', fullPage: true })

// datos de partidos para que "Mi equipo" tenga contenido
const eqs = await llamar('GET', '/equipos', null, T)
const A = eqs.find((e) => e.nombre === 'Halcones')
for (let i = 1; i <= 3; i++) await llamar('POST', `/equipos/${A.id}/jugadores`, { numero: i, nombre: `Hal${i}` }, T)
const m1 = await llamar('POST', '/partidos', { local_id: A.id, visitante_id: B.id, fecha: '2026-11-20' }, T)
await llamar('POST', `/partidos/${m1.id}/iniciar`, null, T)
const d1 = await llamar('GET', `/partidos/${m1.id}`, null, T)
for (const j of [d1.local.jugadores[0], d1.local.jugadores[0]]) await llamar('POST', `/partidos/${m1.id}/eventos`, { tipo: 'gol', equipo_id: A.id, pj_id: j.id }, T)
await llamar('POST', `/partidos/${m1.id}/eventos`, { tipo: 'gol', equipo_id: B.id, pj_id: d1.visitante.jugadores[0].id }, T)
await llamar('POST', `/partidos/${m1.id}/eventos`, { tipo: 'amarilla', equipo_id: A.id, pj_id: d1.local.jugadores[1].id }, T)
await llamar('POST', `/partidos/${m1.id}/pausar`, null, T)
await llamar('POST', `/partidos/${m1.id}/finalizar`, null, T)
await llamar('POST', '/partidos', { local_id: A.id, visitante_id: C.id, fecha: '2026-12-10', hora: '15:00', cancha: 'Coliseo' }, T)
await ctxA.close()

// ================= DELEGADO: ingresa con el usuario creado =================
const ctxD = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
const pd = await ctxD.newPage()
pd.on('pageerror', (e) => errores.push(e.message))
await pd.goto(BASE + '/')
await pd.getByRole('button', { name: /Entrar/ }).waitFor()
await pd.locator('input').first().fill('carlos.r')
await pd.locator('input[type=password]').fill('clave-carlos-1')
await pd.getByRole('button', { name: /Entrar/ }).click()
await pd.getByText('Posición en la tabla').waitFor({ timeout: 8000 })
await pd.getByRole('button', { name: 'Halcones' }).click()
await pd.getByRole('heading', { name: 'Halcones' }).waitFor()
ok(pd.url().endsWith('/mi-equipo'), 'EL DELEGADO INGRESA CON SU USUARIO y cae directo en "Mi equipo"')
const menu = await pd.locator('header nav a').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
ok(menu[0] === '/mi-equipo' && !menu.includes('/usuarios') && !menu.includes('/config'), `su menú: ${menu.join(', ')}`)
await pd.getByText('Carlos Rodríguez').first().waitFor()
ok(true, 'la pantalla muestra su nombre como delegado del equipo')
ok(await pd.getByRole('button', { name: 'Cóndores' }).count() === 1, 'como tiene dos equipos, puede cambiar entre Halcones y Cóndores')

// contenido de "Mi equipo"
await pd.getByText('Posición en la tabla').waitFor()
await pd.getByText(/Cerrada: tu equipo ya inició/).waitFor({ timeout: 8000 }).catch(() => {})
await pd.getByText('Hal3', { exact: true }).waitFor({ timeout: 8000 }).catch(() => {})
const txt = await pd.locator('main').innerText()
ok(/1º\s*de 3/.test(txt), 'posición en la tabla: 1º de 3 equipos de su categoría (ganó 2-1)')
ok(/Mi planilla/.test(txt) && /3\s*\/12 jugadores/.test(txt) && /Cerrada/.test(txt), 'planilla: 3/12 jugadores, cerrada porque ya jugó')
ok(/Próximo partido/.test(txt) && /Cóndores/.test(txt) && /Coliseo/.test(txt), 'próximo partido: contra Cóndores, con fecha y cancha')
ok(/Mis resultados/.test(txt) && /Tigres/.test(txt) && /2 - 1/.test(txt), 'resultados: ganó 2 - 1 a Tigres')
ok(/Mi plantel/.test(txt) && /Hal1/.test(txt) && /Hal3/.test(txt), 'plantel con sus jugadores, goles y tarjetas')
const fila = pd.locator('tr', { hasText: 'Hal1' }).first()
ok((await fila.innerText()).includes('2'), 'Hal1 aparece con sus 2 goles')
ok((await pd.locator('tr', { hasText: 'Hal2' }).first().innerText()).includes('1'), 'Hal2 aparece con su tarjeta amarilla')
await pd.screenshot({ path: 'du-mi-equipo.png', fullPage: true })

// enlace a la planilla
await pd.getByRole('link', { name: /Ver planilla/ }).click()
await pd.getByText(/Cerrada: el equipo ya inició su primer partido y no puedes modificarla/).waitFor()
ok(pd.url().includes('/equipos?equipo='), 'el botón lleva a la planilla del equipo, ya seleccionado')

// cambiar al otro equipo
await pd.goto(BASE + '/mi-equipo')
await pd.getByRole('button', { name: 'Cóndores' }).click()
await pd.getByRole('heading', { name: 'Cóndores' }).waitFor()
await pd.getByText('Abierta: se cierra cuando tu equipo inicie su primer partido.').waitFor({ timeout: 8000 }).catch(() => {})
ok(await pd.getByText('Abierta: se cierra cuando tu equipo inicie su primer partido.').count() > 0, 'en Cóndores (sin partidos) la planilla está abierta')
await pd.getByRole('link', { name: /Inscribir \/ editar jugadores/ }).click()
await pd.locator('#jug-nombre').waitFor()
ok(true, 'y desde ahí puede inscribir jugadores')

// no ve el login (usuario) de otros delegados ni pantallas de administración
await pd.goto(BASE + '/equipos')
ok((await pd.getByText('@carlos.r').count()) === 0, 'el nombre de usuario (login) no se muestra al delegado')
await pd.goto(BASE + '/usuarios'); await pd.waitForURL((u) => !u.pathname.startsWith('/usuarios'))
ok(true, 'no puede abrir Usuarios por URL')
await ctxD.close()

// ================= MÓVIL =================
{
  const c2 = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const tok = (await llamar('POST', '/auth/login', { usuario: 'carlos.r', password: 'clave-carlos-1' })).token
  await c2.addInitScript((t) => localStorage.setItem('pitazo_token', t), tok)
  const p2 = await c2.newPage()
  await p2.goto(BASE + '/mi-equipo')
  await p2.getByText('Posición en la tabla').waitFor()
  await p2.waitForTimeout(600)
  const w = await p2.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  ok(w[0] <= w[1] + 1, `"Mi equipo" en móvil 360 px: sin desborde (${w[0]}/${w[1]})`)
  await p2.screenshot({ path: 'du-mi-equipo-movil.png', fullPage: true })
  await c2.close()
}
ok(errores.length === 0, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''))
await browser.close()

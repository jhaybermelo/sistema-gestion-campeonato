// Service worker de Pitazo: deja abrir la aplicación sin señal (ni internet) una vez que se abrió con conexión.
// No toca /api: los datos y las acciones del partido los maneja la propia aplicación (cola local).
const V = 'pitazo-v1'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.add('/')).then(() => self.skipWaiting()).catch(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  )
})

const conLimite = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo')), ms))])

self.addEventListener('fetch', (e) => {
  const r = e.request
  if (r.method !== 'GET') return
  const u = new URL(r.url)
  if (u.origin !== location.origin || u.pathname.startsWith('/api/')) return

  if (r.mode === 'navigate') {
    // Con señal: la versión más reciente. Sin señal (o muy lenta): la última guardada.
    e.respondWith(
      conLimite(fetch(r), 4000)
        .then((res) => {
          if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put('/', cp)) }
          return res
        })
        .catch(() => caches.match('/').then((m) => m || Response.error())),
    )
    return
  }

  if (u.pathname.startsWith('/assets/')) {
    // Archivos con huella en el nombre: no cambian nunca, se sirven del almacén si ya están.
    e.respondWith(
      caches.match(r).then((m) => m || fetch(r).then((res) => {
        if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)) }
        return res
      })),
    )
  }
})

# Despliegue en el droplet (pitazo.duckdns.org)

El sistema corre en un contenedor (`pitazo-app`) dentro de `/opt/pitazo`. La puerta de entrada (puertos 80/443
y HTTPS) es un Caddy en su propio proyecto, `/opt/proxy` (contenedor `proxy-caddy`); ambos se comunican por la red
Docker `web`. El sistema de inventario que antes compartía el servidor se retiró el 2026-12-16.

## Actualizar a una versión nueva (desde el equipo de desarrollo)

```bash
cd frontend && npm run build              # el servidor tiene 1 GB: el frontend se compila aquí
# armar el paquete: deploy/Dockerfile, deploy/docker-compose.yml, backend/requirements.txt,
# backend/app (sin __pycache__) y frontend/dist, y subirlo a /opt/pitazo
ssh -i ~/.ssh/<clave-del-droplet> root@<IP-del-droplet> \
  "cd /opt/pitazo && docker compose up -d --build"
```

Los datos viven en el volumen Docker `pitazo_data` (SQLite) y **no se pierden** al actualizar.
Si una versión agrega columnas o tablas, el servidor las migra solo al arrancar (probado contra una base de la versión anterior).

## Antes de actualizar: respaldo y punto de retorno (el campeonato tiene datos reales)

```bash
# Copia consistente de la base (usa la API de respaldo de SQLite; la base está en modo WAL)
docker exec pitazo-app python -c "import sqlite3; o=sqlite3.connect('/srv/backend/data/campeonato.db'); d=sqlite3.connect('/srv/backend/data/_tmp.db'); o.backup(d); d.close()"
docker cp pitazo-app:/srv/backend/data/_tmp.db /opt/pitazo/backups/campeonato-$(date +%Y%m%d-%H%M).db
docker exec pitazo-app rm -f /srv/backend/data/_tmp.db
docker tag pitazo-pitazo-app:latest pitazo-pitazo-app:anterior      # imagen a la que volver
```

**Volver a la versión anterior** si algo falla:

```bash
cd /opt/pitazo && docker tag pitazo-pitazo-app:anterior pitazo-pitazo-app:latest
docker compose up -d --no-build
# si además hay que restaurar los datos: parar el contenedor y reemplazar campeonato.db del volumen
# pitazo_data por el respaldo de /opt/pitazo/backups
```

## El proxy (`/opt/proxy`)

`/opt/proxy/docker-compose.yml` publica 80/443 y monta la carpeta `conf/`. Los certificados viven en el volumen
`proxy_caddy_data`. `/opt/proxy/conf/Caddyfile`:

```
pitazo.duckdns.org {
	encode gzip
	reverse_proxy pitazo-app:8000
}
```

Para subir otro sistema: su propia carpeta y compose, sin publicar puertos, con el contenedor que recibe las visitas
en la red externa `web` (con un nombre único), y su bloque en el Caddyfile. Luego, sin cortar el servicio:

```bash
docker exec proxy-caddy caddy validate --config /etc/caddy/Caddyfile
docker exec proxy-caddy caddy reload   --config /etc/caddy/Caddyfile
```

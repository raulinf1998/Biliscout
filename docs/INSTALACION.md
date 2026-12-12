# Instalación, actualización y restauración

Guía para desplegar Biliscout en un contenedor **LXC de Proxmox** que ya tiene Docker.

---

## 1. Requisitos

- Un LXC de Debian/Ubuntu **sin Docker todavía** o ya con él.
- 1 GB de RAM y ~3 GB de disco libres (holgado: 10 GB con fotos).
- Puerto libre en el contenedor (por defecto **8080**).
- No hace falta dominio, IP pública ni certificados.
- Acceso a Internet **durante la instalación** (para clonar y construir imágenes).

---

## 1 bis. Preparar el LXC desde cero

Si el contenedor es nuevo, entra en él desde Proxmox:

```bash
# En la consola del LXC (o por SSH)
apt update && apt upgrade -y
apt install -y curl git ca-certificates openssl
```

### Instalar Docker Engine + Compose

```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker --version && docker compose version
```

### Ajuste importante: contenedor sin privilegios (unprivileged)

Los LXC por defecto son **unprivileged** y Docker funciona, pero conviene activar
el controlador de grupos para evitar avisos y problemas con volúmenes:

```bash
# EN EL HOST Proxmox (no dentro del LXC)
nano /etc/pve/lxc/<ID>.conf
```

Añade o ajusta estas líneas:

```
features: nesting=1,keyctl=1
lxc.apparmor.profile: unconfined
lxc.cgroup2.devices.allow: a
lxc.cap.drop:
```

Reinicia el contenedor desde el host: `pct reboot <ID>`.

> Si tu LXC ya ejecuta Docker sin problemas, este paso es opcional pero
> recomendable. `nesting=1` es imprescindible para que Docker funcione.

### Comprobar que hay salida a Internet

```bash
curl -sI https://github.com | head -1      # HTTP/2 200
```

Sin salida a Internet la instalación fallará al clonar el código o descargar
imágenes base (`python`, `node`, `postgres`, `nginx`).

---

## 2. Instalación

### 2.1 Forma recomendada: script automático

```bash
# 1. Código
sudo mkdir -p /opt/biliscout && sudo chown $USER /opt/biliscout
git clone https://github.com/raulinf1998/Biliscout.git /opt/biliscout
cd /opt/biliscout

# 2. Instalar (comprueba requisitos, crea .env, construye y arranca)
sh scripts/instalar.sh
```

El script:

- verifica Docker, Compose, el daemon y `openssl`;
- crea `.env` con **contraseña aleatoria** y permisos `600` (no la toca si ya existe);
- avisa si el puerto está ocupado y te dice qué proceso lo usa;
- crea `data/` y `backups/`;
- detecta si PyPI no responde (IPv6/red) **antes** de perder 10 minutos;
- construye, arranca, espera a que los servicios estén sanos y verifica la API;
- imprime la URL final (incluida la de Tailscale si está instalado).

Es idempotente: puedes relanzarlo tras un fallo sin perder nada.

### 2.2 Instalación manual (equivalente)

```bash
cp .env.example .env

# Contraseña SIN caracteres problemáticos (recomendado):
openssl rand -hex 24

nano .env            # pega el valor en POSTGRES_PASSWORD

docker compose up -d --build
docker compose ps    # espera "healthy" en db, backend y frontend
curl -s http://localhost:8080/api/health
```

> **Nota sobre la contraseña**: `openssl rand -base64 32` también vale, pero
> produce `/` y `+`. El backend los escapa correctamente
> (`sqlalchemy.engine.URL.create`), así que funciona; `-hex` simplemente evita
> dudas al pegarla en archivos y comandos. **Nunca** construyas la URL de
> conexión concatenando la contraseña a mano.

### Instalar como PWA en el móvil

- **Android/Chrome**: menú → *Instalar aplicación*.
- **iOS/Safari**: compartir → *Añadir a pantalla de inicio*.

Funciona por LAN o por Tailscale, sin necesidad de HTTPS (Tailscale puede usar
`tailscale serve` si quieres HTTPS, pero no es obligatorio).

---

## 3. Estructura de datos en disco

```
/opt/biliscout/
├── .env                  # secretos (NO versionar)
├── data/
│   ├── media/            # ilustraciones y fotografías  ← ¡respaldar!
│   └── backups/          # exportaciones JSON y ZIP
├── backups/              # volcados pg_dump automáticos ← ¡respaldar!
└── docker-compose.yml
```

La base de datos vive en el **volumen Docker** `biliscout_pgdata`.

---

## 4. Copias de seguridad

### 4.1 Automáticas (ya incluidas)

El servicio `backup` genera `./backups/biliscout-db-AAAAMMDD-HHMMSS.dump` cada 24 h
y borra los de más de `BACKUP_KEEP_DAYS` días (30 por defecto).

```bash
ls -lh backups/
```

### 4.2 Manual completa

```bash
cd /opt/biliscout
STAMP=$(date +%F)

# Base de datos (formato custom, comprimido)
docker compose exec -T db pg_dump -U biliscout -Fc biliscout > "backups/bd-$STAMP.dump"

# Imágenes
tar czf "backups/media-$STAMP.tar.gz" -C data media

# Configuración (sin secretos)
cp .env "backups/env-$STAMP.bak"
```

Guarda esos ficheros **fuera del servidor** (otro disco, NAS, `rsync` a otro equipo).
Los datos nunca salen de tu servidor salvo que tú copies los ficheros.

### 4.3 Copia desde la interfaz

Ajustes → **Exportar datos (JSON)** y **Copia de imágenes (ZIP)**.
El JSON sirve para auditar y migrar; el ZIP contiene todas las imágenes.

---

## 5. Restauración

### 5.1 Restauración completa (servidor nuevo o disco perdido)

```bash
# 1. Preparar el proyecto
git clone <tu-repo> /opt/biliscout && cd /opt/biliscout
cp /ruta/a/env-anterior.bak .env        # mismos POSTGRES_PASSWORD

# 2. Levantar solo la base
docker compose up -d db
until docker compose exec -T db pg_isready -U biliscout >/dev/null 2>&1; do sleep 2; done

# 3. Restaurar base de datos
docker compose exec -T db pg_restore -U biliscout -d biliscout --clean --if-exists \
    < backups/bd-2026-01-01.dump

# 4. Restaurar imágenes
tar xzf backups/media-2026-01-01.tar.gz -C data

# 5. Arrancar todo
docker compose up -d

# 6. Verificar
curl -s http://localhost:8080/api/health
```

### 5.2 Restaurar solo las imágenes

```bash
docker compose stop backend
tar xzf backups/media-FECHA.tar.gz -C data
docker compose start backend
```

### 5.3 Si `pg_restore` se queja de la base existente

```bash
docker compose down
docker volume rm biliscout_pgdata     # ¡destruye los datos actuales!
docker compose up -d db
# ...y repetir el paso 3 de §5.1
```

---

## 6. Actualización

```bash
cd /opt/biliscout

# 1. Copia de seguridad SIEMPRE antes de actualizar
STAMP=$(date +%F)
docker compose exec -T db pg_dump -U biliscout -Fc biliscout > "backups/pre-update-$STAMP.dump"
tar czf "backups/pre-update-media-$STAMP.tar.gz" -C data media

# 2. Traer cambios y reconstruir
git pull
docker compose build --pull
docker compose up -d

# 3. Comprobar
docker compose ps
curl -s http://localhost:8080/api/health
```

Las tablas nuevas se crean solas al arrancar el backend (creación idempotente de
esquema). Si algún día hay migraciones destructivas, se documentarán aquí.

Para volver atrás: `git checkout <commit-anterior> && docker compose up -d --build`
y, si cambió el esquema, restaurar el volcado previo.

---

## 6 bis. La construcción falla por la red (timeouts de PyPI/npm)

Síntoma típico al hacer `docker compose build`:

```
WARNING: Retrying ... Read timed out. (read timeout=15)
ERROR: Could not find a version that satisfies the requirement fastapi==0.115.6
ERROR: No matching distribution found for fastapi==0.115.6
```

**Ese mensaje engaña**: no falta ningún paquete. pip se rinde a los 15 s y lo
reporta como si la versión no existiera. Es tu conexión a
`files.pythonhosted.org`, no la aplicación.

### Paso 1 — Diagnosticar

```bash
cd /opt/biliscout
sh scripts/diagnostico.sh
```

Comprueba Docker, DNS y la velocidad real contra PyPI, npm y GitHub, y te dice
cuál de los tres falla.

### Paso 2 — Reintentar (ya está configurado)

El `Dockerfile` ya reintenta con paciencia (timeout 120 s, 10 reintentos), así
que normalmente basta con relanzar:

```bash
docker compose build --progress=plain backend
```

La caché de pip se conserva entre intentos: **cada reintento avanza**, no empieza
de cero.

### Paso 2 bis — Si solo falla PyPI (npm y GitHub van bien)

Ese patrón concreto apunta a **IPv6 sin ruta real**, muy común en LXC: pip
intenta IPv6 primero y se queda esperando hasta agotar el timeout, mientras
todo lo demás usa IPv4 y funciona.

Comprobación rápida:

```bash
curl -6 -m 8 -sI https://pypi.org/simple/ | head -1   # ¿cuelga?
curl -4 -m 8 -sI https://pypi.org/simple/ | head -1   # ¿responde?
```

Si el primero cuelga y el segundo responde, tienes la causa. Opciones:

```bash
# A) Desactivar IPv6 dentro del LXC
sysctl -w net.ipv6.conf.all.disable_ipv6=1
sysctl -w net.ipv6.conf.default.disable_ipv6=1
# permanente: añádelo a /etc/sysctl.conf y `sysctl -p`

# B) O fijar la preferencia de resolución de glibc
echo 'precedence ::ffff:0:0/96 100' >> /etc/gai.conf
```

Después, reconstruye. También puedes comprobar la MTU:

```bash
ping -c1 -M do -s 1400 pypi.org      # si falla, tu MTU es menor
ip link set eth0 mtu 1400            # ajuste temporal dentro del LXC
```

### Paso 3 — Si sigue fallando, usar un mirror

Añade a `.env`:

```ini
# Mirror de PyPI (elige el que te funcione mejor desde tu red)
PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple
# o bien
#PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple

# Mirror de npm (solo si falla el frontend)
NPM_REGISTRY=https://registry.npmmirror.com
```

Y reconstruye: `docker compose build`.

### Paso 4 — Si nada funciona

Construye en otra máquina con buena conexión y transfiere la imagen:

```bash
# En la máquina con buena red
docker compose build
docker save biliscout-backend:local biliscout-frontend:local | gzip > biliscout.tar.gz

# En el LXC
gunzip -c biliscout.tar.gz | docker load
docker compose up -d
```

> Alternativa útil si solo falla PyPI: las imágenes `postgres:16-alpine`,
> `nginx:1.27-alpine`, `node:22-alpine` y `python:3.12-slim` se descargan del
> registry de Docker, que suele ir mejor que PyPI desde redes domésticas.

---

## 6 ter. Reinstalación limpia (borrar todo y empezar de cero)

Útil si has creado el contenedor de nuevo o quieres descartar el estado anterior.

### 6 ter.1 Dentro del mismo LXC

```bash
cd /opt/biliscout

# 1. Parar y borrar contenedores Y el volumen de PostgreSQL
docker compose down -v

# 2. Decidir qué hacer con datos e imágenes
#    · Borrar TODO (instalación desde cero de verdad):
sudo rm -rf data backups .env
#    · O conservar imágenes y solo resetear la base:
# sudo rm -rf data/media  backups

# 3. Reinstalar
sh scripts/instalar.sh
```

`docker compose down -v` es la pieza clave: **sin `-v` el volumen `pgdata`
sobrevive** y la base de datos antigua (con su contraseña anterior) seguiría
ahí, provocando errores de autenticación después de cambiar `POSTGRES_PASSWORD`.

### 6 ter.2 Contenedor LXC nuevo

Si has borrado el LXC entero, no queda nada en el servidor salvo lo que hubieras
copiado fuera. Procedimiento completo:

```bash
# En el LXC nuevo
apt update && apt install -y curl git ca-certificates openssl
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker

mkdir -p /opt/biliscout && cd /opt/biliscout
git clone https://github.com/raulinf1998/Biliscout.git .
sh scripts/instalar.sh
```

### 6 ter.3 Recuperar una copia de seguridad previa

Si guardaste una copia antes de borrar:

```bash
cd /opt/biliscout
docker compose up -d db
until docker compose exec -T db pg_isready -U biliscout >/dev/null 2>&1; do sleep 2; done

docker compose exec -T db pg_restore -U biliscout -d biliscout --clean --if-exists \
    < /ruta/al/biliscout-db-XXXX.dump

tar xzf /ruta/a/media-XXXX.tar.gz -C data
docker compose up -d
```

> Asegúrate de que el `.env` nuevo tiene **la misma `POSTGRES_PASSWORD`** que
> cuando se creó el volcado, o restaura con `PGPASSWORD` del valor antiguo.

### 6 ter.4 Lista de comprobación antes de borrar

- [ ] ¿Tienes copia de `data/media` (ilustraciones y fotos)?
- [ ] ¿Tienes un `pg_dump` reciente (`backups/*.dump`)?
- [ ] ¿O una exportación JSON desde Ajustes?
- [ ] ¿Anotaste `API_TOKEN` si lo usabas?

Sin copia, **las imágenes se pierden**: no están en el repositorio ni en ningún
servicio externo (por diseño).

---

## 7. Operación diaria

```bash
docker compose ps                    # estado y salud
docker compose logs -f backend       # registros del backend
docker compose logs -f backup        # ver últimas copias
docker compose restart backend       # reiniciar el backend
docker compose down                  # parar todo (los datos se conservan)
```

### Diagnóstico de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| `502` en la web | backend aún arrancando o caído | `docker compose logs backend` |
| `db` en *unhealthy* | contraseña cambiada en `.env` sin recrear el volumen | restaurar la contraseña original o reinstalar la BD |
| Las imágenes no cargan | volumen `./data` sin permisos | `sudo chown -R 10001:10001 data` |
| La búsqueda externa falla | sin salida a Internet o límite de GBIF | la app sigue funcionando con datos locales; revisa Ajustes |
| «La fuente no aporta descripción / nombre en español» | GBIF o Wikipedia no responden desde el LXC | `sh scripts/diagnostico.sh` → sección *3 bis*; si sale ✗, la red bloquea esas APIs. La app es 100 % usable creando y editando a mano |
| «Token de API no válido» | `API_TOKEN` definido | Ajustes → Acceso y pega el token |

### Si el LXC no llega a GBIF o Wikipedia

La app está pensada para funcionar sin esas fuentes: la ficha se crea a mano y
se edita campo a campo. Si quieres recuperar el autocompletado:

1. Comprueba el alcance real:
   ```bash
   sh scripts/diagnostico.sh          # mira la sección «3 bis) Fuentes científicas»
   ```
2. Si GBIF responde pero Wikipedia no (o al revés), no es un fallo de Biliscout.
3. Salidas habituales en un LXC doméstico:
   - DNS del contenedor: `getent hosts api.gbif.org` debe devolver IP. Si no,
     añade `lxc.custom` o usa DNS públicos en `/etc/resolv.conf`.
   - Filtrado por Pi-hole / AdGuard / firewall del router: añade excepciones
     para `api.gbif.org`, `es.wikipedia.org`, `api.ebird.org`.
   - IPv6 roto: ver §6 bis (IPv6/MTU); afecta igual a estas APIs.
4. Tras arreglar la red no hace falta reinstalar nada: los datos ya importados
   se quedan y las próximas altas volverán a rellenarse solas.

---

## 8. Acceso remoto con Tailscale

El LXC ya usa Tailscale. Con la app escuchando en `0.0.0.0:8080`, basta abrir
`http://<IP-tailscale-del-LXC>:8080`.

Recomendaciones:

- No publiques el puerto en el router.
- Si quieres HTTPS: `tailscale serve --bg 8080` y usa el nombre `.ts.net` que te da.
- Opcionalmente, restringe el acceso con las ACL de Tailscale a tu propio dispositivo.

---

## 9. Claves de API

| Variable | Cómo obtenerla | ¿Imprescindible? |
|---|---|---|
| `EBIRD_API_KEY` | https://ebird.org/api/keygen (gratis) | No |
| `API_TOKEN` | `openssl rand -hex 24` | Recomendado |
| IUCN | requiere acuerdo con IUCN | No (no integrada) |

Tras cambiar `.env`: `docker compose up -d` (recrea solo lo necesario).

### 9.2 Actualizar sin perder datos

```bash
cd /opt/biliscout && git pull && docker compose up -d --build
```

Las columnas nuevas se añaden solas al arrancar (`app/db_migrate.py`): añade
columnas opcionales a tablas existentes, nunca renombra ni borra. Además
**ensancha** `images.sex` de 10 a 60 caracteres, para que quepa el texto libre
de las ilustraciones («MACHO izquierda, HEMBRA derecha»); es solo un cambio de
tipo, no toca ninguna fila. Si una
actualización fallara antes de arrancar, la copia de `docker compose logs
backend` indica qué tabla; **no** hace falta `down -v` (eso borraría la base).

### 9.1 Clave de eBird paso a paso

eBird (Cornell Lab) es la fuente principal para aves: taxonomía, nombres en
español e inglés y observaciones recientes. La clave es gratuita y personal.

1. Entra en <https://ebird.org/api/keygen> con tu cuenta de eBird (si no
   tienes, se crea gratis en <https://secure.birds.cornell.edu/cassso/account/create>).
2. Pulsa **Create API Key** (o *View existing key* si ya la creaste). Aparece
   una cadena de unos 40 caracteres, sin espacios.
3. En el servidor, añádela a `.env`:
   ```bash
   cd /opt/biliscout
   nano .env          # añade la línea de abajo
   ```
   ```ini
   EBIRD_API_KEY=tuclaveaqui
   ```
   `scripts/instalar.sh` ya deja la línea `EBIRD_API_KEY=` vacía preparada.
4. Aplícala (el backend **solo lee `.env` al arrancar**):
   ```bash
   docker compose up -d backend
   ```
5. Verifícala en la app: **Ajustes → Fuentes científicas → eBird → «Probar clave»**.
   - «La clave funciona: eBird responde» → listo.
   - «eBird rechazó la clave (HTTP 401)» → copiada a medias o caducada.
   - «No se pudo conectar con api.ebird.org» → tu red/DNS/firewall; ver §6 bis.

Notas:

- No comillas la clave salvo que contenga espacios; tampoco dejes `#` en la misma línea.
- Sin clave no se rompe nada: la búsqueda usa GBIF y Wikipedia, y la creación
  manual siempre funciona.
- La clave no se muestra nunca en la interfaz: solo sus 4 últimos caracteres.
- Qué datos aporta exactamente eBird (y cuáles no existen en su API):
  `docs/EBIRD.md`.
- Si «Ver detalle» muestra `"items": 0` con `http_status: 200`, eBird acepta la
  clave pero no entrega datos: revisa el bloque `variants` (con `locale=es`,
  `locale=en` y sin idioma). Biliscout ya prueba esos idiomas automáticamente y
  cachea la respuesta; si los tres salen a 0, el bloqueo es de red/proxy.
- Si buscas y no aparece **nada** de ninguna fuente (`GBIF: 0 · eBird: 0`), abre
  **Ajustes → eBird → «Ver detalle»**: muestra el código HTTP de eBird, cuántas
  especies devuelve y las claves del primer registro, sin exponer la clave (solo
  sus 4 últimos caracteres). Útil para pegar en un informe.
- **No verás resultados separados de eBird si GBIF ya devolvió esa especie**: la
  búsqueda elimina duplicados por nombre científico y conserva GBIF. La línea
  «Consultadas: gbif, ebird · GBIF: 3 · eBird: 0» bajo el buscador confirma que
  eBird sí se ha consultado. Para importar en formato Cornell (taxonomía y
  nombres de eBird) busca una especie que GBIF no encuentre, o importa desde su
  ficha usando el código de especie.
- Consumo real: eBird permite 1 petición por segundo por clave. Biliscout
  cachea las respuestas en PostgreSQL (`external_cache`), así que una búsqueda
  repetida no vuelve a salir a Internet.

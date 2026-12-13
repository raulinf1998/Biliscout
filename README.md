# Biliscout — Pokédex personal de naturaleza

Aplicación web (PWA) para coleccionar especies de animales, con fichas científicas,
ilustraciones naturalistas, tus propias fotografías, registro de descubrimientos con
GPS y mapa, rareza calculada con datos reales, logros y álbum de recuerdos.

- **Un solo usuario.** Sin registro, sin cuentas, sin nube.
- **Todo en tu servidor.** PostgreSQL + volumen de imágenes dentro de un LXC de Proxmox.
- **Accesible por IP local o Tailscale**, sin abrir puertos a Internet.
- **Funciona offline** para consultar fichas y registrar descubrimientos.

---

## 1. Arranque rápido

```bash
git clone https://github.com/raulinf1998/Biliscout.git biliscout && cd biliscout

# Instalación guiada: comprueba requisitos, crea .env con contraseña
# aleatoria, detecta conflictos de puerto y de red, construye y verifica.
sh scripts/instalar.sh
```

Equivalente manual:

```bash
cp .env.example .env
openssl rand -hex 24        # pégalo en POSTGRES_PASSWORD
docker compose up -d --build
curl http://localhost:8080/api/health
```

Abre `http://IP_DEL_SERVIDOR:8080` (o `http://IP_TAILSCALE:8080`).

> La app no necesita ninguna clave de API para funcionar. Las integraciones externas
> son opcionales y se degradan con elegancia (ver §6).

### Desarrollo local

```bash
# Backend (SQLite, sin Docker)
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
DATABASE_URL=sqlite:///./data/dev.db .venv/bin/uvicorn app.main:app --app-dir backend --reload --port 8000

# Frontend (Vite hace proxy de /api y /media al backend)
cd frontend && npm install && npm run dev      # http://localhost:5173
```

Datos de demostración opcionales (**bórralos antes de usar la app de verdad**):

```bash
.venv/bin/python backend/scripts/seed_demo.py --api http://localhost:8000
.venv/bin/python backend/scripts/seed_demo.py --api http://localhost:8000 --clear
```

---

## 2. Arquitectura

```
navegador (PWA)
   │  mismo origen: / /api /media
   ▼
┌──────────────────────┐        ┌──────────────────────┐        ┌──────────────┐
│  frontend (nginx)    │  /api  │  backend (FastAPI)   │  SQL   │ PostgreSQL16 │
│  React 19 + Vite     │───────▶│  SQLAlchemy 2        │───────▶│              │
│  PWA (solo carcasa) │  /media│  Pillow (imágenes)   │        └──────────────┘
└──────────────────────┘        │  httpx (APIs ext.)   │        ┌──────────────┐
                                └──────────┬───────────┘        │ ./data/media │
                                           │ HTTPS opcional     │ (volumen)    │
                                           ▼                    └──────────────┘
                        GBIF · Wikipedia · eBird (opcional)
```

Un único puerto publicado (`8080`). nginx sirve la PWA y hace de proxy inverso, así que
**todo es mismo origen**: no hay CORS, y funciona igual por IP, Tailscale o localhost.

### Estructura de carpetas

```
.
├── docker-compose.yml          # db + backend + frontend + backup
├── .env.example                # todas las variables, documentadas
├── scripts/backup.sh           # pg_dump diario con rotación
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py             # app, middleware, bootstrap, /media
│   │   ├── config.py           # settings por variables de entorno
│   │   ├── db.py               # engine/sesión (PG o SQLite)
│   │   ├── models.py           # modelo de datos completo
│   │   ├── schemas.py          # contratos Pydantic (validación)
│   │   ├── routers/            # species, images, discoveries, maps,
│   │   │                       # dashboard, targets, achievements, sync, settings
│   │   └── services/
│   │       ├── external.py     # GBIF / eBird / Wikipedia con caché
│   │       ├── importer.py     # importación con procedencia por campo
│   │       ├── rarity.py       # motor de rareza (auditable)
│   │       ├── progress.py     # logros y progreso
│   │       ├── images.py       # guardado + miniaturas WebP
│   │       └── species_service.py
│   ├── scripts/seed_demo.py
│   └── tests/                  # 49 pruebas
├── frontend/
│   ├── Dockerfile              # build + nginx
│   ├── nginx.conf              # proxy inverso, cachés, cabeceras
│   ├── vite.config.ts          # PWA (workbox), proxy dev
│   └── src/
│       ├── styles.css          # sistema de diseño (claro/oscuro)
│       ├── lib/{api,offline,sync,types}.ts
│       ├── components/         # Shell, mapa, formularios, UI
│       └── pages/              # Inicio, Pokédex, Ficha, Añadir, Mapa,
│                               # Álbum, Objetivos, Logros, Estadísticas, Ajustes
├── docs/ARQUITECTURA.md
└── docs/INSTALACION.md
```

---

## 3. Qué está implementado

### Pokédex y fichas
- Catálogo jerárquico: **reino → grupo → familia → especie** (con subespecies vía `rank`).
- Fichas con todos los campos del encargo (descripción, características, hábitat,
  alimentación, comportamiento, reproducción, migración, distribución, medidas,
  conservación) y **nombre científico siempre visible**.
- Estado **no descubierta / descubierta**, permanente, con primera fecha y ubicación.
- Búsqueda y filtros por texto, grupo, familia, rareza, estado y orden.
- Edición completa de cualquier campo; borrado con limpieza de ficheros.

### Tarjeta «Vitrina» de la Pokédex
- La lista de especies ya **no recorta las ilustraciones**: la imagen se ve
  entera, sin aro ni marco, sobre un plinto del color de la especie (tonos
  naturales sacados del nombre científico, nunca de la imagen).
- Solo las **fotos** reales van a sangre; las ilustraciones, nunca.
- Si falta la imagen, se muestran las iniciales.

### Incorporación de especies
- **Búsqueda automática** en GBIF (+ eBird si hay clave) con vista previa
  *campo a campo*, avisos y lista de datos no disponibles.
- **Importación** con procedencia por campo: origen, URL, licencia y fecha.
- **Creación manual** cuando la especie no aparece en las fuentes.
- **Protección de datos manuales**: lo que editas a mano queda marcado (`is_manual`) y
  un refresco de APIs **no lo sobrescribe** (probado en `test_importer.py`).

### Imágenes
- Ilustración principal (una sola por especie) + fotografías personales + adicionales,
  con distinción visual clara.
- Subida desde ordenador o cámara del móvil, arrastrar y soltar, borrado, selección de
  foto principal, galería y ampliación (lightbox).
- Validación real del fichero con Pillow (no por extensión), miniaturas WebP
  automáticas y almacenamiento en volumen persistente (`./data/media`).
- **No se genera ninguna imagen con IA**; todo es aportado manualmente.

### Descubrimientos y mapas
- Fecha, hora opcional, ubicación (GPS real o clic en el mapa), país, región,
  localidad, nº de ejemplares, sexo, edad/plumaje y notas.
- La **primera fecha y ubicación se conservan** siempre (y se recalculan si añades una
  observación anterior o borras la original).
- Mapa general con filtros por grupo, país, región, año y rareza.
- Mapa de distribución por especie con capas seleccionables (todo el año, reproducción,
  invernada, migración, ocasional) **solo si la fuente entrega geometría real**.
  Los puntos de GBIF se etiquetan explícitamente como *observaciones*, nunca como área
  de distribución.

### El árbol de la colección
- Pantalla de inicio con un árbol dibujado en SVG propio (nada de imágenes generadas):
  cada especie descubierta aparece en su sitio y **se toca para abrir su ficha**.
- **La zona la eliges tú**: copa del árbol, ramas, suelo, **superficie del agua** o
  **debajo del agua**, desde la ficha de la especie. Se guarda en el servidor y se
  mantiene entre recargas, móvil y despliegues. «Automático» vuelve a la regla por
  grupo (aves al árbol, resto al suelo).
- El **estanque** dibuja las zonas de agua: la hilera de superficie y las dos hileras
  sumergidas (atenuadas) para peces, anfibios o aves buceadoras.
- Dos maquetas (ancha de escritorio y alta de móvil), sin solapes, sin recortar las
  imágenes y con las imágenes grandes incluso en el móvil.

### Álbum con dos vistas
- **Mapa de recuerdos**: chinchetas por sitio con el número de recuerdos; al
  tocar una, la tira de fotos se filtra a ese lugar.
- **Hoja de contactos**: el año entero de un vistazo, por meses y con el día de
  cada recuerdo.
- Un botón en la cabecera cambia de una a otra y **recuerda** la que elegiste.
- Las fotos van a sangre; las ilustraciones, siempre enteras.

### Rareza
- Motor en `services/rarity.py`: **regional (65 %) + global (35 %)**, con umbrales
  documentados y auditables sobre registros reales de GBIF.
- Ajustes reales: sin registros recientes o presencia en 1–2 meses agravan la categoría.
- Tres estados honestos: `calculated`, `provisional`, `not_calculable`.
  **Sin datos no se asigna categoría.**
- Ajuste manual que conserva siempre el cálculo automático y queda identificado con ✎.

### Progreso
- Dashboard con totales, rarezas, países/regiones, progreso, últimos descubrimientos y
  objetivos pendientes.
- 12 logros que se desbloquean automáticamente con progreso visible.
- Listas de objetivos con autocompletado al descubrir y porcentaje de progreso.
- Álbum visual ordenable y filtrable.
- Estadísticas por año, mes, grupo, familia, país y rareza.

### Almacenamiento: todo en el servidor
El usuario lo pidió explícito: **nada se guarda en el explorador**. Por eso:
1. **Service worker** (Workbox): solo cachea la carcasa de la app (HTML/JS/CSS)
   para que abra sin red. Para `/api` y `/media` usa `NetworkOnly`: ni las
   respuestas ni las fotos se guardan en el navegador.
2. **Sin IndexedDB**: la caché de respuestas vive en memoria y se pierde al
   recargar. Al arrancar se borra cualquier resto de versiones anteriores.
3. **Cola de cambios en memoria**: si se va la red, el cambio se reintenta
   mientras la pestaña siga abierta; las fotos requieren conexión y se avisa.

> Las **imágenes** viven en `./data/media` del servidor: nunca en el móvil.

### Copia de seguridad diaria (un archivo reimportable)
Una vez al día el propio backend crea **un único `.zip`** con todo:

```
biliscout-<fecha>.zip
├── manifest.json   versión y recuento
├── data.json       especies, descubrimientos, listas, imágenes y ajustes
└── media/…         todas las fotos e ilustraciones
```

- Se guarda en el volumen `./data/backups` y se conservan 30 días
  (`BACKUP_KEEP_DAYS`). Hora y activación: `AUTO_BACKUP_ENABLED`,
  `AUTO_BACKUP_HOUR_UTC` (por defecto 03:00 UTC).
- **Importable desde la propia app**: Ajustes → *Importar una copia*. Restaura
  sin borrar nada: añade o actualiza por UUID. También se puede descargar y
  subir desde otro dispositivo.
- API: `GET /api/backup`, `POST /api/backup`, `GET /api/backup/latest`,
  `POST /api/backup/import`.

---

## 4. Modelo de datos

`backend/app/models.py`. Tablas principales:

| Tabla | Uso |
|---|---|
| `animal_groups`, `families`, `species` | catálogo y taxonomía |
| `species_external_ids` | claves GBIF/eBird por especie |
| `species_field_sources` | **procedencia campo a campo** + marca `is_manual` |
| `species.tree_zone` | zona elegida en el árbol de la colección (`null` = automático) |
| `external_sources`, `external_cache` | licencias/atribución y caché de APIs |
| `images` | ilustración / personal / adicional, principal, autoría, licencia |
| `locations`, `discoveries` | descubrimientos y su geografía |
| `distribution_data` | geometría real por tipo y temporada |
| `conservation_status` | estado IUCN con fuente y fecha |
| `rarity_assessments` | cálculo automático **+** ajuste manual, nunca se pisan |
| `species_occurrence_stats` | agregados GBIF por región (base del cálculo) |
| `target_lists`, `target_list_species` | objetivos |
| `achievements`, `user_progress` | logros y progreso |
| `sync_queue` | operaciones offline aplicadas (idempotencia) |
| `app_settings` | preferencias locales del servidor |

---

## 5. Pruebas

```bash
cd backend && ../.venv/bin/python -m pytest tests -q
```

116 pruebas que cubren lo delicado: rareza (no inventar, umbrales, ajuste manual),
protección de campos manuales frente a APIs, importación con procedencia, caídas de red,
conservación de la primera fecha, imágenes (validación, miniaturas, borrado físico),
objetivos que se autocompletan, logros, idempotencia del sync, protección por token,
geocodificación inversa (con Nominatim simulado), copias de seguridad y la zona del árbol.

```bash
cd frontend && npm test && npm run typecheck && npm run build
```

`npm test` comprueba, entre otras cosas, que **ninguna sección de la app quede
sin acceso desde el teléfono** (barra inferior + menú «Más»).

---

## 6. Fuentes de datos y sus límites reales

Detalle de campos, endpoints y **qué no existe** en la API de eBird:
[`docs/EBIRD.md`](docs/EBIRD.md).

| Fuente | Uso | Clave | Límite honesto |
|---|---|---|---|
| **GBIF** | taxonomía, nombres vernáculos, nº de registros, puntos de observación | No | No aporta textos de hábitat/biología. Los puntos son observaciones, no área de distribución. |
| **Wikipedia** (es) | descripción divulgativa | No | Información **secundaria**, marcada como tal y editable. |
| **eBird** | taxonomía y nombres en español | **Sí** ([keygen](https://ebird.org/api/keygen)) | Opcional. Sin clave se usa solo GBIF. |
| **IUCN** | estado de conservación | Sí (acuerdo) | **No integrada**: la API no es abierta. El estado se introduce a mano. |

- Solo se usan **APIs JSON documentadas**. Nunca scraping.
- Cada respuesta se cachea en `external_cache` (24 h por defecto) para respetar límites
  y permitir uso offline. Si una fuente falla, se usa la caché caducada y se sigue
  funcionando.
- Los datos se guardan localmente: la app funciona con las APIs caídas.

---

## 7. Seguridad y privacidad

- Sin usuarios, sin telemetría, sin servicios en la nube.
- `API_TOKEN` opcional: si se define, toda `/api` exige `Bearer`.
  Configúralo en `.env` y en **Ajustes → Acceso** del navegador.
- Recomendado: acceso solo por LAN o Tailscale. **No abras puertos en el router.**
- PostgreSQL no publica puertos; solo es visible en la red interna de Docker.
- Cabeceras de seguridad en nginx (nosniff, frame-options, referrer-policy).

---

## 8. Copias de seguridad

1. **Automáticas**: el servicio `backup` ejecuta `pg_dump` cada 24 h en `./backups/`,
   con rotación de 30 días (`BACKUP_KEEP_DAYS`).
2. **Manuales desde la app**: Ajustes → *Exportar datos (JSON)* y *Copia de imágenes (ZIP)*.
3. **Imágenes**: están en `./data/media`; un `rsync` de esa carpeta es suficiente.

Restauración completa y actualizaciones: ver [`docs/INSTALACION.md`](docs/INSTALACION.md).

---

## 9. Nombre

El encargo usa **Biliscout** como nombre provisional y **NaturaDex** en el resultado
final. La aplicación se llama Biliscout por defecto; cámbialo con `APP_NAME` en `.env`
y, si quieres, en `frontend/src/components/Shell.tsx` y `frontend/index.html`.

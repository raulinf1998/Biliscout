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
│  PWA + IndexedDB     │  /media│  Pillow (imágenes)   │        └──────────────┘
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

### Offline (PWA)
Tres capas independientes:
1. **Service worker** (Workbox): precachea la app, `NetworkFirst` para la API,
   `CacheFirst` para `/media` y teselas de OpenStreetMap ya visitadas.
2. **IndexedDB** (Dexie): caché de respuestas y **outbox** persistente.
3. **Cola de sincronización idempotente**: cada operación lleva `operation_id`; el
   servidor la registra en `sync_queue`, así que reenviar nunca duplica registros.

Si no hay cobertura, registrar un descubrimiento **no bloquea**: se guarda en cola y se
avisa claramente. La sincronización se reintenta al volver la red, cada 45 s y al
recuperar el foco.

> Las **imágenes** sí requieren el servidor: se avisa explícitamente en la UI.

---

## 4. Modelo de datos

`backend/app/models.py`. Tablas principales:

| Tabla | Uso |
|---|---|
| `animal_groups`, `families`, `species` | catálogo y taxonomía |
| `species_external_ids` | claves GBIF/eBird por especie |
| `species_field_sources` | **procedencia campo a campo** + marca `is_manual` |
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

49 pruebas que cubren lo delicado: rareza (no inventar, umbrales, ajuste manual),
protección de campos manuales frente a APIs, importación con procedencia, caídas de red,
conservación de la primera fecha, imágenes (validación, miniaturas, borrado físico),
objetivos que se autocompletan, logros, idempotencia del sync y protección por token.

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

# Qué se puede obtener de la API de eBird (v2) y qué no

Documentación oficial: <https://documenter.getpostman.com/view/664302/S1ENwy59>
Términos de uso: <https://www.birds.cornell.edu/home/ebird-api-terms-of-use/>

Base: `https://api.ebird.org/v2` · Clave en la cabecera `X-eBirdApiToken`
(1 petición/segundo por clave). Biliscout cachea todo en PostgreSQL.

---

## 1. Lo que eBird **sí** da

### 1.1 Taxonomía — `GET /ref/taxonomy/ebird`
El dato más valioso para la app. Por especie:

| Campo | Uso en Biliscout |
|---|---|
| `speciesCode` | identificador externo (`grnwoo1`) |
| `sciName` | nombre científico (con autoridad en algunas versiones) |
| `comName` | nombre común **en el idioma pedido** (`locale`) |
| `category` | `species`, `issf` (subespecie), `slash`, `spuh`, `hybrid`, `form` |
| `taxonOrder` | orden taxonómico eBird |
| `familyComName` / `familySciName` | familia |
| `order` | orden |
| `familyCode` | código de familia (desde v3.3.3) |
| `reportAs` | código con el que se reporta (útil en subespecies) |
| `extinct`, `extinctYear` | extinto / año |

Parámetros: `fmt=json|csv`, `locale=es|es_ES|en|…`, `species=<códigos separados por comas>`,
`cat=<categorías>`, `version=<año>`.

> **Trampa que costó un fallo real:** `species` acepta **códigos**, no `all`.
> Con `species=all` la API responde **HTTP 200 y una lista vacía**, sin error.

### 1.2 Nombres comunes en otro idioma
No hay endpoint «solo nombres»: se repite `ref/taxonomy/ebird` con otro
`locale`. Biliscout pide español e inglés y cruza por `speciesCode`.

### 1.3 Subespecies — `GET /ref/taxon/forms/{speciesCode}`
Lista de códigos de las subespecies reconocidas de una especie (incluye la
propia especie). Útil para el nivel «subespecie» del árbol.

### 1.4 Observaciones — `GET /data/obs/…`
Por región (`/data/obs/{regionCode}/recent`), por especie
(`/data/obs/{regionCode}/recent/{speciesCode}`) o por coordenadas
(`/data/obs/geo/recent?lat=&lng=&dist=`, hasta 50 km).
Campos: `speciesCode`, `comName`, `sciName`, `locId`, `locName`, `obsDt`,
`howMany`, `lat`, `lng`, `obsValid`, `obsReviewed`, `locationPrivate`, `subId`.

> Puntos de observación **no** son área de distribución. Biliscout los marca
> como «puntos de observación» y nunca los convierte en polígonos.

### 1.5 Productos por región
- `GET /product/spplist/{regionCode}` — códigos de especie vistos alguna vez en
  una región.
- `GET /product/stats/{regionCode}/{y}/{m}/{d}` — listas, especies y
  observadores de un día.
- `GET /product/lists/{regionCode}` — listas recientes.
- `GET /product/top100/…` — mejores observadores de un día.

### 1.6 Geografía y sitios
- `GET /ref/region/info/{regionCode}` — nombre y área de una región.
- `GET /ref/adjacent/{regionCode}` — regiones vecinas.
- `GET /ref/hotspot/{regionCode}`, `/ref/hotspot/geo`, `/ref/hotspot/info/{locId}`
  — sitios populares con coordenadas y número de especies.
- `GET /ref/sppgroup/{merlin|ebird}` — grupos («waterfowl», «finches»…).
- `GET /ref/taxa-locales/ebird` — idiomas disponibles.

### 1.7 Una lista concreta — `GET /product/checklist/view/{subId}`
Detalle de una lista: fecha, duración, observadores, coordenadas y todas las
especies con número de individuos y códigos de cría.

---

## 2. Lo que eBird **no** da

| Dato | Realidad |
|---|---|
| Descripción, hábitat, alimentación, comportamiento, reproducción | **No existe en la API.** Se obtienen de Wikipedia (secundaria) o se escriben a mano. |
| Estado de conservación (IUCN) | No está en la API. Es otra fuente. |
| Distribución en polígonos (área de cría/invernada) | No disponible por API; requiere GIS externo. |
| Medidas (longitud, peso, envergadura) | No existen en la API. |
| Fotos o ilustraciones | No hay imágenes en la API (y no se scrapean). |
| Rango de rareza por región | Se **deduce** de observaciones; no hay un campo de rareza. |
| Lista completa de subespecies por especie | Solo por `/ref/taxon/forms` (códigos), sin nombres propios. |

---

## 3. Cómo lo usa Biliscout

| Endpoint | Uso |
|---|---|
| `ref/taxonomy/ebird?locale=es` | búsqueda por nombre (cacheada 7 días) |
| `ref/taxonomy/ebird?locale=es&species=<código>` | ficha de importación (1 petición pequeña) |
| `ref/taxonomy/ebird?locale=en&species=<código>` | nombre en inglés |
| `data/obs/{región}/recent/{código}` | observaciones recientes (puntos) |
| `product/spplist/{región}` | qué especies se ven en la región |

Procedencia: cada campo importado guarda fuente, licencia (`eBird / Cornell Lab
of Ornithology`), URL y fecha. Un refresco nunca sobrescribe lo editado a mano.

---

## 4. Límites de uso

- 1 petición por segundo; respuestas cacheadas en `external_cache`.
- No usar `/product/checklist/view` en bucle (aviso explícito de Cornell).
- Sin clave: la app sigue funcionando solo con GBIF y creación manual.

# Decisiones de arquitectura

Documento breve de *por qué* está construido así. El encargo pedía explícitamente
justificar las decisiones y no sobrecomplicar.

---

## 1. Stack

| Capa | Elección | Motivo |
|---|---|---|
| Frontend | React 19 + TypeScript + Vite | El stack propuesto en el encargo; rápido de compilar y mantener. |
| Estilos | CSS propio con variables | Sin dependencias de framework: control total del look naturalista, tema claro/oscuro con una sola variable, menos peso y menos roturas. |
| Estado de datos | hooks + cliente `fetch` propio | Para una app de un usuario no hace falta Redux/React Query; el cliente ya gestiona caché offline. |
| Mapas | Leaflet + OpenStreetMap | Requisito. Sin clave ni cuota de proveedor. |
| Offline | Service worker + caché en memoria | Solo la carcasa de la app (HTML/JS/CSS) se cachea; la API y las fotos, nunca. |
| Backend | FastAPI + SQLAlchemy 2 + Pydantic | Tipado, validación y documentación automática (`/docs`). |
| BD | PostgreSQL 16 | Requisito. JSONB útil para geometría y evidencias. |
| Imágenes | Pillow | Redimensionado y miniaturas sin servicios externos. |
| Proxy | nginx | Mismo origen ⇒ sin CORS, y sirve la PWA. |

### Descartado a propósito

- **Redis/Celery**: no hay tareas en segundo plano críticas. La caché vive en la BD.
- **Alembic (migraciones)**: aplicación personal, un solo desarrollador; la creación
  idempotente de esquema es suficiente y reduce piezas. Se puede añadir sin refactor.
- **Autenticación multiusuario**: el encargo pide un único usuario. Un token opcional
  cubre el caso de red compartida.
- **Almacenamiento de imágenes en la BD**: los ficheros en volumen son más baratos de
  respaldar y sirven directamente por nginx.

---

## 2. Principio rector: no inventar datos

Es el requisito más repetido del encargo y ha condicionado el diseño:

1. **Nadie escribe en `species` sin pasar por la capa de servicio**, que registra en
   `species_field_sources` de dónde salió cada campo.
2. **`is_manual` es sagrado.** Un refresco de APIs recorre los campos y salta los
   marcados a mano (`importer.apply_import`). Está cubierto por pruebas.
3. **La rareza sin datos es `not_calculable`, con categoría `NULL`.** No se rellena con
   una suposición. Los umbrales están en código, documentados y ordenados, no son una
   caja negra.
4. **Los puntos de observación de GBIF se etiquetan como observaciones**, nunca como
   área de distribución. Si no hay polígonos de una fuente fiable, la sección de
   distribución muestra un aviso explícito.
5. **Wikipedia va marcada** como información secundaria, con su licencia CC BY-SA.
6. **No hay generación de imágenes.** La ilustración es siempre un fichero que sube el
   usuario.

---

## 3. Rareza: cómo se calcula

```
regional_score  ← registros GBIF del país/región de referencia
                  + presencia en el último año (si 0 ⇒ un nivel más raro)
                  + nº de meses con registros (≤2 ⇒ un nivel más raro)
global_score    ← registros GBIF mundiales (escala logarítmica)

efectiva = round(regional_idx · 0.65 + global_idx · 0.35)
```

- Escala logarítmica: la diferencia entre 10 y 100 registros importa; entre 1 M y 2 M, no.
- La **regional pesa más** porque una especie común en Europa puede ser excepcional en
  Asturias, que es justo lo que el encargo pedía distinguir.
- Si solo hay una de las dos señales: `provisional`. Si hay categoría regional pero no
  global, se usa la regional y se avisa. Si solo hay global: **no se asigna categoría**,
  porque no responde a la pregunta real.
- El ajuste manual se guarda en la misma fila: `regional_category` mantiene el cálculo,
  `manual_category` la decisión humana, `effective_category` lo que se muestra.

---

## 4. Offline: nada en el navegador

Decisión del usuario: **todo se guarda en el servidor**. Las fotos, las
ilustraciones y las fichas viven en el servidor; el navegador no guarda copia de
nada.

| Capa | Qué resuelve |
|---|---|
| Service worker | Cachea **solo la carcasa** (HTML/JS/CSS) para que la app abra. `NetworkOnly` para `/api` y `/media`: ni respuestas ni fotos quedan en el navegador. |
| `api.ts` | Caché de las respuestas GET **en memoria** (se pierde al recargar). Si no hay red, avisa; no sirve datos viejos. |
| Cola de cambios | En memoria: si se va la red, el cambio pendiente se reintenta mientras la pestaña siga abierta. |

Al arrancar se **borran** los restos de versiones anteriores (IndexedDB «biliscout»
y cachés del service worker): `wipeBrowserStorage()` en `main.tsx`.

**Regla:** toda operación offline lleva `operation_id`. El servidor la guarda en
`sync_queue` y responde `duplicate` si la repite. Sin esto, un reintento tras un corte a
mitad de petición duplicaría descubrimientos, que es exactamente el fallo grave que el
encargo pide evitar.

**Distinción explícita** que pedía el encargo:
- *Sincronización local → servidor*: automática, con cola.
- *Actualización de APIs externas*: **manual** (botón «Actualizar datos» en cada ficha).
  Así una API lenta o caída nunca bloquea el registro de un descubrimiento.

---

## 4 bis. Copias de seguridad

Una sola pieza: `services/backup.py`. Una copia es **un `.zip`** con
`manifest.json`, `data.json` y `media/…` (las fotos con su ruta). Sustituye a
los dos archivos sueltos de antes (JSON + ZIP de imágenes), que había que juntar
a mano y no se podían importar.

- **Automática:** `services/scheduler.py` arranca con la app y, cada hora,
  comprueba si toca la copia del día (idempotente: si ya existe la de hoy, no
  hace otra). Hora: `AUTO_BACKUP_HOUR_UTC`. Rotación: `BACKUP_KEEP_DAYS`.
- **Manual:** `POST /api/backup` (crear), `GET /api/backup/latest` (descargar),
  `POST /api/backup/import` (restaurar subiendo el archivo).
- **Importar nunca borra:** especies, descubrimientos e imágenes se insertan o
  actualizan por UUID; los ficheros que faltan se reponen en `media_dir` (sin
  sobrescribir y sin aceptar rutas con `..`).
- En la interfaz: Ajustes → Copias de seguridad (crear, descargar, importar y
  ver la última).

---

## 4 ter. Ubicación: rellenar el lugar al tocar el mapa

Al registrar un avistamiento, tocar el mapa (o usar el GPS) rellena **país,
región, provincia y localidad** sin escribir nada:

- El navegador pide a **nuestro** servidor `GET /api/maps/geocode/reverse?lat&lon`;
  nunca llama a terceros (sin claves en el cliente, sin CORS, nada se filtra).
- El servidor consulta **Nominatim (OpenStreetMap)** con un `User-Agent` propio y
  guarda la respuesta en `external_cache` durante 30 días: el mismo punto no sale
  dos veces a Internet.
- Se traduce a los campos del formulario y se descartan las repeticiones
  («Oviedo, Principado de Asturias, España», no «Asturias, Principado de…»).
- Si la fuente no responde, el formulario **avisa y deja los campos como están**:
  nunca se inventa un lugar. Se puede escribir a mano.
- `GEOCODING_ENABLED=false` desactiva la consulta en instalaciones sin salida a
  Internet; el mapa y el resto del formulario siguen funcionando.

---

## 5. Imágenes

Subida: **un solo lugar** (`ImageManager`), varias imágenes a la vez o desde la
cámara, con marcador por archivo («ilustración» o «mi foto») y, en las
ilustraciones, macho / hembra / los dos. La etiqueta del sexo es **texto
libre** (`images.sex`, hasta 60 caracteres): si la ilustración trae los dos
sexos, se escribe en qué orden están —«MACHO izquierda, HEMBRA derecha»— y ese
texto es el que se ve bajo la imagen, en lugar de un «AMBOS» fijo. Se puede
editar después con `PATCH /api/images/{id}`.

- `POST /api/species/{id}/images/bulk` guarda el lote y devuelve el resultado de
  cada archivo: un archivo dañado no pierde los demás.
- Progreso real con `XMLHttpRequest` (fetch no informa del avance).
- Un PNG/WebP con transparencia se guarda **sin convertir**, para que se vea sin
  fondo; antes pasaba a JPEG y se rellenaba de negro.
- Máximo **dos ilustraciones** por especie (macho y hembra). Una etiqueta «ambos»
  (o «ambas») sustituye a las demás. Las fotos son ilimitadas.
- La ficha muestra una ilustración en grande, o las dos lado a lado etiquetadas.
- **Con macho y hembra, tú eliges cuál se ve fuera**: el botón «Ver en árbol y
  Pokédex» (`POST /api/images/{id}/primary`) marca la ilustración principal.
  `services/images.main_image()` la usa para el árbol, la Pokédex y el álbum;
  las dos siguen viéndose en la ficha. Subir una ilustración nueva **no** cambia
  la que ya habías elegido.
- En la ficha, las fotos se recorren sin abrir el visor: flechas, contador
  «3 / 12» y tira de miniaturas en la pestaña «Fotos». El visor
  (`LightboxGallery`) añade teclado ←/→/Esc, deslizar en móvil y miniaturas.

- Validación con Pillow (no por extensión): un `.png` corrupto se rechaza.
- EXIF se respeta al orientar (`exif_transpose`) y se descarta al recomprimir: evita
  fotos giradas y elimina metadatos sensibles (GPS) sin pedirlo.
- Miniaturas WebP de 480 px: la Pokédex con 250 tarjetas carga ~20× menos datos.
- Nombres UUID en disco: sin colisiones, sin nombres con acentos, sin filtrar el nombre
  original del fichero.
- Borrar una imagen borra sus dos ficheros: nunca quedan huérfanos.

---

## 5 bis. Navegación móvil (regla que no se puede romper)

Por debajo de 1080 px la barra lateral desaparece y solo hay una barra inferior
con **cinco destinos**. Cualquier sección nueva debe entrar en el menú **«Más»**
(hoja inferior con Objetivos, Logros, Estadísticas, Ajustes, estado de
sincronización y cambio de tema), o el teléfono se queda sin forma de abrirla.

La navegación está definida en un único sitio (`src/lib/navigation.ts`) y una
prueba (`src/__tests__/navigation.test.ts`) falla si:

- una ruta de `App.tsx` no aparece en el menú,
- una sección del escritorio no es alcanzable en móvil,
- la barra inferior pasa de 5 destinos,
- o se repite un destino.

Ejecutar: `cd frontend && npm test`.

---

## 5 ter. El árbol de la colección (pantalla de inicio)

`GET /api/collection/landscape` devuelve las especies descubiertas separadas en
`birds` (grupo *aves*) y `ground` (resto), con su imagen principal si la tienen.

El dibujo (`src/components/CollectionTree.tsx`) es **SVG hecho a mano**: tronco,
ramas y copa con curvas de Bézier. No se generan imágenes ni se usan fotos de
terceros; los medallones son tus ilustraciones o fotos, y si una especie no
tiene imagen se muestran sus iniciales.

Dos maquetas, medidas en píxeles CSS (`ResizeObserver`), porque una sola no
sirve para las dos pantallas:

- **Ancha** (≥ 620 px): lienzo `1000 × 620`, copa de 252 × 146.
- **Alta** (< 620 px, móvil): lienzo `640 × 880` que ocupa **todo el ancho de la
  pantalla** (la tarjeta pierde márgenes y borde en móvil). Las imágenes son
  todavía más grandes (radio 58) y la copa lleva 7 huecos.

Antes el móvil reutilizaba el dibujo ancho: al ser estrecho, cada ave quedaba
de ~30 px y el árbol parecía una miniatura centrada. Ahora el árbol es lo
primero de la pantalla de inicio, justo bajo la cabecera.

Colocación: copa (9 huecos en ancho, 7 en alto) → ramas (4 y 3 posiciones por
rama, sobre las **mismas** curvas de Bézier que dibujan las ramas) → suelo
(3 hileras de 7/6/6 en ancho; 5+4 en alto). Antes de colocar se comprueba la
distancia al resto: si un hueco está ocupado o se sale del lienzo, se salta.
**Nunca se solapan**, aunque eso deje algún hueco libre. El resto se cuenta en
el pie («y N más que no caben»).

**Cada especie es un enlace**: se toca y se abre su ficha. En el móvil se
enseña antes una ficha rápida (nombre, imagen, grupo, rareza) con los botones
«Volver al árbol» y «Abrir ficha», para que un roce no cambie de pantalla; en
escritorio el clic va directo a `/pokedex/:id`. También responde al teclado
(`role="link"`, `tabIndex=0`, Enter/Espacio).

**Nada de aro, marco ni fondo**: no hay `clipPath` ni recorte circular (era lo
que cortaba las imágenes). La imagen se pinta entera con
`preserveAspectRatio="xMidYMid meet"` —escalada, nunca recortada— y solo lleva
una sombra ovalada suave debajo. Si es PNG con transparencia, se ve «posada»
sin fondo. Un punto de color en la esquina indica la rareza (con leyenda
debajo). Si falta la imagen, iniciales.

Lo vigila `src/__tests__/collection-tree.test.ts` (replica la geometría, exige
0 solapamientos para 0–19 aves y 0–21 animales de suelo, comprueba que las
imágenes son grandes y que no se reintroduce un `clipPath`).

---

## 6. Rendimiento

- Índices en `scientific_name`, `name_es`, `discovered`, `rarity_category`, fechas.
- La Pokédex pide 24 elementos por página y las miniaturas son WebP.
- El dashboard hace un puñado de agregados SQL, no carga la colección en memoria.
- El mapa pide puntos ligeros (sin geometría completa de la especie).

---

## 6 bis. Reglas de importación (para no romper datos)

- La **identidad** de una especie (`scientific_name`, `canonical_name`, `rank`) se fija al crearla.
  Un refresco externo nunca la reescribe: si lo hiciera, la ficha podría "convertirse" en otra
  especie y chocar con la restricción única `(canonical_name, rank)`.
- Un único sitio escribe las filas de `species_field_sources` por campo: `importer.apply_import`.
  La creación manual no las crea, así que no puede haber dos filas para el mismo campo.
- `species_service.find_field_source` consulta también `db.new` porque la sesión usa
  `autoflush=False`; comprobar solo en la base de datos deja pasar duplicados pendientes.
- Errores esperables: duplicado → `409` con mensaje en español; fuente caída o datos raros →
  `502` sin perder lo que ya había; nunca `500`.

---

## 7. Lo que falta / siguientes pasos razonables

| Pendiente | Nota |
|---|---|
| Integración IUCN | Requiere clave/acuerdo; hoy el estado se introduce a mano. |
| Polígonos de distribución | GBIF no los da para todas las especies; eBird los tiene tras registro. Se dibujarán cuando haya fuente fiable. |
| Migraciones Alembic | Solo si el esquema empieza a cambiar con datos reales. |
| Edición de descubrimientos desde la UI | La API ya lo soporta (`PATCH /api/discoveries/{id}`); falta el formulario. |
| Pruebas de UI automatizadas | 89 pruebas de backend + 11 de frontend (`npm test`) + `tsc` y build. No hay pruebas de render en navegador real. |
| Notificaciones de especies nuevas | Sin valor real sin fuente de avistamientos locales. |

# Propuestas de diseño: Pokédex y Álbum

Maquetas a escala (no son capturas de la app; no hay navegador en el entorno de
trabajo). Sirven para elegir, no como referencia de píxeles exactos.

## El problema

En la Pokédex, la tarjeta (`src/components/SpeciesCard.tsx`) pinta la imagen con
`object-fit: cover` en una caja de **4 / 3**. Las ilustraciones suelen ser
cuadradas o más altas que anchas, así que `cover` **recorta** por arriba y por
abajo: al animal le falta la cabeza, la cola o las patas.

Las seis propuestas comparten la misma base técnica: la ilustración va con
`object-fit: contain` y un poco de aire, **nunca** recortada, sin aro ni
`clipPath`. Lo que cambia es la presentación alrededor.

## Pokédex — elegida: la 5 (Vitrina) ✅

Implementada en `src/components/SpeciesCard.tsx` + `.species-plinth*` de
`src/styles.css`. La ilustración va entera (`object-fit: contain`), sin aro,
marco ni `clipPath`; solo las fotos reales van a sangre. El resto de propuestas
queda abajo como referencia histórica.

## Pokédex — seis opciones

| # | Nombre | Fichero | Qué la define | Cuándo conviene |
|---|---|---|---|---|
| 1 | Escaparate | `pokedex_1.png` | 3 columnas, ilustración grande sobre degradado que se funde con la tarjeta | equilibrio entre imagen y datos |
| 2 | Lámina de museo | `pokedex_2.png` | tarjeta blanca, doble filete, nombre serif centrado, número de lámina | tono naturalista y elegante |
| 3 | Hábitat difuminado | `pokedex_3.png` | 4 columnas, halo del color de la especie detrás del animal | ver muchas especies de golpe |
| 4 | Cuaderno de campo | `pokedex_4.png` | 2 columnas, renglones, margen de libreta y sello «VISTA 2026» | prioriza datos y lectura |
| 5 | Vitrina | `pokedex_5.png` | sin tarjeta: la ilustración flota con su sombra y solo queda el nombre | el más limpio y luminoso |
| 6 | Fichero por grupos | `pokedex_6.png` | secciones por grupo animal, índice lateral de letras, fichas pequeñas | catálogo grande y ordenado |

## Álbum — elegidas C + D ✅

Implementadas las dos en `src/pages/Album.tsx`, con un conmutador «Mapa / Hoja»
en la cabecera que recuerda la última vista elegida. El resto queda como
referencia.

## Álbum — siete opciones

| # | Nombre | Fichero | Qué la define | Cuándo conviene |
|---|---|---|---|---|
| A | Bitácora | `album_a.png` | línea de tiempo por meses, fecha grande al margen, tarjeta ancha con nota | leer los recuerdos uno a uno |
| B | Cromos | `album_b.png` | fotos pegadas con celo, algo giradas, fecha como sello | el más emocional |
| C ✅ | Mapa de recuerdos | `album_c.png` | mapa arriba con chinchetas y tira de fotos del sitio elegido | viajes y varios lugares |
| D ✅ | Hoja de contactos | `album_d.png` | miniaturas por mes, densidad alta, nombre al pasar el ratón | ver el año entero |
| E | Estantería | `album_e.png` | fotos apoyadas en baldas de madera, como un mueble de recuerdos | el más cálido y doméstico |
| F | Calendario | `album_f.png` | cuadrícula del mes, cada día con su recuerdo y los días vacíos en blanco | sales al campo muy a menudo |
| G | Cromo coleccionable | `album_g.png` | anverso con foto y reverso con lugar, fecha, rareza y grupo en lista | te gusta el formato «ficha» |

En el Álbum las **fotos reales** sí pueden ir a sangre (`cover`), porque son
fotos; lo que no se recorta nunca es la **ilustración** cuando no hay foto.

## Combinaciones que funcionan bien

- **1 + A**: la más continuista; la Pokédex mejora sin cambiar de tono y el
  Álbum deja de parecerse a ella.
- **5 + B**: la más personal; muy poca interfaz, todo el peso en los animales.
- **3 + D**: la más «catálogo»; máxima densidad en las dos pestañas.
- **2 + C**: la más cuidada; la Pokédex como láminas y el Álbum como mapa de
  viajes.

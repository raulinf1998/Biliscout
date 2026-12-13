# Propuestas de diseño: Pokédex y Álbum

Maquetas a escala (no son capturas de la app; no hay navegador en el entorno de
trabajo). Sirven para elegir, no como referencia de píxeles exactos.

## El problema

En la Pokédex, la tarjeta (`src/components/SpeciesCard.tsx`) pinta la imagen con
`object-fit: cover` en una caja de **4 / 3**. Las ilustraciones suelen ser
cuadradas o más altas que anchas, así que `cover` **recorta** por arriba y por
abajo: al animal le falta la cabeza, la cola o las patas. En el Álbum pasa algo
parecido cuando el recuerdo no tiene foto y cae en la ilustración.

## Pokédex

| # | Nombre | Fichero |
|---|---|---|
| 1 | Escaparate (3 columnas, imagen entera sobre degradado) | `pokedex_1.png` |
| 2 | Lámina de museo (tarjeta blanca, doble filete, serif centrado) | `pokedex_2.png` |
| 3 | Hábitat difuminado (4 columnas, halo de color de la especie) | `pokedex_3.png` |

Las tres comparten la misma base técnica: la ilustración va con
`object-fit: contain` y `padding`, **nunca** recortada, sin aro ni `clipPath`.
La diferencia es la presentación alrededor.

## Álbum

| # | Nombre | Fichero |
|---|---|---|
| A | Bitácora (línea de tiempo con fecha grande al margen) | `album_a.png` |
| B | Cromos (fotos pegadas con celo, sello de fecha) | `album_b.png` |

En el Álbum las **fotos reales** sí pueden ir a sangre (`cover`), porque son
fotos; lo que no se recorta nunca es la **ilustración** cuando no hay foto.

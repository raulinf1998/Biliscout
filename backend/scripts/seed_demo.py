"""Datos de demostración OPCIONALES para probar la interfaz.

IMPORTANTE: las fichas que genera este script contienen textos de ejemplo y
las imágenes son ilustraciones generadas geométricamente, NO ilustraciones
científicas reales. Su único fin es poder evaluar la interfaz antes de subir
tus propios datos. Bórralos desde la aplicación cuando empieces de verdad.

Uso:
    python backend/scripts/seed_demo.py --api http://localhost:8000
    python backend/scripts/seed_demo.py --api http://localhost:8000 --clear
"""
from __future__ import annotations

import argparse
import io
import sys

import httpx
from PIL import Image, ImageDraw

SPECIES = [
    {
        "scientific_name": "Picus viridis",
        "name_es": "Pito real",
        "name_en": "European Green Woodpecker",
        "family_name": "Picidae",
        "order_name": "Piciformes",
        "class_name": "Aves",
        "description": "El pito real es un pájaro carpintero de plumaje verde y píleo rojo, ligado a prados y dehesas donde busca hormigas en el suelo.",
        "physical_traits": "Entre 30 y 36 cm. Dorso verde oliva, obispillo amarillo, píleo y nuca rojos, antifaz negro.",
        "habitat": "Bosques abiertos, dehesas, prados arbolados y jardines con árboles maduros.",
        "feeding": "Se alimenta principalmente de hormigas y sus larvas, que captura en el suelo.",
        "behavior": "Solitario y territorial. Voz muy característica, semejante a una risa.",
        "reproduction": "Nidifica en cavidades que excava en troncos y ramas gruesas.",
        "migration": "Residente, con movimientos dispersivos en otoño.",
        "length_cm": 32,
        "weight_g": 180,
        "wingspan_cm": 42,
        "conservation_status": "LC",
        "quirks": "Su lengua puede extenderse varios centímetros más que su pico.",
        "discovery": {
            "discovered_on": "2026-05-14",
            "discovered_time": "09:30:00",
            "count_observed": 2,
            "notes": "Escuché su risa desde el camino y lo vi subir a un fresno.",
            "location": {
                "name": "Senda del Naranco",
                "latitude": 43.375,
                "longitude": -5.87,
                "country": "España",
                "region": "Asturias",
                "locality": "Oviedo",
            },
        },
        "_colors": ((150, 175, 105), (190, 52, 48)),
    },
    {
        "scientific_name": "Erithacus rubecula",
        "name_es": "Petirrojo europeo",
        "name_en": "European Robin",
        "family_name": "Muscicapidae",
        "order_name": "Passeriformes",
        "class_name": "Aves",
        "description": "El petirrojo europeo es un pequeño paseriforme inconfundible por su pecho anaranjado.",
        "physical_traits": "13-14 cm. Partes superiores pardas, pecho y cara naranja.",
        "habitat": "Bosques, setos, parques y jardines.",
        "feeding": "Insectos, gusanos y frutos.",
        "behavior": "Muy territorial, canta prácticamente todo el año.",
        "length_cm": 13.5,
        "weight_g": 18,
        "wingspan_cm": 22,
        "conservation_status": "LC",
        "discovery": {
            "discovered_on": "2026-03-02",
            "discovered_time": "07:45:00",
            "count_observed": 1,
            "notes": "Cantaba desde lo alto de un acebo.",
            "location": {
                "name": "Parque de Invierno",
                "latitude": 43.362,
                "longitude": -5.845,
                "country": "España",
                "region": "Asturias",
                "locality": "Oviedo",
            },
        },
        "_colors": ((178, 150, 120), (214, 118, 58)),
    },
    {
        "scientific_name": "Accipiter gentilis",
        "name_es": "Azor común",
        "name_en": "Northern Goshawk",
        "family_name": "Accipitridae",
        "order_name": "Accipitriformes",
        "class_name": "Aves",
        "description": "Rapaz forestal potente, de alas cortas y cola larga, especializada en cazar aves entre la vegetación.",
        "physical_traits": "48-61 cm. La hembra es mayor que el macho; cejas blancas marcadas.",
        "habitat": "Bosques maduros y campiñas arboladas.",
        "feeding": "Aves medianas y mamíferos pequeños.",
        "behavior": "Discreto y muy rápido en el vuelo de persecución.",
        "length_cm": 55,
        "weight_g": 800,
        "wingspan_cm": 105,
        "conservation_status": "LC",
        "discovery": {
            "discovered_on": "2026-01-18",
            "discovered_time": "17:10:00",
            "count_observed": 1,
            "notes": "Un ave joven cruzó el sendero al atardecer.",
            "location": {
                "name": "Robledal de Peñaflor",
                "latitude": 43.31,
                "longitude": -5.95,
                "country": "España",
                "region": "Asturias",
                "locality": "Grado",
            },
        },
        "_colors": ((140, 140, 132), (150, 120, 90)),
    },
    {
        "scientific_name": "Lutra lutra",
        "name_es": "Nutria europea",
        "name_en": "Eurasian Otter",
        "family_name": "Mustelidae",
        "order_name": "Carnivora",
        "class_name": "Mammalia",
        "description": "Mamífero acuático de la familia de los mustélidos, gran indicador de la calidad del agua.",
        "habitat": "Ríos, lagunas y costas con buena cobertura vegetal.",
        "feeding": "Peces, anfibios y crustáceos.",
        "length_cm": 120,
        "weight_g": 9000,
        "conservation_status": "NT",
        "discovery": {
            "discovered_on": "2025-11-09",
            "discovered_time": "06:50:00",
            "count_observed": 1,
            "notes": "Dejó un rastro de peces sobre una piedra.",
            "location": {
                "name": "Río Narcea",
                "latitude": 43.42,
                "longitude": -6.10,
                "country": "España",
                "region": "Asturias",
                "locality": "Cangas del Narcea",
            },
        },
        "_colors": ((120, 110, 100), (146, 110, 80)),
    },
]

# Rareza asignada MANUALMENTE por el usuario en la demo (no calculada por GBIF).
MANUAL_RARITY = {"Accipiter gentilis": "raro", "Lutra lutra": "muy raro"}


def illustration(name: str, base, accent, w=900, h=650) -> bytes:
    img = Image.new("RGB", (w, h), (250, 248, 242))
    d = ImageDraw.Draw(img)
    d.line([(0, h * 0.78), (w, h * 0.66)], fill=(150, 120, 88), width=9)
    for i in range(7):
        x = 90 + i * 120
        d.ellipse([x, h * 0.66 - 14 - i * 3, x + 52, h * 0.66 + 16], fill=(174, 190, 150))
    d.ellipse([w * 0.36, h * 0.34, w * 0.66, h * 0.72], fill=base)
    d.ellipse([w * 0.30, h * 0.30, w * 0.46, h * 0.50], fill=base)
    d.polygon([(w * 0.30, h * 0.38), (w * 0.22, h * 0.41), (w * 0.30, h * 0.44)], fill=(214, 150, 60))
    d.ellipse([w * 0.38, h * 0.36, w * 0.405, h * 0.385], fill=(30, 34, 28))
    d.ellipse([w * 0.46, h * 0.30, w * 0.60, h * 0.44], fill=accent)
    d.line([(w * 0.48, h * 0.72), (w * 0.48, h * 0.80)], fill=(120, 120, 110), width=5)
    d.line([(w * 0.58, h * 0.72), (w * 0.58, h * 0.80)], fill=(120, 120, 110), width=5)
    d.text((20, h - 30), f"[PLACEHOLDER] {name}", fill=(160, 160, 150))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=90)
    return buf.getvalue()


def photo(seed: int, w=1200, h=800) -> bytes:
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=(int(120 + 60 * t), int(140 + 55 * t), int(110 + 40 * t)))
    for i in range(26):
        x = (i * 137 + seed * 53) % w
        y = (i * 97 + seed * 31) % (h // 2)
        d.ellipse([x, y, x + 70, y + 44], fill=(70, 95, 70))
    d.ellipse([w * 0.4, h * 0.45, w * 0.62, h * 0.78], fill=(96, 120, 88))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=88)
    return buf.getvalue()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:8000")
    ap.add_argument("--clear", action="store_true", help="Borra las especies creadas por el seed")
    args = ap.parse_args()
    B = args.api.rstrip("/")

    if args.clear:
        r = httpx.get(f"{B}/api/species?page_size=200", timeout=30)
        for item in r.json()["items"]:
            if item["is_custom"] or True:
                httpx.delete(f"{B}/api/species/{item['id']}", timeout=30)
                print("borrada", item["name_es"] or item["scientific_name"])
        return 0

    created = []
    for idx, s in enumerate(SPECIES):
        payload = {k: v for k, v in s.items() if not k.startswith("_")}
        r = httpx.post(f"{B}/api/species", json=payload, timeout=30)
        if r.status_code != 201:
            print("omitida", s["name_es"], "->", r.json().get("detail"))
            continue
        sid = r.json()["id"]
        created.append((sid, s))
        base, accent = s["_colors"]
        httpx.post(
            f"{B}/api/species/{sid}/images",
            files={"file": ("ilustracion.jpg", illustration(s["name_es"], base, accent), "image/jpeg")},
            data={"kind": "illustration", "author": "Marcador de posición — sustitúyelo por tu ilustración"},
            timeout=30,
        )
        for k in range(2):
            httpx.post(
                f"{B}/api/species/{sid}/images",
                files={"file": (f"foto{k}.jpg", photo(idx + k), "image/jpeg")},
                data={
                    "kind": "personal",
                    "is_primary": "true" if k == 0 else "false",
                    "caption": "Fotografía de demostración",
                },
                timeout=30,
            )
        print("creada", s["name_es"], sid)

    for sid, s in created:
        cat = MANUAL_RARITY.get(s["scientific_name"])
        if cat:
            httpx.put(
                f"{B}/api/species/{sid}/rarity/manual",
                json={"category": cat, "note": "Asignada a mano en datos de demostración."},
                timeout=20,
            )

    r = httpx.get(f"{B}/api/dashboard", timeout=30)
    print("\nResumen:", r.json()["totals"])
    print("\nRecuerda: estos datos e imágenes son de DEMOSTRACIÓN. Bórralos con --clear.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Geocodificación inversa: de unas coordenadas a país / región / localidad.

Cuando el usuario toca el mapa al registrar un avistamiento, el formulario
rellena solo el país, la comunidad, la provincia y el municipio. Lo hace el
**servidor**, no el navegador:

  * el navegador nunca habla con terceros (nada se filtra, nada se bloquea por
    CORS),
  * la respuesta se cachea en `external_cache` (24 h): tocar el mismo punto dos
    veces no vuelve a salir a Internet,
  * si no hay red o Nominatim falla, se responde `ok: false` con un motivo y el
    formulario deja los campos como estaban (nunca se inventa un lugar).

Fuente: **Nominatim / OpenStreetMap**. Uso permitido con User-Agent propio y
como máximo una petición por segundo (aquí basta: solo se consulta al tocar el
mapa y el resultado queda cacheado).
"""
from __future__ import annotations

import logging
import math
from typing import Any

from ..config import settings
from . import external

log = logging.getLogger("biliscout.geocoding")

# Nombres de la respuesta de Nominatim → campo del formulario.
# `city`/`town`/`village` son intercambiables según el tamaño del municipio.
CITY_KEYS = ("city", "town", "village", "municipality", "hamlet", "isolated_dwelling")
REGION_KEYS = ("state", "region", "province", "county", "archipelago")
COUNTRY_KEYS = ("country",)


class GeocodeUnavailable(Exception):
    """No se pudo preguntar al servicio (sin red, límite de uso...)."""


def _valid(lat: float, lon: float) -> bool:
    return (
        isinstance(lat, (int, float))
        and isinstance(lon, (int, float))
        and math.isfinite(lat)
        and math.isfinite(lon)
        and -90 <= lat <= 90
        and -180 <= lon <= 180
    )


def _first(address: dict, keys: tuple[str, ...]) -> str | None:
    for key in keys:
        value = address.get(key)
        if value:
            return str(value)
    return None


def _display(details: dict[str, Any]) -> str:
    """Nombre corto y legible: municipio, provincia (país si no hay más)."""
    parts = [
        details.get("locality"),
        details.get("province"),
        details.get("region"),
        details.get("country"),
    ]
    clean = [p for p in parts if p]
    if not clean:
        return details.get("display_name") or ""
    # Sin repetir el mismo nombre dos veces («Asturias, Asturias» ni
    # «Asturias, Principado de Asturias»: si uno contiene al otro, se queda el
    # nombre corto).
    out: list[str] = []
    for part in clean:
        low = part.lower()
        if any(low == o.lower() or low in o.lower() for o in out):
            continue
        out = [o for o in out if o.lower() not in low]
        out.append(part)
    return ", ".join(out[:3])


def reverse(db, lat: float, lon: float) -> dict[str, Any]:
    """Devuelve ``{ok, country, region, locality, ...}`` para un punto.

    Nunca lanza: si falla, ``ok=False`` y un ``error`` legible para la UI.
    """
    if not settings.geocoding_enabled:
        return {"ok": False, "error": "La búsqueda de lugares está desactivada en el servidor."}
    if not _valid(lat, lon):
        return {"ok": False, "error": "Las coordenadas no son válidas."}

    params = {
        "lat": f"{lat:.6f}",
        "lon": f"{lon:.6f}",
        "format": "jsonv2",
        "addressdetails": 1,
        "zoom": 14,
        "accept-language": "es",
    }
    try:
        data = external.fetch_json(
            db,
            "nominatim",
            f"{settings.nominatim_url.rstrip('/')}/reverse",
            params,
            headers={"User-Agent": settings.gbif_user_agent, "Accept-Language": "es"},
            hours=24 * 30,  # un punto no cambia de país en un mes
        )
    except external.ExternalError as exc:
        log.info("geocodificación no disponible: %s", exc.message)
        raise GeocodeUnavailable(exc.message) from exc

    address = (data or {}).get("address") or {}
    if not isinstance(address, dict):
        address = {}

    details = {
        "country": _first(address, COUNTRY_KEYS),
        "country_code": (address.get("country_code") or "").upper() or None,
        "region": _first(address, REGION_KEYS),
        "province": address.get("county") or address.get("province") or None,
        "locality": _first(address, CITY_KEYS),
        "postcode": address.get("postcode"),
        "road": address.get("road") or address.get("pedestrian") or None,
        "display_name": (data or {}).get("display_name"),
        "lat": float((data or {}).get("lat") or lat),
        "lon": float((data or {}).get("lon") or lon),
    }
    details["name"] = _display(details)
    return {"ok": True, **details}

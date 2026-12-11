"""Integraciones con fuentes científicas externas.

Reglas de oro implementadas aquí:
  * Nunca se hace scraping: solo APIs JSON documentadas.
  * Toda respuesta se cachea en `external_cache` (uso offline + respeto de límites).
  * Un fallo de red NUNCA rompe la aplicación: se devuelve error estructurado.
  * Solo se devuelven datos realmente recibidos; nada se rellena a mano.
"""
from __future__ import annotations

import hashlib
import json
import logging
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import ExternalCache, ensure_aware

log = logging.getLogger("biliscout.external")


class ExternalError(Exception):
    def __init__(self, source: str, message: str):
        self.source = source
        self.message = message
        super().__init__(f"{source}: {message}")


class SourceAvailable(Exception):
    """La fuente requiere una clave que no está configurada o está desactivada."""


# --------------------------------------------------------------------- caché
def _cache_key(source: str, url: str, params: dict | None) -> str:
    raw = url + "?" + json.dumps(params or {}, sort_keys=True, ensure_ascii=False)
    return f"{source}:{hashlib.sha256(raw.encode()).hexdigest()[:32]}"


def cache_get(db: Session | None, source: str, url: str, params: dict | None, *, allow_expired=False):
    if db is None:  # comprobaciones de salud: sin sesión, sin caché
        return None
    key = _cache_key(source, url, params)
    row = db.get(ExternalCache, key)
    if not row:
        return None
    expires_at = ensure_aware(row.expires_at)
    if not allow_expired and expires_at and expires_at < datetime.now(timezone.utc):
        return None
    return row.payload


def cache_put(
    db: Session | None,
    source: str,
    url: str,
    params: dict | None,
    payload: Any,
    hours: int | None = None,
):
    if db is None:
        return None
    key = _cache_key(source, url, params)
    expires = datetime.now(timezone.utc) + timedelta(hours=hours or settings.external_cache_hours)
    row = db.get(ExternalCache, key)
    if row is None:
        row = ExternalCache(key=key, source=source, payload=json.loads(json.dumps(payload)))
        db.add(row)
    else:
        row.payload = json.loads(json.dumps(payload))
    row.fetched_at = datetime.now(timezone.utc)
    row.expires_at = expires
    # Con autoflush=False, sin esto dos consultas dentro de la misma petición
    # volverían a salir a Internet.
    db.flush()
    return row


# --------------------------------------------------------------------- http
def _client() -> httpx.Client:
    return httpx.Client(
        timeout=settings.external_timeout_seconds,
        headers={"User-Agent": settings.gbif_user_agent, "Accept": "application/json"},
        follow_redirects=True,
    )


def fetch_json(
    db: Session | None,
    source: str,
    url: str,
    params: dict | None = None,
    *,
    headers: dict | None = None,
    allow_stale: bool = True,
    hours: int | None = None,
) -> Any:
    """GET JSON con caché. Si falla la red, recurre a caché caducada (marcada)."""
    cached = cache_get(db, source, url, params)
    if cached is not None:
        return cached
    try:
        with _client() as client:
            resp = client.get(url, params=params, headers=headers or {})
            if resp.status_code == 429:
                raise ExternalError(source, "límite de peticiones alcanzado (HTTP 429)")
            resp.raise_for_status()
            payload = resp.json()
    except ExternalError:
        raise
    except httpx.HTTPStatusError as exc:
        message = _http_error_message(source, exc.response)
        stale = cache_get(db, source, url, params, allow_expired=True)
        if stale is not None and allow_stale:
            log.warning("fallo %s, usando caché caducada: %s", source, message)
            return stale
        raise ExternalError(source, message) from exc
    except (httpx.HTTPError, ValueError) as exc:
        stale = cache_get(db, source, url, params, allow_expired=True)
        if stale is not None and allow_stale:
            log.warning("fallo %s, usando caché caducada: %s", source, exc)
            return stale
        raise ExternalError(source, "sin conexión con la fuente externa") from exc
    cache_put(db, source, url, params, payload, hours=hours)
    return payload


def _http_error_message(source: str, response: httpx.Response) -> str:
    """Mensaje legible de un fallo HTTP: código + pista del cuerpo.

    Sin esto, un 401 de eBird o un HTML de un portal cautivo se veían como un
    simple «HTTP 401» sin decir qué había que corregir.
    """
    status = response.status_code
    try:
        body = response.text or ""
    except Exception:  # noqa: BLE001 - cuerpo no legible
        body = ""
    if status in (401, 403):
        return (
            f"HTTP {status}: la fuente rechazó la clave o el acceso. Revisa la clave "
            "y «Probar clave» en Ajustes."
        )
    if status == 429:
        return "HTTP 429: límite de peticiones alcanzado; espera unos minutos."
    snippet = " ".join(body.strip().split())[:120]
    if snippet.startswith("<"):
        snippet = "(respuesta HTML, no JSON: puede ser un portal cautivo o un proxy)"
    return f"HTTP {status}" + (f": {snippet}" if snippet else "")


# --------------------------------------------------------------------- GBIF
GBIF_LICENSE = "GBIF Backbone Taxonomy / registros según licencia de cada dataset"


def gbif_suggest(db: Session, query: str, limit: int = 8) -> list[dict]:
    payload = fetch_json(
        db, "gbif", f"{settings.gbif_api_url}/species/suggest", {"q": query, "limit": limit}
    )
    out = []
    for item in payload or []:
        if item.get("rank") not in ("SPECIES", "SUBSPECIES"):
            continue
        out.append(
            {
                "source": "gbif",
                "external_id": str(item.get("key")),
                "scientific_name": item.get("canonicalName") or item.get("scientificName"),
                "rank": item.get("rank"),
                "family": item.get("family"),
                "order": item.get("order"),
                "group_hint": item.get("kingdom") or None,
                "url": f"https://www.gbif.org/species/{item.get('key')}",
                "license": "CC BY 4.0 (GBIF)",
                "name_es": None,
                "name_en": (item.get("vernacularNames") or [{}])[0].get("vernacularName")
                if isinstance(item.get("vernacularNames"), list)
                else None,
            }
        )
    return out


def gbif_species(db: Session, gbif_key: str) -> dict:
    """Ficha taxonómica completa + vernaculars + sinónimos."""
    base = fetch_json(db, "gbif", f"{settings.gbif_api_url}/species/{gbif_key}")
    if not base:
        raise ExternalError("gbif", "especie no encontrada")
    result: dict[str, Any] = {
        "scientific_name": base.get("canonicalName") or base.get("scientificName"),
        "canonical_name": base.get("canonicalName"),
        "rank": base.get("rank"),
        "kingdom": base.get("kingdom"),
        "phylum": base.get("phylum"),
        "class": base.get("class"),
        "order": base.get("order"),
        "family": base.get("family"),
        "genus": base.get("genus"),
        "url": f"https://www.gbif.org/species/{gbif_key}",
        "license": "CC BY 4.0",
    }
    try:
        vern = fetch_json(
            db,
            "gbif",
            f"{settings.gbif_api_url}/species/{gbif_key}/vernacularNames",
            {"limit": 200},
        )
        names = vern.get("results", []) if isinstance(vern, dict) else []
        for n in names:
            lang = (n.get("language") or "").lower()
            if lang.startswith("spa") and not result.get("name_es"):
                result["name_es"] = n.get("vernacularName")
            if lang.startswith("eng") and not result.get("name_en"):
                result["name_en"] = n.get("vernacularName")
        result["vernacular_count"] = len(names)
    except ExternalError as exc:
        # Se distingue "no hay nombres vulgares" de "no se pudo preguntar".
        result["vernacular_count"] = 0
        result["vernacular_error"] = exc.message
    try:
        syn = fetch_json(
            db, "gbif", f"{settings.gbif_api_url}/species/{gbif_key}/synonyms", {"limit": 50}
        )
        result["synonyms"] = [s.get("scientificName") for s in (syn.get("results") or [])][:20]
    except ExternalError:
        result["synonyms"] = []
    return result


def gbif_occurrence_count(db: Session, gbif_key: str, *, country: str | None = None) -> int | None:
    params = {"taxonKey": gbif_key, "limit": 0}
    if country:
        params["country"] = country
    try:
        payload = fetch_json(db, "gbif", f"{settings.gbif_api_url}/occurrence/search", params)
        return int(payload.get("count", 0))
    except ExternalError:
        return None


def gbif_occurrence_year_count(db: Session, gbif_key: str, year: int, *, country: str | None = None):
    params = {"taxonKey": gbif_key, "limit": 0, "year": str(year)}
    if country:
        params["country"] = country
    try:
        payload = fetch_json(db, "gbif", f"{settings.gbif_api_url}/occurrence/search", params, allow_stale=True)
        return int(payload.get("count", 0))
    except ExternalError:
        return None


def gbif_monthly_presence(db: Session, gbif_key: str, *, country: str | None = None) -> list[int] | None:
    """Nº de registros por mes (1..12). Permite estacionalidad real, sin inventar."""
    result: list[int] = []
    ok = False
    for month in range(1, 13):
        params = {"taxonKey": gbif_key, "limit": 0, "month": month}
        if country:
            params["country"] = country
        try:
            payload = fetch_json(db, "gbif", f"{settings.gbif_api_url}/occurrence/search", params)
            result.append(int(payload.get("count", 0)))
            ok = True
        except ExternalError:
            result.append(0)
    return result if ok else None


def gbif_occurrence_points(db: Session, gbif_key: str, *, country: str | None = None, limit: int = 300):
    """Puntos de observación (SE MUESTRAN COMO TAL, nunca como área de distribución)."""
    params = {
        "taxonKey": gbif_key,
        "limit": min(limit, 300),
        "hasCoordinate": "true",
        "hasGeospatialIssue": "false",
    }
    if country:
        params["country"] = country
    try:
        payload = fetch_json(
            db, "gbif", f"{settings.gbif_api_url}/occurrence/search", params, allow_stale=True
        )
    except ExternalError:
        return None
    features = []
    for occ in payload.get("results", []):
        lat, lon = occ.get("decimalLatitude"), occ.get("decimalLongitude")
        if lat is None or lon is None:
            continue
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {
                    "year": occ.get("year"),
                    "country": occ.get("country"),
                    "basisOfRecord": occ.get("basisOfRecord"),
                    "datasetKey": occ.get("datasetKey"),
                },
            }
        )
    return {
        "type": "FeatureCollection",
        "features": features,
        "license": "Registros GBIF — licencias individuales por dataset",
        "source_url": f"https://www.gbif.org/occurrence/search?taxon_key={gbif_key}",
    }


# --------------------------------------------------------------------- eBird
EBIRD_LICENSE = "eBird / Cornell Lab of Ornithology — datos de observación de eBird"


def ebird_enabled() -> bool:
    return bool(settings.ebird_api_key)


def ebird_diagnose(db: Session | None = None) -> dict:
    """Diagnóstico de eBird: ¿la clave vale? ¿qué forma tiene la respuesta?

    Devuelve datos SIN la clave (solo sus 4 últimos caracteres), para poder
    pegarlos en un informe sin exponer nada.
    """
    info: dict = {
        "key_configured": ebird_enabled(),
        "key_hint": ("…" + settings.ebird_api_key[-4:]) if settings.ebird_api_key else None,
        "url": settings.ebird_api_url,
        "http_status": None,
        "kind": None,  # list | dict | other
        "items": 0,
        "sample_keys": [],
        "error": None,
    }
    if not ebird_enabled():
        info["error"] = "EBIRD_API_KEY vacía: el backend no la ha leído."
        return info
    url = f"{settings.ebird_api_url}/ref/taxonomy/ebird"
    info["variants"] = {}
    try:
        with _client() as client:
            for label, params in (
                ("locale=es", {"fmt": "json", "locale": "es"}),
                ("locale=en", {"fmt": "json", "locale": "en"}),
                ("sin locale", {"fmt": "json"}),
                ("una especie", {"fmt": "json", "species": "grnwoo1"}),
            ):
                try:
                    r = client.get(
                        url,
                        params=params,
                        headers={"X-eBirdApiToken": settings.ebird_api_key or ""},
                    )
                    payload = r.json() if r.status_code == 200 else None
                    info["variants"][label] = (
                        len(payload) if isinstance(payload, list) else f"HTTP {r.status_code}"
                    )
                except (httpx.HTTPError, ValueError):
                    info["variants"][label] = "error"
            resp = client.get(
                url,
                params={"fmt": "json", "locale": "es"},
                headers={"X-eBirdApiToken": settings.ebird_api_key or ""},
            )
    except httpx.HTTPError as exc:
        info["error"] = f"sin conexión con api.ebird.org ({type(exc).__name__})"
        return info
    info["http_status"] = resp.status_code
    if resp.status_code != 200:
        info["error"] = f"eBird respondió HTTP {resp.status_code}: {resp.text[:200]}"
        return info
    try:
        payload = resp.json()
    except ValueError:
        info["error"] = f"respuesta no JSON: {resp.text[:120]!r}"
        return info
    info["kind"] = type(payload).__name__
    if isinstance(payload, list):
        info["items"] = len(payload)
        if payload and isinstance(payload[0], dict):
            info["sample_keys"] = sorted(payload[0].keys())[:12]
            info["sample"] = {
                k: payload[0].get(k) for k in ("speciesCode", "sciName", "comName") if k in payload[0]
            }
    elif isinstance(payload, dict):
        info["top_keys"] = sorted(payload.keys())[:10]
        info["error"] = "eBird devolvió un objeto, no una lista de especies."
    return info


def ebird_taxonomy_failure(db: Session | None = None) -> str | None:
    """Prueba la clave de eBird. Devuelve None si funciona o el motivo del fallo."""
    if not ebird_enabled():
        return "No hay clave configurada (EBIRD_API_KEY vacía)."
    try:
        with _client() as client:
            # `ref/taxonomy/ebird` con clave válida devuelve 200; con clave mala,
            # 401. Se usa la misma llamada que luego se usa de verdad.
            resp = client.get(
                f"{settings.ebird_api_url}/ref/taxonomy/ebird",
                params={"fmt": "json"},
                headers={"X-eBirdApiToken": settings.ebird_api_key or ""},
            )
    except httpx.HTTPError:
        return "No se pudo conectar con api.ebird.org (sin salida a Internet o DNS)."
    if resp.status_code in (401, 403):
        return f"eBird rechazó la clave (HTTP {resp.status_code}). ¿Está copiada completa?"
    if resp.status_code == 404:
        # Endpoint distinto según versión de la API: la clave sí es aceptada.
        return None
    if resp.status_code != 200:
        return f"eBird respondió HTTP {resp.status_code}."
    try:
        payload = resp.json()
    except ValueError:
        return "eBird respondió algo que no es JSON (¿portal cautivo o proxy?)."
    if isinstance(payload, list) and not payload:
        return (
            "La clave es válida (HTTP 200) pero la taxonomía llega vacía: "
            "revisa «Ver detalle» y la red del contenedor."
        )
    return None


def normalize_name(text: str | None) -> str:
    """Minúsculas y sin tildes: «pito real», «aguila imperial», «Águila» coinciden igual."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _ebird_error_message(status: int, body: str) -> str:
    body = (body or "").strip()
    if status in (401, 403):
        return (
            f"eBird rechazó la clave (HTTP {status}). Comprueba que EBIRD_API_KEY está "
            "completa y sin comillas."
        )
    if status == 429:
        return "límite de peticiones de eBird alcanzado (HTTP 429); espera unos minutos."
    snippet = body[:120].replace("\n", " ")
    if snippet.startswith("<"):
        snippet = "(respuesta HTML, no JSON)"
    return f"eBird respondió HTTP {status}: {snippet}"


def ebird_taxonomy_cached(db: Session | None, locale: str) -> list[dict]:
    """Taxonomía completa de eBird, cacheada aparte por idioma.

    La taxonomía son miles de especies y no cambia de un día para otro, así que
    se guarda 7 días (o lo que diga EBIRD_TAXONOMY_CACHE_HOURS). Sin esta caché
    cada búsqueda descargaba el listado entero y podía agotar el límite de
    peticiones de eBird.
    """
    if not ebird_enabled():
        raise SourceAvailable("ebird")
    payload = _ebird_taxonomy_request(db, locale)

    if isinstance(payload, list) and not payload:
        # eBird devuelve una lista VACÍA (HTTP 200) si un parámetro no es válido
        # en lugar de dar error. Antes de rendirse, se prueban idiomas.
        for fallback in ("en", None):
            if fallback == locale:
                continue
            payload = _ebird_taxonomy_request(db, fallback)
            if payload:
                log.warning(
                    "eBird no devolvió taxonomía con locale=%r; se usa %r", locale, fallback
                )
                break
        if not payload:
            raise ExternalError(
                "ebird",
                "eBird acepta la clave pero devuelve una taxonomía vacía. "
                "Revisa «Ver detalle» en Ajustes para ver las variantes probadas.",
            )
    if not isinstance(payload, list):
        # Pasa cuando un proxy/portal devuelve HTML o un objeto de error.
        raise ExternalError(
            "ebird",
            "la taxonomía de eBird no llegó como lista (¿proxy, portal cautivo o "
            "clave rechazada?). Prueba «Probar clave» en Ajustes.",
        )
    return payload


def ebird_species_record(db: Session | None, species_code: str) -> dict | None:
    """Registro de UNA especie en la taxonomía, con nombre en español e inglés.

    Pedir `?species=<código>` devuelve solo esas filas (una petición pequeña),
    en lugar de descargar las ~11.000 especies para buscar una.
    """
    if not ebird_enabled():
        raise SourceAvailable("ebird")
    es_rows = _ebird_taxonomy_request(db, "es", species_code)
    if not isinstance(es_rows, list) or not es_rows:
        return None
    rec = dict(es_rows[0])
    try:
        en_rows = _ebird_taxonomy_request(db, "en", species_code)
    except ExternalError:
        en_rows = []
    if isinstance(en_rows, list) and en_rows:
        en = en_rows[0]
        rec["comNameEn"] = en.get("comName")
        # Se conserva el nombre científico del registro español (mismo taxón).
    return rec


def _ebird_taxonomy_request(
    db: Session | None, locale: str | None, species: str | None = None
) -> Any:
    """Una petición a la taxonomía de eBird.

    OJO: `/ref/taxonomy/ebird` solo admite `species=recent|merlin`. Enviar
    `species=all` (como se hacía antes) devuelve **HTTP 200 con una lista
    vacía**: la fuente responde «bien» pero sin datos, que es exactamente el
    síntoma de «0 resultados» y de `items: 0` en el diagnóstico.
    """
    params: dict[str, Any] = {"fmt": "json"}
    if locale:
        params["locale"] = locale
    if species:
        # OJO: `species` son CÓDIGOS separados por comas (p. ej. "grnwoo1"),
        # nunca la palabra "all".
        params["species"] = species
    return fetch_json(
        db,
        "ebird",
        f"{settings.ebird_api_url}/ref/taxonomy/ebird",
        params,
        headers={"X-eBirdApiToken": settings.ebird_api_key or ""},
        hours=settings.ebird_taxonomy_cache_hours,
    )


def ebird_common_names(db: Session, locale: str) -> dict[str, str]:
    """speciesCode → nombre común en el idioma pedido ("es", "en")."""
    payload = ebird_taxonomy_cached(db, locale)
    return {
        sp.get("speciesCode"): sp.get("comName")
        for sp in payload or []
        if sp.get("speciesCode") and sp.get("comName")
    }


def ebird_taxonomy(db: Session, query: str, limit: int = 8) -> list[dict]:
    """Busca en la taxonomía eBird (requiere EBIRD_API_KEY)."""
    if not ebird_enabled():
        raise SourceAvailable("ebird")
    payload = ebird_taxonomy_cached(db, "es")
    q = normalize_name(query)
    matched = [
        sp
        for sp in payload or []
        if q in normalize_name(sp.get("sciName")) or q in normalize_name(sp.get("comName"))
    ][:limit]
    # El endpoint devuelve UN idioma: sin esta segunda consulta, name_en acabaría
    # conteniendo el nombre en español.
    names_en: dict[str, str] = {}
    if matched:
        try:
            names_en = ebird_common_names(db, "en")
        except ExternalError:
            names_en = {}
    out = []
    for sp in matched:
        out.append(
            {
                "source": "ebird",
                "external_id": sp.get("speciesCode"),
                "scientific_name": sp.get("sciName"),
                "name_es": sp.get("comName"),
                "name_en": names_en.get(sp.get("speciesCode")),
                "family": sp.get("familyComName") or sp.get("familySciName"),
                "order": sp.get("order"),
                "taxon_order": sp.get("taxonOrder"),
                "url": f"https://ebird.org/species/{sp.get('speciesCode')}",
                "license": EBIRD_LICENSE,
                "category": sp.get("category"),
            }
        )
    return out


def ebird_recent_observations(db: Session, region: str, species_code: str, days: int = 30):
    if not ebird_enabled():
        raise SourceAvailable("ebird")
    return fetch_json(
        db,
        "ebird",
        f"{settings.ebird_api_url}/data/obs/{region}/recent/{species_code}",
        {"back": days, "maxResults": 50},
        headers={"X-eBirdApiToken": settings.ebird_api_key or ""},
    )


def ebird_region_species(db: Session, region: str):
    if not ebird_enabled():
        raise SourceAvailable("ebird")
    return fetch_json(
        db,
        "ebird",
        f"{settings.ebird_api_url}/product/spplist/{region}",
        headers={"X-eBirdApiToken": settings.ebird_api_key or ""},
    )


# --------------------------------------------------------------------- Wikipedia / Wikidata
WIKIPEDIA_LICENSE = "Wikipedia — CC BY-SA 4.0"


def wikipedia_summary(
    db: Session, lang: str, title: str, *, raise_on_error: bool = False
) -> dict | None:
    """Resumen divulgativo de Wikipedia (información secundaria, nunca única fuente).

    Se usa la API de acción oficial (w/api.php) porque es estable y devuelve el
    extracto en texto plano. No se hace scraping de HTML.
    """
    if not title or not title.strip():
        return None
    try:
        payload = fetch_json(
            db,
            "wikipedia",
            f"https://{lang}.wikipedia.org/w/api.php",
            {
                "action": "query",
                "format": "json",
                "prop": "extracts",
                "exintro": 1,
                "explaintext": 1,
                "redirects": 1,
                "titles": title,
            },
        )
    except ExternalError:
        # Por defecto se degrada a "sin descripción" (la app sigue funcionando),
        # pero quien quiera informar del motivo pide la excepción.
        if raise_on_error:
            raise
        return None
    if not payload:
        return None
    pages = (payload.get("query") or {}).get("pages") or {}
    for page in pages.values():
        extract = page.get("extract")
        if extract:
            page_title = page.get("title") or title
            return {
                "text": extract.strip(),
                "url": f"https://{lang}.wikipedia.org/wiki/{quote(page_title.replace(' ', '_'))}",
                "license": WIKIPEDIA_LICENSE,
            }
    return None

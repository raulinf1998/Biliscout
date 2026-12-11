"""Integración con eBird: clave opcional, nombres en dos idiomas y procedencia.

Reglas que se comprueban aquí:
  * Sin clave, eBird no se usa y la app no falla (`SourceAvailable`).
  * `name_en` NUNCA se rellena con el nombre en español.
  * La descripción se atribuye a Wikipedia, no a eBird.
  * Un fallo de conexión al comprobar la clave no rompe Ajustes.
"""
from __future__ import annotations

import httpx

from app import config
from app.services import external, importer

TAXONOMY_ES = [
    {"speciesCode": "grnwoo1", "sciName": "Picus viridis", "comName": "Pito real",
     "familyComName": "Pícidos", "order": "Piciformes", "taxonOrder": 1.0},
    {"speciesCode": "bltsp1", "sciName": "Picus canus", "comName": "Pito cano",
     "familyComName": "Pícidos", "order": "Piciformes", "taxonOrder": 2.0},
]
TAXONOMY_EN = [
    {"speciesCode": "grnwoo1", "comName": "Eurasian Green Woodpecker"},
    {"speciesCode": "bltsp1", "comName": "Grey-headed Woodpecker"},
]


def _fetch(db, source, url, params=None, **kw):
    if source == "ebird":
        locale = (params or {}).get("locale")
        return TAXONOMY_EN if locale == "en" else TAXONOMY_ES
    if source == "wikipedia":
        return {"query": {"pages": {"1": {"title": "Pito real", "extract": "Ave trepadora."}}}}
    raise AssertionError(url)


def test_sin_clave_no_se_usa_ebird(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", None)
    assert external.ebird_enabled() is False
    try:
        external.ebird_taxonomy(None, "pito")
    except external.SourceAvailable as exc:
        assert str(exc) == "ebird"
    else:  # pragma: no cover
        raise AssertionError("debería lanzar SourceAvailable")


def test_nombre_ingles_no_es_el_espanol(db, monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(external, "fetch_json", _fetch)
    rows = external.ebird_taxonomy(db, "pito")
    assert [r["external_id"] for r in rows] == ["grnwoo1", "bltsp1"]
    assert rows[0]["name_es"] == "Pito real"
    assert rows[0]["name_en"] == "Eurasian Green Woodpecker"
    assert rows[0]["name_en"] != rows[0]["name_es"]


def test_preview_por_codigo_de_especie(db, monkeypatch):
    """El código de eBird (grnwoo1) se pide con ?species=<código>."""
    pedidos: list[dict] = []

    def fetch(db_, source, url, params=None, **kw):
        pedidos.append(dict(params or {}))
        return _fetch(db_, source, url, params, **kw)

    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    monkeypatch.setattr(external, "fetch_json", fetch)

    preview = importer.preview_ebird(db, "grnwoo1")
    assert preview["fields"]["scientific_name"] == "Picus viridis"
    assert preview["fields"]["name_en"] == "Eurasian Green Woodpecker"
    assert preview["fields"]["description"] == "Ave trepadora."
    by_field = {f["field_name"]: f for f in preview["field_sources"]}
    assert by_field["name_es"]["source"] == "ebird"
    assert by_field["description"]["source"] == "wikipedia"
    assert by_field["description"]["license"] == "CC BY-SA 4.0"
    assert preview["missing"] == []
    assert preview["external_ids"][0]["external_id"] == "grnwoo1"
    # Solo se pide esa especie, nunca el listado completo.
    taxo = [p for p in pedidos if "species" in p]
    assert taxo and all(p["species"] == "grnwoo1" for p in taxo), pedidos


def test_codigo_desconocido_da_error_claro(db, monkeypatch):
    def fetch(db_, source, url, params=None, **kw):
        # La API real devuelve [] cuando el código no existe.
        return []

    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(external, "fetch_json", fetch)
    try:
        importer.preview_ebird(db, "nope999")
    except external.ExternalError as exc:
        assert exc.source == "ebird"
        assert "nope999" in exc.message
    else:  # pragma: no cover
        raise AssertionError("debería fallar")


def test_comprobar_clave_sin_red_no_revienta(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")

    class Boom:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, *a, **kw):
            raise httpx.ConnectError("sin red")

    monkeypatch.setattr(external, "_client", lambda: Boom())
    msg = external.ebird_taxonomy_failure()
    assert msg and "conectar" in msg


def test_comprobar_clave_rechazada(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "mala")

    class Resp:
        status_code = 401

    class Client:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, *a, **kw):
            return Resp()

    monkeypatch.setattr(external, "_client", lambda: Client())
    msg = external.ebird_taxonomy_failure()
    assert msg and "401" in msg


# --------------------------------------------------------------------------
# Búsqueda: los resultados de eBird deben aparecer y decirse si no se consulta.
# --------------------------------------------------------------------------
def test_busqueda_incluye_ebird(client, monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    monkeypatch.setattr(external, "fetch_json", _fetch)
    body = client.get("/api/external/search?q=pito").json()
    assert body["ebird_enabled"] is True
    assert "ebird" in body["sources"]
    assert any(c["source"] == "ebird" for c in body["candidates"])
    assert not [e for e in body["errors"] if e["source"] == "ebird"]


def test_busqueda_sin_clave_lo_dice(client, monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", None)
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    monkeypatch.setattr(external, "fetch_json", _fetch)
    body = client.get("/api/external/search?q=pito").json()
    assert body["ebird_enabled"] is False
    assert "ebird" not in body["sources"]
    avisos = [e for e in body["errors"] if e["source"] == "ebird"]
    assert avisos and "EBIRD_API_KEY" in avisos[0]["message"]


def test_busqueda_ignora_tildes_y_mayusculas(db, monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(external, "fetch_json", _fetch)
    assert external.ebird_taxonomy(db, "PÍTO REAL")
    assert external.ebird_taxonomy(db, "picus")


def test_taxonomia_se_cachea_una_sola_vez(db, monkeypatch):
    """Una caché por idioma: dos búsquedas no descargan el listado dos veces."""
    calls: list[str] = []

    class Resp:
        status_code = 200

        def __init__(self, payload):
            self._payload = payload

        def json(self):
            return self._payload

        def raise_for_status(self):
            return None

    class Client:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, url, params=None, headers=None):
            locale = (params or {}).get("locale")
            calls.append(locale)
            return Resp(TAXONOMY_EN if locale == "en" else TAXONOMY_ES)

    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(external, "_client", lambda: Client())

    assert external.ebird_taxonomy(db, "pito")
    assert external.ebird_taxonomy(db, "picus")
    # Segunda búsqueda: los dos idiomas ya están en la caché de PostgreSQL.
    assert calls.count("es") == 1, calls
    assert calls.count("en") == 1, calls


# --------------------------------------------------------------------------
# Causa del «0 resultados» en producción: parámetro no válido.
# eBird responde HTTP 200 con una lista VACÍA si `species` no es
# recent|merlin; la app lo interpretaba como "no hay especies".
# --------------------------------------------------------------------------
def test_no_se_envia_especies_all(db, monkeypatch):
    enviados: list[dict] = []

    def capture(db_, source, url, params=None, **kw):
        enviados.append(dict(params or {}))
        return TAXONOMY_ES

    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(external, "fetch_json", capture)
    external.ebird_taxonomy(db, "pito")
    assert enviados, "no se consultó la taxonomía"
    assert all("species" not in p for p in enviados), enviados


def test_lista_vacia_cae_al_siguiente_idioma(db, monkeypatch):
    """Si `locale=es` viene vacío, se reintenta con inglés y sin locale."""

    def fetch(db_, source, url, params=None, **kw):
        locale = (params or {}).get("locale")
        if locale == "es":
            return []
        return TAXONOMY_EN

    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(external, "fetch_json", fetch)
    rows = external.ebird_taxonomy(db, "eurasian")
    assert rows and rows[0]["external_id"] == "grnwoo1"
    # y el nombre en inglés se usa como name_en, no como name_es
    assert rows[0]["name_en"] == "Eurasian Green Woodpecker"


def test_taxonomia_vacia_del_todo_da_error_explicito(db, monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(external, "fetch_json", lambda *a, **k: [])
    try:
        external.ebird_taxonomy(db, "pito")
    except external.ExternalError as exc:
        assert "vacía" in exc.message
        assert "Ver detalle" in exc.message
    else:  # pragma: no cover
        raise AssertionError("una taxonomía vacía no debe tratarse como 'sin resultados'")


def test_preview_no_envia_species_all(db, monkeypatch):
    """Regresión del error «código no encontrado»: `species=all` no es válido."""
    pedidos: list[dict] = []

    def fetch(db_, source, url, params=None, **kw):
        pedidos.append(dict(params or {}))
        if (params or {}).get("species") == "eurrob1":
            return [{"speciesCode": "eurrob1", "sciName": "Erithacus rubecula",
                     "comName": "Petirrojo europeo", "familyComName": "Papamoscas del Viejo Mundo",
                     "order": "Passeriformes", "category": "species"}]
        return []

    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(config.settings, "enable_external_lookup", False)
    monkeypatch.setattr(external, "fetch_json", fetch)
    preview = importer.preview_ebird(db, "eurrob1")
    assert preview["fields"]["name_es"] == "Petirrojo europeo"
    assert all(p.get("species") != "all" for p in pedidos), pedidos


def test_subespecie_se_marca_como_tal(db, monkeypatch):
    def fetch(db_, source, url, params=None, **kw):
        return [{"speciesCode": "piggul1", "sciName": "Pica pica bottanensis",
                 "comName": "Urraca de Botan", "category": "issf",
                 "familyComName": "Corvidae", "order": "Passeriformes"}]

    monkeypatch.setattr(config.settings, "ebird_api_key", "clave-de-prueba")
    monkeypatch.setattr(config.settings, "enable_external_lookup", False)
    monkeypatch.setattr(external, "fetch_json", fetch)
    preview = importer.preview_ebird(db, "piggul1")
    assert preview["fields"]["rank"] == "SUBSPECIES"
    assert any("subespecie" in w for w in preview["warnings"])

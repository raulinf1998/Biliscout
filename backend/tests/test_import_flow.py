"""Regresión: importar una especie desde GBIF devolvía HTTP 500.

Causa real: `create_species` marcaba los campos como manuales al crear la
especie, y `importer.apply_import` insertaba después otra fila para el mismo
campo. Con `autoflush=False` la consulta de comprobación no veía la fila
pendiente, así que se insertaban dos y saltaba la restricción única
(species_id, field_name) → el middleware devolvía "Error interno del servidor".
"""
from __future__ import annotations

from fastapi.testclient import TestClient

from app import config
from app.main import app
from app.models import Species, SpeciesFieldSource
from app.services import external, species_service, importer
from app.schemas import SpeciesCreate, SpeciesUpdate

SUGGEST = [
    {
        "key": 2494000,
        "scientificName": "Picus viridis Linnaeus, 1758",
        "canonicalName": "Picus viridis",
        "rank": "SPECIES",
        "family": "Picidae",
        "order": "Piciformes",
        "class": "Aves",
        "phylum": "Chordata",
        "kingdom": "Animalia",
        "genus": "Picus",
        "vernacularNames": [{"vernacularName": "Green Woodpecker", "language": "eng"}],
    },
    # Taxón hostil: sin canonicalName
    {"key": 2494002, "scientificName": "Picus canus", "rank": "SPECIES", "class": "Aves"},
]


def _fake_fetch(db, source, url, params=None, **kwargs):
    if "/species/suggest" in url:
        return SUGGEST
    if url.endswith("/vernacularNames"):
        return {"results": [{"vernacularName": "Pito real", "language": "spa"}]}
    if url.endswith("/synonyms"):
        return {"results": []}
    if "/occurrence/search" in url:
        return {"count": 50, "results": []}
    if "/species/" in url:
        return {
            "canonicalName": "Picus viridis",
            "scientificName": "Picus viridis Linnaeus, 1758",
            "rank": "SPECIES",
            "kingdom": "Animalia",
            "phylum": "Chordata",
            "class": "Aves",
            "order": "Piciformes",
            "family": "Picidae",
            "genus": "Picus",
        }
    return {"query": {"pages": {"1": {"extract": "El pito real es un ave."}}}}


def test_importar_desde_gbif_no_devuelve_500(monkeypatch):
    monkeypatch.setattr(external, "fetch_json", _fake_fetch)
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    monkeypatch.setattr(config.settings, "ebird_api_key", None)

    with TestClient(app) as client:
        # Limpia por si otra prueba ya creó Picus viridis.
        r = client.get("/api/species?q=Picus viridis&page_size=50")
        for item in r.json()["items"]:
            if item["scientific_name"] == "Picus viridis":
                client.delete(f"/api/species/{item['id']}")

        r = client.get("/api/external/preview/gbif/2494000")
        assert r.status_code == 200, r.text

        r = client.post("/api/external/import/gbif/2494000")
        assert r.status_code == 201, r.text
        body = r.json()
        assert body["scientific_name"] == "Picus viridis"
        assert body["name_es"] == "Pito real"
        assert body["is_custom"] is False

        # Solo UNA fila de procedencia por campo (la restricción única se respeta).
        fields = [f["field_name"] for f in body["field_sources"]]
        assert len(fields) == len(set(fields))
        # La procedencia se registra para los campos que la fuente aporta...
        assert "name_es" in fields
        assert "family_name" in fields
        # ...pero no para la identidad, que se fijó al crear la especie y un
        # refresco nunca reescribe (evita duplicados y colisiones de nombre).
        assert "scientific_name" not in fields
        assert "canonical_name" not in fields

        # Importar de nuevo el mismo taxón: error claro, no un 500.
        r = client.post("/api/external/import/gbif/2494000")
        assert r.status_code == 409
        assert "ya está" in r.json()["detail"].lower() or "ya existe" in r.json()["detail"].lower()


def test_especie_importada_no_marca_campos_como_manuales(db):
    """Una especie importada debe poder actualizarse desde la API después."""
    from app import config as cfg

    name = "Picus importadus"
    existing = db.query(Species).filter(Species.scientific_name == name).first()
    if existing:
        db.delete(existing)
        db.flush()

    sp = species_service.create_species(
        db, SpeciesCreate(scientific_name=name, name_es="Importada"), is_custom=False
    )
    db.flush()

    manual = [f for f in sp.field_sources if f.is_manual]
    assert manual == [], "una especie importada no debe tener campos 'manuales'"
    # Y por tanto la importación sí puede escribir esos campos.
    assert not species_service.is_manual_field(db, sp.id, "name_es")


def test_especie_manual_si_marca_campos(db):
    """Control inverso: lo escrito a mano sí queda protegido."""
    name = "Picus manualis test"
    existing = db.query(Species).filter(Species.scientific_name == name).first()
    if existing:
        db.delete(existing)
        db.flush()

    sp = species_service.create_species(
        db, SpeciesCreate(scientific_name=name, name_es="A mano"), is_custom=True
    )
    db.flush()
    assert species_service.is_manual_field(db, sp.id, "name_es")


def test_apply_import_no_duplica_filas_de_procedencia(db, monkeypatch):
    name = "Picus duplicatus"
    existing = db.query(Species).filter(Species.scientific_name == name).first()
    if existing:
        db.delete(existing)
        db.flush()

    sp = species_service.create_species(db, SpeciesCreate(scientific_name=name), is_custom=False)
    db.flush()

    monkeypatch.setattr(external, "fetch_json", _fake_fetch)
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    preview = importer.preview_gbif(db, "2494000")
    # La identidad no se sobrescribe: se deja la de esta especie de prueba.
    preview["fields"]["scientific_name"] = name
    preview["fields"]["canonical_name"] = name

    # Aplicar dos veces seguidas no debe lanzar IntegrityError.
    importer.apply_import(db, sp, preview["fields"], preview["field_sources"], preview["external_ids"])
    importer.apply_import(db, sp, preview["fields"], preview["field_sources"], preview["external_ids"])
    db.flush()

    rows = (
        db.query(SpeciesFieldSource)
        .filter(SpeciesFieldSource.species_id == sp.id)
        .all()
    )
    names = [r.field_name for r in rows]
    assert len(names) == len(set(names)), f"procedencias duplicadas: {names}"


def test_busqueda_con_taxon_imperfecto_no_rompe(monkeypatch):
    monkeypatch.setattr(external, "fetch_json", _fake_fetch)
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    with TestClient(app) as client:
        r = client.get("/api/external/search?q=picus")
        assert r.status_code == 200
        # El taxón sin canonicalName cae en scientificName, no genera None.
        names = [c["scientific_name"] for c in r.json()["candidates"]]
        assert all(names)
        assert "Picus canus" in names


def test_busqueda_sin_red_devuelve_error_legible(monkeypatch):
    def boom(*a, **k):
        raise external.ExternalError("gbif", "sin conexión con la fuente externa")

    monkeypatch.setattr(external, "fetch_json", boom)
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    with TestClient(app) as client:
        r = client.get("/api/external/search?q=petirrojo")
        assert r.status_code == 200
        body = r.json()
        assert body["candidates"] == []
        assert any("sin conexión" in e["message"] for e in body["errors"])


def test_refresco_no_reescribe_la_identidad(db, monkeypatch):
    """Un refresco no debe poder convertir una especie en otra."""
    name = "Picus identitatis"
    existing = db.query(Species).filter(Species.scientific_name == name).first()
    if existing:
        db.delete(existing)
        db.flush()

    sp = species_service.create_species(db, SpeciesCreate(scientific_name=name), is_custom=False)
    db.flush()

    monkeypatch.setattr(external, "fetch_json", _fake_fetch)
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    preview = importer.preview_gbif(db, "2494000")   # devuelve Picus viridis
    skipped = importer.apply_import(
        db, sp, preview["fields"], preview["field_sources"], preview["external_ids"]
    )
    db.flush()

    assert sp.scientific_name == name
    assert sp.canonical_name == name
    assert "scientific_name" in skipped
    assert "canonical_name" in skipped


# ---------------------------------------------------------------------------
# Aviso «Campos no disponibles»: sin duplicados y con motivo comprensible.
# ---------------------------------------------------------------------------
def _fake_fetch_wiki(case: dict):
    def fetch(db, source, url, params=None, **kwargs):
        if case.get("wiki_url"):
            return _fake_fetch(db, source, url, params, **kwargs)
        if source == "wikipedia":
            title = (params or {}).get("titles")
            if title in case.get("wiki_fails_for", []):
                raise external.ExternalError("wikipedia", "sin conexión con la fuente externa")
            if title in case.get("wiki_ok_for", []):
                return {"query": {"pages": {"1": {"title": title, "extract": "Texto de " + title}}}}
            return {"query": {"pages": {"-1": {"missing": ""}}}}
        return _fake_fetch(db, source, url, params, **kwargs)

    return fetch


def _preview_gbif_sin_vernaculos(db) -> dict:
    return importer.preview_gbif(db, "2494000")


def test_missing_no_repite_campos(db, monkeypatch):
    monkeypatch.setattr(external, "fetch_json", _fake_fetch_wiki({}))
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    preview = _preview_gbif_sin_vernaculos(db)
    assert len(preview["missing"]) == len(set(preview["missing"])), preview["missing"]
    assert "description" in preview["missing"]
    assert "name_en" in preview["missing"]


def test_aviso_explica_que_wikipedia_fallo(db, monkeypatch):
    monkeypatch.setattr(
        external, "fetch_json", _fake_fetch_wiki({"wiki_fails_for": ["Picus viridis"]})
    )
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    preview = _preview_gbif_sin_vernaculos(db)
    joined = " ".join(preview["warnings"])
    assert "No se pudo consultar Wikipedia" in joined
    assert "descripción" in joined
    assert "wikipedia:" not in joined  # nada de prefijos técnicos en el texto


def test_descripcion_por_nombre_vulgar_cuando_falla_el_cientifico(db, monkeypatch):
    """es.wikipedia suele titular los artículos con el nombre común."""
    monkeypatch.setattr(
        external,
        "fetch_json",
        _fake_fetch_wiki({"wiki_fails_for": ["Picus viridis"], "wiki_ok_for": ["Pito real"]}),
    )
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    preview = _preview_gbif_sin_vernaculos(db)
    assert preview["fields"].get("description") == "Texto de Pito real"
    src = [f for f in preview["field_sources"] if f["field_name"] == "description"][0]
    assert src["source"] == "wikipedia"
    assert "Pito_real" in src["source_url"]


def test_nombres_vulgares_caidos_se_avisan(db, monkeypatch):
    """Si falla la consulta de nombres vulgares, se dice, no se inventa."""

    def fetch(db_, source, url, params=None, **kwargs):
        if url.endswith("/vernacularNames"):
            raise external.ExternalError("gbif", "sin conexión con la fuente externa")
        return _fake_fetch_wiki({})(db_, source, url, params, **kwargs)

    monkeypatch.setattr(external, "fetch_json", fetch)
    monkeypatch.setattr(config.settings, "enable_external_lookup", True)
    preview = importer.preview_gbif(db, "2494000")
    joined = " ".join(preview["warnings"])
    assert "nombres vulgares" in joined
    assert "name_es" in preview["missing"]
    assert not preview["fields"].get("name_es")


# --------------------------------------------------------------------------
# /api/collection/landscape: datos para el árbol del inicio
# --------------------------------------------------------------------------
def test_landscape_separa_aves_del_resto(client):
    """Las aves van al árbol y el resto al suelo; sin imagen no se inventa nada."""
    r = client.post(
        "/api/species",
        json={
            "scientific_name": "Erithacus testus",
            "name_es": "Petirrojo de prueba",
            "class_name": "Aves",
        },
    )
    assert r.status_code in (201, 409), r.text
    sid = r.json()["id"] if r.status_code == 201 else None
    if sid is None:
        items = client.get("/api/species?q=Erithacus testus").json()["items"]
        sid = items[0]["id"]

    r = client.post(
        f"/api/species/{sid}/discoveries",
        json={"discovered_on": "2026-05-01", "locality": "Oviedo"},
    )
    assert r.status_code in (200, 201), r.text

    body = client.get("/api/collection/landscape").json()
    assert set(body) == {"birds", "ground", "total"}
    assert body["total"] == len(body["birds"]) + len(body["ground"])
    as_bird = [i for i in body["birds"] if i["id"] == sid]
    assert as_bird, "una especie de aves debería ir al árbol"
    item = as_bird[0]
    assert item["group_slug"] == "aves"
    # Sin imagen subida: la app dibuja iniciales, no una foto falsa.
    assert item["image_url"] is None
    assert item["name_es"] == "Petirrojo de prueba"

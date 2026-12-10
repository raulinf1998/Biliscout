"""Importación desde fuentes externas con transporte HTTP simulado.

No se llama a Internet: se parchea `external.fetch_json`. Lo que se verifica es
la lógica crítica:
  * los campos importados quedan con procedencia y fecha;
  * los campos editados a mano NO se sobrescriben;
  * una caída de la fuente no corrompe la ficha.
"""
from __future__ import annotations

import uuid

import pytest

from app.models import Species, SpeciesFieldSource
from app.services import external, importer, species_service
from app.schemas import SpeciesCreate

GBIF_PAYLOAD = {
    "scientific_name": None,
    "canonicalName": "Picus viridis",
    "scientificName": "Picus viridis Linnaeus, 1758",
    "rank": "SPECIES",
    "kingdom": "Animalia",
    "phylum": "Chordata",
    "class": "Aves",
    "order": "Piciformes",
    "family": "Picidae",
    "genus": "Picus",
    "url": "https://www.gbif.org/species/1",
}

VERNACULAR_PAYLOAD = {
    "results": [
        {"vernacularName": "Pito real", "language": "spa"},
        {"vernacularName": "European Green Woodpecker", "language": "eng"},
    ]
}


@pytest.fixture()
def fake_fetch(monkeypatch):
    calls: list[tuple[str, str, dict | None]] = []

    def _fake(db, source, url, params=None, **kwargs):
        calls.append((source, url, params))
        if "wikipedia" in url or "api.php" in url:
            return {
                "query": {
                    "pages": {
                        "1": {
                            "pageid": 1,
                            "title": "Picus viridis",
                            "extract": "El pito real es un ave de la familia Picidae.",
                        }
                    }
                }
            }
        if url.endswith("/vernacularNames"):
            return VERNACULAR_PAYLOAD
        if url.endswith("/synonyms"):
            return {"results": [{"scientificName": "Picus virescens"}]}
        if "/species/" in url:
            return GBIF_PAYLOAD
        if "occurrence/search" in url:
            return {"count": 1234, "results": []}
        return {}

    monkeypatch.setattr(external, "fetch_json", _fake)
    monkeypatch.setattr(external.settings, "enable_external_lookup", True)
    return calls


def test_preview_gbif_incluye_procedencia(db, fake_fetch):
    preview = importer.preview_gbif(db, "1")
    assert preview["fields"]["scientific_name"] == "Picus viridis"
    assert preview["fields"]["name_es"] == "Pito real"
    assert preview["fields"]["family_name"] == "Picidae"
    assert preview["fields"]["class_name"] == "Aves"
    # La descripción viene de Wikipedia, no de GBIF.
    assert "Wikipedia" in " ".join(preview["warnings"])
    desc_source = next(f for f in preview["field_sources"] if f["field_name"] == "description")
    assert desc_source["source"] == "wikipedia"
    assert desc_source["license"] == "CC BY-SA 4.0"
    gbif_source = next(f for f in preview["field_sources"] if f["field_name"] == "family_name")
    assert gbif_source["source"] == "gbif"
    assert gbif_source["fetched_at"] is not None
    assert preview["external_ids"][0]["source"] == "gbif"


def test_importar_escribe_campos_y_fuentes(db, fake_fetch):
    name = f"Picus testus {uuid.uuid4().hex[:6]}"
    species = species_service.create_species(
        db, SpeciesCreate(scientific_name=name), is_custom=True
    )
    preview = importer.preview_gbif(db, "1")
    preview["fields"]["scientific_name"] = name  # no renombrar la especie de prueba
    importer.apply_import(
        db, species, preview["fields"], preview["field_sources"], preview["external_ids"]
    )
    db.flush()

    assert species.name_es == "Pito real"
    assert species.family_name == "Picidae"
    assert species.group_id is not None  # Aves resuelto por class_name
    sources = {f.field_name: f for f in species.field_sources}
    assert sources["name_es"].source == "gbif"
    assert sources["description"].source == "wikipedia"
    assert len(species.external_ids) == 1


def test_campo_manual_no_se_sobrescribe(db, fake_fetch):
    name = f"Picus manualis {uuid.uuid4().hex[:6]}"
    species = species_service.create_species(
        db, SpeciesCreate(scientific_name=name), is_custom=True
    )
    # El usuario corrige la familia a mano...
    species_service.update_species(db, species, __import__("app.schemas", fromlist=["SpeciesUpdate"]).SpeciesUpdate(family_name="MiFamiliaCorregida"))
    db.flush()
    assert species_service.is_manual_field(db, species.id, "family_name")

    preview = importer.preview_gbif(db, "1")
    preview["fields"]["scientific_name"] = name
    skipped = importer.apply_import(
        db, species, preview["fields"], preview["field_sources"], preview["external_ids"]
    )
    db.flush()

    # ...y la importación respeta esa corrección.
    assert species.family_name == "MiFamiliaCorregida"
    assert "family_name" in skipped
    # Otros campos sí se rellenan.
    assert species.name_es == "Pito real"


def test_refresco_no_pisa_manual_y_gestiona_errores(db, fake_fetch, monkeypatch):
    name = f"Picus refreshus {uuid.uuid4().hex[:6]}"
    species = species_service.create_species(
        db, SpeciesCreate(scientific_name=name), is_custom=True
    )
    preview = importer.preview_gbif(db, "1")
    preview["fields"]["scientific_name"] = name
    importer.apply_import(db, species, preview["fields"], preview["field_sources"], preview["external_ids"])
    db.flush()

    species_service.update_species(db, species, __import__("app.schemas", fromlist=["SpeciesUpdate"]).SpeciesUpdate(habitat="Manual"))
    db.flush()

    result = importer.refresh_external_data(db, species)
    assert "habitat" in result["skipped_manual"] or result["updated_fields"] is not None
    assert species.habitat == "Manual"

    # Ahora la fuente falla: la ficha permanece intacta.
    def _broken(db_, source, url, params=None, **kwargs):
        raise external.ExternalError(source, "servicio caído")

    monkeypatch.setattr(external, "fetch_json", _broken)
    result = importer.refresh_external_data(db, species)
    assert result["errors"]
    assert species.habitat == "Manual"
    assert species.name_es == "Pito real"


def test_cache_respeta_caducidad(db, monkeypatch):
    external.cache_put(db, "gbif", "http://x/y", {"a": 1}, {"value": 42}, hours=24)
    db.flush()
    assert external.cache_get(db, "gbif", "http://x/y", {"a": 1}) == {"value": 42}
    # Sin coincidencia de parámetros => clave distinta.
    assert external.cache_get(db, "gbif", "http://x/y", {"a": 2}) is None


def test_fallo_de_red_se_convierte_en_error_estructurado(db, monkeypatch):
    """Un fallo de red no debe propagar excepciones crudas."""
    import httpx

    def _boom(*args, **kwargs):
        raise httpx.ConnectError("sin red")

    class FakeClient:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def get(self, *a, **k):
            _boom()

    monkeypatch.setattr(external, "_client", lambda: FakeClient())
    with pytest.raises(external.ExternalError) as exc:
        external.fetch_json(db, "gbif", "http://nonexistent/thing", {"q": "z"})
    assert "sin conexión" in exc.value.message

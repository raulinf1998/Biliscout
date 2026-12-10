"""Cuando la fuente no responde, el aviso debe explicarlo sin duplicar campos.

Escenario real: la red del usuario bloquea GBIF/Wikipedia, así que el alta
automática trae solo taxonomía parcial. El aviso anterior decía
"Campos no disponibles en la fuente: description, name_es, name_en, description"
(duplicado y en claves técnicas).
"""
from __future__ import annotations

from app.services import importer, external


def test_missing_sin_duplicados_y_ordenado(db, monkeypatch):
    seen: list[str] = []

    def fetch(db_, source, url, params=None, **kwargs):
        if url.endswith("/vernacularNames"):
            raise external.ExternalError("gbif", "sin conexión con la fuente externa")
        if source == "wikipedia":
            raise external.ExternalError("wikipedia", "sin conexión con la fuente externa")
        if url.endswith("/synonyms"):
            return {"results": []}
        return {
            "canonicalName": "Picus viridis",
            "scientificName": "Picus viridis Linnaeus, 1758",
            "rank": "SPECIES",
            "class": "Aves",
            "family": "Picidae",
        }

    monkeypatch.setattr(external, "fetch_json", fetch)
    from app import config

    monkeypatch.setattr(config.settings, "enable_external_lookup", True)

    preview = importer.preview_gbif(db, "2494000")
    seen = preview["missing"]
    assert seen == sorted(set(seen), key=seen.index), seen
    assert len(seen) == len(set(seen))
    assert "description" in seen
    joined = " ".join(preview["warnings"])
    assert "No se pudo consultar Wikipedia" in joined
    assert "nombres vulgares" in joined

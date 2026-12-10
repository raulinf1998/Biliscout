"""Pruebas de extremo a extremo de la API (sin red externa)."""
from __future__ import annotations

import io
import uuid

from PIL import Image


def _name(prefix="Testus"):
    return f"{prefix} {uuid.uuid4().hex[:8]}"


def _create(client, **overrides):
    payload = {
        "scientific_name": _name(),
        "name_es": "Especie de prueba",
        "name_en": "Test species",
        "family_name": "Testidae",
        "order_name": "Testiformes",
        "class_name": "Aves",
        "description": "Descripción de prueba.",
    }
    payload.update(overrides)
    r = client.post("/api/species", json=payload)
    assert r.status_code == 201, r.text
    return r.json()


# ------------------------------------------------------------------ salud
def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert r.json()["database"] == "ok"


def test_integraciones_reflejan_configuracion(client):
    r = client.get("/api/health/integrations")
    body = r.json()
    assert body["gbif"]["enabled"] is False  # desactivado en tests
    assert body["ebird"]["requires_key"] is True
    assert body["iucn"]["enabled"] is False


# ------------------------------------------------------------------ grupos
def test_grupos_sembrados(client):
    r = client.get("/api/groups")
    assert r.status_code == 200
    slugs = [g["slug"] for g in r.json()]
    for expected in ("aves", "mamiferos", "reptiles", "anfibios", "peces", "insectos"):
        assert expected in slugs


# ------------------------------------------------------------------ especies
def test_crear_especie_asigna_grupo_por_clase(client):
    sp = _create(client, class_name="Aves")
    assert sp["group_slug"] == "aves"
    assert sp["discovered"] is False
    assert sp["completeness"] > 0


def test_crear_especie_duplicada_devuelve_409(client):
    name = _name()
    _create(client, scientific_name=name)
    r = client.post("/api/species", json={"scientific_name": name})
    assert r.status_code == 409
    assert "ya existe" in r.json()["detail"].lower()


def test_crear_especie_con_descubrimiento(client):
    payload = {
        "scientific_name": _name(),
        "name_es": "Pito de prueba",
        "class_name": "Aves",
        "discovery": {
            "discovered_on": "2026-05-14",
            "discovered_time": "09:30:00",
            "count_observed": 2,
            "notes": "En un prado",
            "location": {
                "name": "Monte Naranco",
                "latitude": 43.375,
                "longitude": -5.87,
                "country": "España",
                "region": "Asturias",
                "locality": "Oviedo",
            },
        },
    }
    r = client.post("/api/species", json=payload)
    assert r.status_code == 201, r.text
    sp = r.json()
    assert sp["discovered"] is True
    assert sp["first_discovery_date"] == "2026-05-14"
    assert len(sp["discoveries"]) == 1
    assert sp["discoveries"][0]["location"]["latitude"] == 43.375


def test_primera_fecha_se_conserva_al_editar(client):
    sp = _create(
        client,
        discovery={
            "discovered_on": "2024-03-01",
            "location": {"region": "Asturias", "country": "España"},
        },
    )
    r = client.patch(f"/api/species/{sp['id']}", json={"name_es": "Nombre cambiado"})
    assert r.status_code == 200
    body = r.json()
    assert body["name_es"] == "Nombre cambiado"
    assert body["first_discovery_date"] == "2024-03-01"


def test_edicion_marca_campos_como_manuales(client):
    sp = _create(client)
    client.patch(f"/api/species/{sp['id']}", json={"habitat": "Bosques húmedos"})
    detail = client.get(f"/api/species/{sp['id']}").json()
    manual = {f["field_name"] for f in detail["field_sources"] if f["is_manual"]}
    assert "habitat" in manual
    assert detail["habitat"] == "Bosques húmedos"


def test_listado_filtra_por_estado(client):
    _create(client, discovery={"discovered_on": "2026-01-01"})
    r = client.get("/api/species?status=discovered&page_size=100")
    assert r.status_code == 200
    assert all(i["discovered"] for i in r.json()["items"])


def test_busqueda_por_nombre(client):
    name = _name("Buscatestus")
    _create(client, scientific_name=name)
    r = client.get(f"/api/species?q={name.split()[1]}")
    assert r.status_code == 200
    assert r.json()["total"] >= 1


def test_especie_inexistente_404(client):
    assert client.get("/api/species/9999999").status_code == 404


# ------------------------------------------------------------------ descubrimientos
def test_add_discovery_y_conservar_primera_fecha(client):
    sp = _create(client)
    r = client.post(
        f"/api/species/{sp['id']}/discoveries",
        json={"discovered_on": "2025-06-01", "count_observed": 1},
    )
    assert r.status_code == 201
    # Un descubrimiento POSTERIOR no debe cambiar la primera fecha.
    client.post(
        f"/api/species/{sp['id']}/discoveries",
        json={"discovered_on": "2026-08-01"},
    )
    detail = client.get(f"/api/species/{sp['id']}").json()
    assert detail["first_discovery_date"] == "2025-06-01"

    # Un descubrimiento ANTERIOR sí la actualiza (es la primera observación real).
    client.post(
        f"/api/species/{sp['id']}/discoveries",
        json={"discovered_on": "2020-01-05"},
    )
    detail = client.get(f"/api/species/{sp['id']}").json()
    assert detail["first_discovery_date"] == "2020-01-05"


def test_borrar_unico_descubrimiento_revierte_estado(client):
    sp = _create(client)
    r = client.post(f"/api/species/{sp['id']}/discoveries", json={"discovered_on": "2026-02-02"})
    did = r.json()["id"]
    assert client.delete(f"/api/discoveries/{did}").status_code == 204
    detail = client.get(f"/api/species/{sp['id']}").json()
    assert detail["discovered"] is False
    assert detail["first_discovery_date"] is None


def test_mapa_solo_incluye_puntos_con_coordenadas(client):
    sp = _create(client)
    client.post(
        f"/api/species/{sp['id']}/discoveries",
        json={
            "discovered_on": "2026-04-04",
            "location": {"latitude": 43.36, "longitude": -5.84, "region": "Asturias", "country": "España"},
        },
    )
    client.post(
        f"/api/species/{sp['id']}/discoveries",
        json={"discovered_on": "2026-04-05", "location": {"region": "Asturias"}},
    )
    points = client.get("/api/maps/discoveries").json()
    assert all(p["latitude"] is not None and p["longitude"] is not None for p in points)
    assert any(p["species_id"] == sp["id"] for p in points)


# ------------------------------------------------------------------ imágenes
def _png_bytes(w=60, h=40, color=(90, 120, 70)):
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color).save(buf, format="PNG")
    return buf.getvalue()


def test_subir_imagen_genera_miniatura(client):
    sp = _create(client)
    r = client.post(
        f"/api/species/{sp['id']}/images",
        files={"file": ("test.png", _png_bytes(), "image/png")},
        data={"kind": "illustration", "caption": "Ilustración", "author": "Yo"},
    )
    assert r.status_code == 201, r.text
    img = r.json()
    assert img["kind"] == "illustration"
    assert img["is_primary"] is True
    assert img["thumb_url"] and img["thumb_url"].endswith(".webp")

    # El fichero existe de verdad en el volumen de medios.
    from app.config import settings

    assert (settings.media_dir / img["filename"]).exists()
    assert (settings.media_dir / img["thumb_filename"]).exists()

    # Se sirve por HTTP.
    assert client.get(img["url"]).status_code == 200
    assert client.get(img["thumb_url"]).status_code == 200


def test_solo_una_ilustracion_principal(client):
    sp = _create(client)
    for i in range(2):
        client.post(
            f"/api/species/{sp['id']}/images",
            files={"file": (f"x{i}.png", _png_bytes(), "image/png")},
            data={"kind": "illustration"},
        )
    images = client.get(f"/api/species/{sp['id']}/images").json()
    primaries = [i for i in images if i["is_primary"]]
    assert len(primaries) == 1


def test_rechaza_archivo_que_no_es_imagen(client):
    sp = _create(client)
    r = client.post(
        f"/api/species/{sp['id']}/images",
        files={"file": ("falsa.png", b"no soy una imagen", "image/png")},
        data={"kind": "personal"},
    )
    assert r.status_code == 422
    assert "imagen válida" in r.json()["detail"]


def test_borrar_imagen_elimina_ficheros(client):
    sp = _create(client)
    r = client.post(
        f"/api/species/{sp['id']}/images",
        files={"file": ("del.png", _png_bytes(), "image/png")},
        data={"kind": "personal"},
    )
    img = r.json()
    from app.config import settings

    path = settings.media_dir / img["filename"]
    assert path.exists()
    assert client.delete(f"/api/images/{img['id']}").status_code == 204
    assert not path.exists()


# ------------------------------------------------------------------ rareza vía API
def test_rareza_manual_via_api(client):
    sp = _create(client)
    r = client.put(
        f"/api/species/{sp['id']}/rarity/manual",
        json={"category": "raro", "note": "Escasa en la zona"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["effective_category"] == "raro"
    assert body["is_manual"] is True


def test_rareza_categoria_invalida_rechazada(client):
    sp = _create(client)
    r = client.put(f"/api/species/{sp['id']}/rarity/manual", json={"category": "mitiquísimo"})
    assert r.status_code == 422


def test_calcular_rareza_sin_datos_no_inventa(client):
    sp = _create(client)
    r = client.post(f"/api/species/{sp['id']}/rarity/compute")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "not_calculable"
    assert body["effective_category"] is None


# ------------------------------------------------------------------ objetivos
def test_lista_objetivos_y_autocompletado(client):
    r = client.post("/api/target-lists", json={"name": "Aves de Asturias"})
    assert r.status_code == 201
    tl = r.json()

    sp = _create(client, name_es="Pito real de prueba")
    r = client.post(f"/api/target-lists/{tl['id']}/items", json={"species_id": sp["id"]})
    assert r.status_code == 201
    body = r.json()
    assert body["total"] == 1
    assert body["completed"] == 0

    # Al descubrir la especie, el objetivo se completa solo.
    client.post(f"/api/species/{sp['id']}/discoveries", json={"discovered_on": "2026-03-03"})
    lists = client.get("/api/target-lists").json()
    target = next(l for l in lists if l["id"] == tl["id"])
    assert target["completed"] == 1
    assert target["progress"] == 100.0


def test_objetivo_por_nombre_cientifico_crea_especie_pendiente(client):
    tl = client.post("/api/target-lists", json={"name": "Pendientes"}).json()
    name = _name("Pendientus")
    r = client.post(f"/api/target-lists/{tl['id']}/items", json={"scientific_name": name})
    assert r.status_code == 201
    items = r.json()["items"]
    assert items[0]["species"]["discovered"] is False


# ------------------------------------------------------------------ logros y dashboard
def test_logros_se_desbloquean_automaticamente(client):
    client.get("/api/achievements")  # fuerza recálculo
    sp = _create(client, discovery={"discovered_on": "2026-01-01"})
    rows = client.get("/api/achievements").json()
    slugs = {a["slug"]: a for a in rows}
    assert slugs["first-discovery"]["unlocked"] is True
    assert slugs["first-bird"]["unlocked"] is True
    assert slugs["hundred-species"]["unlocked"] is False


def test_dashboard_estructura(client):
    r = client.get("/api/dashboard")
    assert r.status_code == 200
    body = r.json()
    for key in ("totals", "by_group", "rarity_breakdown", "collection_progress",
                "recent_discoveries", "achievements_recent", "upcoming_targets"):
        assert key in body
    assert body["totals"]["discovered"] >= 1


def test_stats_estructura(client):
    r = client.get("/api/stats")
    assert r.status_code == 200
    body = r.json()
    for key in ("totals", "by_year", "by_month", "rarity_breakdown", "top_countries"):
        assert key in body


# ------------------------------------------------------------------ sync offline
def test_sync_es_idempotente(client):
    sp = _create(client)
    op_id = uuid.uuid4().hex
    payload = {
        "operations": [
            {
                "operation_id": op_id,
                "entity": "discovery",
                "action": "create",
                "payload": {
                    "species_id": sp["id"],
                    "discovered_on": "2026-07-07",
                    "client_uuid": f"c-{uuid.uuid4().hex}",
                    "location": {"region": "Asturias", "country": "España", "latitude": 43.3, "longitude": -5.8},
                },
            }
        ]
    }
    r1 = client.post("/api/sync", json=payload)
    assert r1.status_code == 200
    assert r1.json()["results"][0]["status"] == "applied"

    # Reenviar la MISMA operación no duplica el descubrimiento.
    r2 = client.post("/api/sync", json=payload)
    assert r2.json()["results"][0]["status"] == "duplicate"

    detail = client.get(f"/api/species/{sp['id']}").json()
    assert len(detail["discoveries"]) == 1


def test_sync_operacion_invalida_falla_sin_romper(client):
    r = client.post(
        "/api/sync",
        json={
            "operations": [
                {
                    "operation_id": uuid.uuid4().hex,
                    "entity": "discovery",
                    "action": "create",
                    "payload": {"species_id": 99999999, "discovered_on": "2026-01-01"},
                }
            ]
        },
    )
    assert r.status_code == 200
    assert r.json()["results"][0]["status"] == "failed"


# ------------------------------------------------------------------ ajustes / export
def test_ajustes_y_fuentes(client):
    r = client.get("/api/settings")
    assert r.status_code == 200
    body = r.json()
    assert body["region"]["region"] == "Asturias"
    slugs = [s["slug"] for s in body["sources"]]
    assert "gbif" in slugs and "ebird" in slugs


def test_exportacion_json(client):
    r = client.get("/api/export")
    assert r.status_code == 200
    assert "attachment" in r.headers.get("content-disposition", "")
    body = r.json()
    for key in ("exported_at", "species", "discoveries", "target_lists", "images"):
        assert key in body


def test_busqueda_externa_desactivada_no_rompe(client):
    r = client.get("/api/external/search?q=petirrojo")
    assert r.status_code == 200
    body = r.json()
    assert body["candidates"] == []
    assert any(e["source"] == "config" for e in body["errors"])


def test_preview_ebird_sin_clave_devuelve_503(client):
    r = client.get("/api/external/preview/ebird/eurrob1")
    assert r.status_code == 503


# ------------------------------------------------------------------ token
def test_token_protege_la_api(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config.settings, "api_token", "secreto123")
    try:
        assert client.get("/api/species").status_code == 401
        ok = client.get("/api/species", headers={"Authorization": "Bearer secreto123"})
        assert ok.status_code == 200
    finally:
        monkeypatch.setattr(config.settings, "api_token", None)

"""Geocodificación inversa: al tocar el mapa se rellenan país, región y localidad.

Lo importante que se comprueba:
  * se traduce la respuesta de Nominatim (OpenStreetMap) a los campos del
    formulario, sin repetir nombres («Asturias, Principado de Asturias»),
  * si el servicio falla se lanza `GeocodeUnavailable` (el formulario avisa y
    deja los campos como estaban: nunca se inventa un lugar),
  * el endpoint responde `ok: false` en vez de romperse.
"""
from __future__ import annotations

from app.services import external, geocoding


SAMPLE = {
    "address": {
        "country": "España",
        "country_code": "es",
        "state": "Principado de Asturias",
        "county": "Asturias",
        "city": "Oviedo",
        "postcode": "33003",
        "road": "Calle Uría",
    },
    "display_name": "Calle Uría, Oviedo, Asturias, España",
    "lat": "43.362",
    "lon": "-5.845",
}


def test_traduce_la_respuesta_a_los_campos_del_formulario(monkeypatch):
    monkeypatch.setattr(external, "fetch_json", lambda *a, **k: SAMPLE)
    out = geocoding.reverse(None, 43.36, -5.84)

    assert out["ok"] is True
    assert out["country"] == "España"
    assert out["country_code"] == "ES"
    assert out["region"] == "Principado de Asturias"
    assert out["locality"] == "Oviedo"
    assert out["province"] == "Asturias"
    assert out["postcode"] == "33003"
    # Nombre corto, sin repetir el mismo lugar dos veces.
    assert out["name"] == "Oviedo, Principado de Asturias, España"


def test_coordenadas_invalidas_no_consultan_nada(monkeypatch):
    llamado = {"n": 0}

    def espia(*a, **k):
        llamado["n"] += 1
        return SAMPLE

    monkeypatch.setattr(external, "fetch_json", espia)
    out = geocoding.reverse(None, 999, -5.84)
    assert out["ok"] is False
    assert llamado["n"] == 0


def test_si_la_fuente_falla_lo_dice_y_no_inventa(monkeypatch):
    def boom(*a, **k):
        raise external.ExternalError("nominatim", "sin conexión con la fuente externa")

    monkeypatch.setattr(external, "fetch_json", boom)
    try:
        geocoding.reverse(None, 43.36, -5.84)
    except geocoding.GeocodeUnavailable as exc:
        assert "sin conexión" in str(exc)
    else:  # pragma: no cover
        raise AssertionError("debería haber avisado de que no hay fuente")


def test_endpoint_devuelve_ok_false_si_falla(client, monkeypatch):
    def boom(*a, **k):
        raise external.ExternalError("nominatim", "sin conexión")

    monkeypatch.setattr(external, "fetch_json", boom)
    r = client.get("/api/maps/geocode/reverse", params={"lat": 43.36, "lon": -5.84})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is False
    assert "a mano" in body["error"]


def test_endpoint_rellena_los_datos(client, monkeypatch):
    monkeypatch.setattr(external, "fetch_json", lambda *a, **k: SAMPLE)
    r = client.get("/api/maps/geocode/reverse", params={"lat": 43.36, "lon": -5.84})
    body = r.json()
    assert body["ok"] is True
    assert body["locality"] == "Oviedo"

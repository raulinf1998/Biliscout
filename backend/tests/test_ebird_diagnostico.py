"""Diagnóstico de eBird: qué forma tiene la respuesta y por qué no hay resultados.

Casos reales: clave caducada (401), proxy que devuelve HTML, y respuesta válida
que no coincide con la búsqueda.
"""
from __future__ import annotations

import httpx

from app import config
from app.services import external

TAXO = [
    {"speciesCode": "gnwwoo1", "sciName": "Picus viridis", "comName": "Pito real"},
]


class _Resp:
    def __init__(self, status_code=200, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload
        self.text = text

    def json(self):
        if self._payload is None:
            raise ValueError("no json")
        return self._payload


class _Client:
    def __init__(self, resp):
        self._resp = resp
        self.calls = []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def get(self, url, params=None, headers=None):
        self.calls.append((url, params, headers))
        return self._resp


def test_diagnostico_ok_describe_la_respuesta(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave12345678")
    monkeypatch.setattr(external, "_client", lambda: _Client(_Resp(payload=TAXO)))
    info = external.ebird_diagnose()
    assert info["http_status"] == 200
    assert info["kind"] == "list"
    assert info["items"] == 1
    assert info["sample"]["sciName"] == "Picus viridis"
    assert info["key_hint"] == "…5678"
    # La clave completa NUNCA sale en el diagnóstico.
    assert "clave12345678" not in str(info)


def test_diagnostico_clave_rechazada(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "mala")
    monkeypatch.setattr(
        external, "_client", lambda: _Client(_Resp(status_code=401, text="unauthorized"))
    )
    info = external.ebird_diagnose()
    assert info["http_status"] == 401
    assert "401" in info["error"]


def test_diagnostico_respuesta_html(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave12345678")
    monkeypatch.setattr(
        external, "_client", lambda: _Client(_Resp(text="<html>portal cautivo</html>"))
    )
    info = external.ebird_diagnose()
    assert "no JSON" in info["error"]


def test_diagnostico_sin_red(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave12345678")

    def boom():
        raise httpx.ConnectError("sin red")

    monkeypatch.setattr(external, "_client", boom)
    info = external.ebird_diagnose()
    assert "conexión" in info["error"]


def test_taxonomia_no_lista_da_error_legible(monkeypatch):
    monkeypatch.setattr(config.settings, "ebird_api_key", "clave12345678")

    def fake_fetch(db, source, url, params=None, **kw):
        return {"error": "algo"}

    monkeypatch.setattr(external, "fetch_json", fake_fetch)
    try:
        external.ebird_taxonomy_cached(None, "es")
    except external.ExternalError as exc:
        assert exc.source == "ebird"
        assert "lista" in exc.message
    else:  # pragma: no cover
        raise AssertionError("debería fallar")

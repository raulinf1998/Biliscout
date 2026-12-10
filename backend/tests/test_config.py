"""Configuración de la conexión a base de datos.

Regresión importante: la contraseña de PostgreSQL NUNCA debe concatenarse en
una URI. `openssl rand -base64` produce '/' y '+', que en una URL rompen el
parseo y hacen fallar el arranque con un error críptico de psycopg.
"""
from __future__ import annotations

import pytest
from sqlalchemy.engine import make_url

from app.config import Settings


def _settings(**env) -> Settings:
    # _env_file=None evita leer el .env real; el entorno se limpia con clean_env.
    return Settings(_env_file=None, **env)


def test_sin_password_usa_sqlite(clean_env):
    s = _settings()
    assert s.sqlalchemy_url.startswith("sqlite:///")


@pytest.mark.parametrize(
    "password",
    [
        "p/a+s@s:w0rd",      # el caso que genera openssl rand -base64
        "contraseña con espacios",
        "abc/def+ghi=",
        "simple123",
    ],
)
def test_password_con_caracteres_especiales_no_rompe_la_url(clean_env, password):
    s = _settings(
        postgres_host="db",
        postgres_port=5432,
        postgres_db="biliscout",
        postgres_user="biliscout",
        postgres_password=password,
    )
    url = s.sqlalchemy_url
    assert url.startswith("postgresql+psycopg://")
    parsed = make_url(url)
    # La contraseña se recupera intacta tras el escapado.
    assert parsed.password == password
    assert parsed.host == "db"
    assert parsed.database == "biliscout"


def test_database_url_explicita_tiene_prioridad(clean_env):
    s = _settings(
        database_url="postgresql+psycopg://u:p@otrohost:5433/otradb",
        postgres_password="ignorada",
    )
    assert s.sqlalchemy_url == "postgresql+psycopg://u:p@otrohost:5433/otradb"


def test_cors_list_parsea_multiples_origenes():
    s = _settings(cors_origins="http://a.local, http://b.local")
    assert s.cors_list == ["http://a.local", "http://b.local"]

"""Las actualizaciones no pueden romper una base de datos con datos.

`create_all` no añade columnas a tablas existentes: si se olvida, el arranque
falla con «no such column: images.sex» y la app deja de abrirse.
"""
from __future__ import annotations

from sqlalchemy import create_engine, inspect, text

from app.db_migrate import apply_light_migrations


def _create_old_images_table(engine):
    # Esquema «antiguo»: sin la columna sex.
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE images (
                    id INTEGER PRIMARY KEY,
                    species_id INTEGER NOT NULL,
                    kind VARCHAR(20),
                    filename VARCHAR(300) NOT NULL
                )
                """
            )
        )
        conn.execute(
            text("INSERT INTO images (id, species_id, kind, filename) VALUES (1, 1, 'personal', 'a.jpg')")
        )


def test_anade_la_columna_que_falta_sin_perder_datos(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path/'old.db'}")
    _create_old_images_table(engine)

    applied = apply_light_migrations(engine)
    assert "images.sex" in applied

    cols = {c["name"] for c in inspect(engine).get_columns("images")}
    assert "sex" in cols
    with engine.connect() as conn:
        row = conn.execute(text("SELECT filename, sex FROM images WHERE id = 1")).one()
    assert row[0] == "a.jpg"  # el dato sigue ahí
    assert row[1] is None


def test_es_idempotente(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path/'old.db'}")
    _create_old_images_table(engine)
    apply_light_migrations(engine)
    assert apply_light_migrations(engine) == []


def test_no_toca_tablas_que_no_existen(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path/'vacia.db'}")
    assert apply_light_migrations(engine) == []


def test_imagen_antigua_sin_mime_no_rompe_la_ficha(tmp_path, monkeypatch):
    """Filas antiguas con nulos no deben devolver 500 al abrir la especie."""
    from fastapi.testclient import TestClient

    from app.main import app
    from app.models import ImageAsset

    with TestClient(app) as client:
        r = client.post("/api/species", json={"scientific_name": "Larus legacy", "class_name": "Aves"})
        assert r.status_code == 201, r.text
        sid = r.json()["id"]

        from app.db import SessionLocal

        db = SessionLocal()
        try:
            db.add(
                ImageAsset(
                    species_id=sid,
                    kind="personal",
                    filename="vieja.jpg",
                    thumb_filename=None,
                    mime=None,  # dato antiguo incompleto
                    sort_order=None,
                )
            )
            db.commit()
        finally:
            db.close()

        r = client.get(f"/api/species/{sid}")
        assert r.status_code == 200, r.text
        assert r.json()["images"][0]["mime"] == "image/jpeg"

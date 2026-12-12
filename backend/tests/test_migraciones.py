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


def test_ensancha_el_texto_de_sexo_sin_perder_filas(tmp_path):
    """`images.sex` pasó de 10 a 60 caracteres para el texto libre.

    Se comprueba la decisión de ensanchar (PostgreSQL sí aplica el límite): si
    la columna ya es ancha, no se toca nada.
    """
    from sqlalchemy import create_engine

    from app import db_migrate

    engine = create_engine(f"sqlite:///{tmp_path / 'ancho.db'}")
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE images (id INTEGER PRIMARY KEY, sex VARCHAR(10))"))
        conn.execute(text("INSERT INTO images (sex) VALUES ('hembra')"))

    # SQLite no impone longitud: la migración no debe fallar ni tocar los datos.
    db_migrate.apply_light_migrations(engine)
    with engine.begin() as conn:
        assert conn.execute(text("SELECT sex FROM images")).scalar() == "hembra"

    # Y la lista de columnas a ensanchar incluye images.sex a 60.
    assert ("sex", 60) in db_migrate.WIDENED_COLUMNS["images"]


def test_ensancha_sexo_en_postgresql():
    """En PostgreSQL sí hay que ampliar `images.sex` a VARCHAR(60).

    Se simula el dialecto para comprobar el ALTER que se lanza (SQLite no
    impone longitud y ahí no se toca nada).
    """
    from unittest.mock import MagicMock, patch

    from app import db_migrate

    engine = MagicMock()
    engine.dialect.name = "postgresql"
    inspector = MagicMock()
    inspector.get_table_names.return_value = ["images"]
    inspector.get_columns.return_value = [{"name": "sex", "type": MagicMock(length=10)}]

    with patch.object(db_migrate, "inspect", return_value=inspector):
        applied = db_migrate.apply_light_migrations(engine)

    assert "images.sex (ampliado a 60)" in applied
    sql = str(engine.begin.return_value.__enter__.return_value.execute.call_args[0][0])
    assert "ALTER COLUMN sex TYPE VARCHAR(60)" in sql


def test_la_zona_del_arbol_se_guarda_y_se_puede_volver_a_automatico(client, db):
    """La zona del árbol (copa, suelo, agua...) la elige el usuario."""
    from app.models import Species

    sp = Species(scientific_name="Zoneus testus", discovered=True)
    db.add(sp)
    db.commit()

    r = client.post(f"/api/species/{sp.id}/tree-zone", json={"tree_zone": "agua"})
    assert r.status_code == 200
    assert r.json()["tree_zone"] == "agua"

    r = client.post(f"/api/species/{sp.id}/tree-zone", json={"tree_zone": "fondo"})
    assert r.json()["tree_zone"] == "fondo"

    # Volver a «automático» (por grupo).
    r = client.post(f"/api/species/{sp.id}/tree-zone", json={"tree_zone": None})
    assert r.json()["tree_zone"] is None

    # Una zona inventada se rechaza.
    r = client.post(f"/api/species/{sp.id}/tree-zone", json={"tree_zone": "nube"})
    assert r.status_code == 422

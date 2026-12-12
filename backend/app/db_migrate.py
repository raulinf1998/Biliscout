"""Migraciones ligeras al arrancar (sin Alembic).

`create_all` crea tablas nuevas, pero **no añade columnas** a las que ya
existen. Sin este paso, actualizar Biliscout con datos dentro rompería el
arranque («column images.sex does not exist») y el usuario perdería la app hasta
restaurar una copia.

Regla: solo se añaden columnas NUEVAS y opcionales (con valor por defecto). Nada
de renombrar ni de borrar: una migración ligera jamás debe poder perder datos.
"""
from __future__ import annotations

import logging

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

log = logging.getLogger("biliscout.migrate")

# tabla → columnas nuevas: (nombre, tipo SQL, por defecto)
ADDED_COLUMNS: dict[str, list[tuple[str, str, str | None]]] = {
    "images": [
        # macho | hembra | ambos | NULL: permite dos ilustraciones por especie.
        ("sex", "VARCHAR(10)", None),
    ],
}


def apply_light_migrations(engine: Engine) -> list[str]:
    """Añade las columnas que falten. Devuelve lo aplicado (para los registros)."""
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    applied: list[str] = []

    for table, columns in ADDED_COLUMNS.items():
        if table not in existing_tables:
            continue  # se creará entera con create_all
        present = {c["name"] for c in inspector.get_columns(table)}
        for name, sql_type, default in columns:
            if name in present:
                continue
            clause = f"{sql_type}"
            if default is not None:
                clause += f" DEFAULT {default}"
            with engine.begin() as conn:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {clause}"))
            applied.append(f"{table}.{name}")
            log.info("columna añadida: %s.%s", table, name)
    return applied

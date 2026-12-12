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
        # macho | hembra | ambos | texto libre | NULL: dos ilustraciones por especie.
        ("sex", "VARCHAR(60)", None),
    ],
    "species": [
        # Zona del árbol elegida por el usuario (copa, suelo, agua...).
        ("tree_zone", "VARCHAR(20)", None),
    ],
}

# tabla → columnas que se ENSANCHAN si se quedaron cortas: (nombre, caracteres)
# `sex` nació con 10 caracteres; ahora admite texto libre («MACHO izq., HEMBRA
# dcha.»). En PostgreSQL, sin ensanchar, guardar ese texto daría error 500.
WIDENED_COLUMNS: dict[str, list[tuple[str, int]]] = {
    "images": [("sex", 60)],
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

    # Ensanchar columnas cortas (solo donde el motor lo permite: PostgreSQL).
    if engine.dialect.name == "postgresql":
        inspector = inspect(engine)
        for table, columns in WIDENED_COLUMNS.items():
            if table not in set(inspector.get_table_names()):
                continue
            present = {c["name"]: c for c in inspector.get_columns(table)}
            for name, length in columns:
                column = present.get(name)
                if column is None:
                    continue
                current = getattr(column["type"], "length", None)
                if current is None or current >= length:
                    continue
                with engine.begin() as conn:
                    conn.execute(
                        text(f"ALTER TABLE {table} ALTER COLUMN {name} TYPE VARCHAR({length})")
                    )
                applied.append(f"{table}.{name} (ampliado a {length})")
                log.info("columna ampliada: %s.%s → %s", table, name, length)
    return applied

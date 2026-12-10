"""Progreso de la colección y logros desbloqueables.

Las métricas se calculan SIEMPRE desde la base de datos, nunca se simulan.
Un logro nunca se "desmarca" una vez conseguido.
"""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    Achievement,
    AnimalGroup,
    Discovery,
    Family,
    Location,
    Species,
    UserProgress,
)

# id slug, título, descripción, icono, regla
SEED_ACHIEVEMENTS = [
    ("first-discovery", "Primer descubrimiento", "Registra tu primera especie.",
     "sparkles", {"metric": "discovered_total", "threshold": 1}),
    ("first-bird", "Primer ave", "Descubre tu primera ave.",
     "bird", {"metric": "discovered_group:aves", "threshold": 1}),
    ("first-mammal", "Primer mamífero", "Descubre tu primer mamífero.",
     "paw", {"metric": "discovered_group:mamiferos", "threshold": 1}),
    ("ten-species", "10 especies", "Alcanza las 10 especies descubiertas.",
     "layers", {"metric": "discovered_total", "threshold": 10}),
    ("fifty-species", "50 especies", "Alcanza las 50 especies descubiertas.",
     "layers", {"metric": "discovered_total", "threshold": 50}),
    ("hundred-species", "100 especies", "Alcanza las 100 especies descubiertas.",
     "layers", {"metric": "discovered_total", "threshold": 100}),
    ("first-rare", "Primera especie rara", "Descubre una especie de rareza «raro» o superior.",
     "gem", {"metric": "rarity_rare_plus", "threshold": 1}),
    ("first-exceptional", "Primera especie excepcional",
     "Descubre una especie de rareza «excepcional».", "crown",
     {"metric": "rarity_exceptional", "threshold": 1}),
    ("five-regions", "Cinco regiones", "Descubre especies en cinco regiones distintas.",
     "map", {"metric": "distinct_regions", "threshold": 5}),
    ("complete-family", "Familia completa", "Completa una familia taxonómica entera.",
     "tree", {"metric": "completed_families", "threshold": 1}),
    ("three-countries", "Tres países", "Descubre especies en tres países distintos.",
     "globe", {"metric": "distinct_countries", "threshold": 3}),
    ("all-groups", "Todos los grupos", "Descubre al menos una especie de cada grupo animal.",
     "compass", {"metric": "groups_covered", "threshold": 7}),
]


def seed_achievements(db: Session) -> None:
    existing = {a.slug for a in db.execute(select(Achievement)).scalars()}
    for idx, (slug, title, desc, icon, rule) in enumerate(SEED_ACHIEVEMENTS):
        if slug in existing:
            continue
        db.add(
            Achievement(
                slug=slug, title=title, description=desc, icon=icon, rule=rule, sort_order=idx
            )
        )
    db.flush()


def _completed_families(db: Session) -> int:
    """Familias donde TODAS las especies del catálogo local están descubiertas
    y tiene al menos 2 especies (evita familias triviales de una sola especie)."""
    rows = db.execute(
        select(
            Species.family_name,
            func.count(Species.id),
            func.sum(func.cast(Species.discovered, __import__("sqlalchemy").Integer)),
        )
        .where(Species.family_name.is_not(None), Species.rank == "SPECIES")
        .group_by(Species.family_name)
    ).all()
    return sum(1 for _fam, total, disc in rows if total >= 2 and (disc or 0) == total)


def compute_metrics(db: Session) -> dict[str, float]:
    discovered = db.execute(
        select(func.count(Species.id)).where(Species.discovered.is_(True))
    ).scalar() or 0
    metrics: dict[str, float] = {"discovered_total": float(discovered)}

    group_rows = db.execute(
        select(AnimalGroup.slug, func.count(Species.id))
        .join(Species, Species.group_id == AnimalGroup.id)
        .where(Species.discovered.is_(True))
        .group_by(AnimalGroup.slug)
    ).all()
    for slug, count in group_rows:
        metrics[f"discovered_group:{slug}"] = float(count)

    rarity_rows = db.execute(
        select(Species.rarity_category, func.count(Species.id))
        .where(Species.discovered.is_(True))
        .group_by(Species.rarity_category)
    ).all()
    rarity_counts = {r: c for r, c in rarity_rows if r}
    metrics["rarity_rare_plus"] = float(
        sum(rarity_counts.get(k, 0) for k in ("raro", "muy raro", "excepcional"))
    )
    metrics["rarity_exceptional"] = float(rarity_counts.get("excepcional", 0))

    metrics["distinct_regions"] = float(
        db.execute(
            select(func.count(func.distinct(Location.region)))
            .join(Discovery, Discovery.location_id == Location.id)
            .where(Location.region.is_not(None))
        ).scalar()
        or 0
    )
    metrics["distinct_countries"] = float(
        db.execute(
            select(func.count(func.distinct(Location.country)))
            .join(Discovery, Discovery.location_id == Location.id)
            .where(Location.country.is_not(None))
        ).scalar()
        or 0
    )
    metrics["completed_families"] = float(_completed_families(db))
    metrics["groups_covered"] = float(
        db.execute(
            select(func.count(func.distinct(Species.group_id))).where(
                Species.discovered.is_(True), Species.group_id.is_not(None)
            )
        ).scalar()
        or 0
    )
    return metrics


def refresh_achievements(db: Session) -> list[UserProgress]:
    """Recalcula progreso; devuelve los logros desbloqueados en esta pasada."""
    seed_achievements(db)
    metrics = compute_metrics(db)
    achievements = list(db.execute(select(Achievement)).scalars())
    progress_rows = {
        p.achievement_id: p
        for p in db.execute(select(UserProgress)).scalars()
    }
    newly: list[UserProgress] = []
    for ach in achievements:
        rule = ach.rule or {}
        metric = rule.get("metric", "")
        threshold = float(rule.get("threshold", 1))
        current = metrics.get(metric, 0.0)
        row = progress_rows.get(ach.id)
        if row is None:
            row = UserProgress(achievement_id=ach.id, current=current, target=threshold)
            db.add(row)
        else:
            row.current = max(row.current, current)
            row.target = threshold
        if not row.unlocked and row.current >= threshold:
            row.unlocked = True
            row.unlocked_at = datetime.now(timezone.utc)
            newly.append(row)
    db.flush()
    return newly


def collection_progress(db: Session) -> dict:
    groups = list(db.execute(select(AnimalGroup).order_by(AnimalGroup.sort_order)).scalars())
    total_described = sum(g.described_species or 0 for g in groups)
    discovered = db.execute(
        select(func.count(Species.id)).where(Species.discovered.is_(True))
    ).scalar() or 0
    return {
        "discovered": discovered,
        "catalogued": db.execute(select(func.count(Species.id))).scalar() or 0,
        "described_reference_total": total_described,
        "percent_of_reference": round(100 * discovered / total_described, 2)
        if total_described
        else None,
        "note": (
            "El porcentaje se calcula sobre el total aproximado de especies descritas por grupo "
            "(estimación de referencia). No representa un catálogo cerrado."
        ),
    }


def groups_overview(db: Session) -> list[dict]:
    rows = db.execute(
        select(
            AnimalGroup,
            func.count(Species.id),
            func.sum(func.cast(Species.discovered, __import__("sqlalchemy").Integer)),
        )
        .outerjoin(Species, Species.group_id == AnimalGroup.id)
        .group_by(AnimalGroup.id)
        .order_by(AnimalGroup.sort_order)
    ).all()
    out = []
    for group, total, disc in rows:
        out.append(
            {
                "id": group.id,
                "slug": group.slug,
                "name_es": group.name_es,
                "name_en": group.name_en,
                "icon": group.icon,
                "sort_order": group.sort_order,
                "species_count": int(total or 0),
                "discovered_count": int(disc or 0),
                "described_species": group.described_species,
                "family_count": db.execute(
                    select(func.count(Family.id)).where(Family.group_id == group.id)
                ).scalar() or 0,
            }
        )
    return out


def current_streak_months(db: Session) -> int:
    dates = [
        d for (d,) in db.execute(select(Discovery.discovered_on).order_by(Discovery.discovered_on.desc()))
    ]
    if not dates:
        return 0
    months = {(d.year, d.month) for d in dates}
    today = date.today()
    streak = 0
    year, month = today.year, today.month
    while (year, month) in months:
        streak += 1
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    return streak

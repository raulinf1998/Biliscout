from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from fastapi import APIRouter, Depends

from ..db import get_db
from ..models import (
    Achievement,
    AnimalGroup,
    ImageAsset,
    Discovery,
    Location,
    Species,
    TargetList,
    TargetListSpecies,
    UserProgress,
)
from ..schemas import AchievementOut, DashboardOut, StatsOut
from ..services import images as images_service
from ..services import progress, species_service

router = APIRouter(prefix="/api", tags=["dashboard"])

RARITIES = ["común", "poco común", "raro", "muy raro", "excepcional"]


def _rarity_breakdown(db: Session) -> dict[str, int]:
    rows = db.execute(
        select(Species.rarity_category, func.count(Species.id))
        .where(Species.discovered.is_(True))
        .group_by(Species.rarity_category)
    ).all()
    out = {r: 0 for r in RARITIES}
    out["sin calcular"] = 0
    for cat, count in rows:
        out[cat or "sin calcular"] = count
    return out


@router.get("/collection/landscape")
def collection_landscape(limit: int = 120, db: Session = Depends(get_db)):
    """Las especies descubiertas, listas para dibujarlas como árbol + suelo.

    Se separan por grupo: las **aves se posan en el árbol** y el resto de
    grupos se reparte por el suelo. Solo datos reales: si una especie no tiene
    imagen, se dibuja su silueta con su nombre; nunca se inventa una foto.
    """
    rows = db.execute(
        select(Species, AnimalGroup)
        .join(AnimalGroup, Species.group_id == AnimalGroup.id, isouter=True)
        .where(Species.discovered.is_(True))
        .order_by(Species.first_discovery_date.asc().nulls_last(), Species.id.asc())
        .limit(max(1, min(limit, 300)))
    ).all()

    ids = [sp.id for sp, _ in rows]
    images: dict[int, list] = {}
    if ids:
        for img in db.execute(
            select(ImageAsset).where(ImageAsset.species_id.in_(ids))
        ).scalars():
            images.setdefault(img.species_id, []).append(img)

    birds, ground = [], []
    for sp, group in rows:
        chosen = images_service.main_image(images.get(sp.id, []))
        url, thumb = images_service.url_for(chosen)
        item = {
            "id": sp.id,
            "name_es": sp.name_es,
            "scientific_name": sp.scientific_name,
            "group_slug": group.slug if group else None,
            "group_name": group.name_es if group else None,
            "rarity": sp.rarity_category,
            "image_url": url,
            "thumb_url": thumb,
            "is_illustration": bool(chosen and chosen.kind == "illustration"),
            # Zona elegida a mano (None = sin elegir). La usan los tests y la UI.
            "tree_zone": sp.tree_zone,
            "group_id": sp.group_id,
            "first_date": sp.first_discovery_date,
        }
        (birds if (group and group.slug == "aves") else ground).append(item)

    return {
        "birds": birds,
        "ground": ground,
        "total": len(birds) + len(ground),
    }


@router.get("/dashboard", response_model=DashboardOut)
def dashboard(db: Session = Depends(get_db)):
    progress.refresh_achievements(db)
    db.commit()

    total_discovered = db.execute(
        select(func.count(Species.id)).where(Species.discovered.is_(True))
    ).scalar() or 0
    total_catalogue = db.execute(select(func.count(Species.id))).scalar() or 0

    by_group = progress.groups_overview(db)
    rarity = _rarity_breakdown(db)

    countries = [
        c for (c,) in db.execute(
            select(Location.country).join(Discovery, Discovery.location_id == Location.id)
            .where(Location.country.is_not(None)).distinct()
        ).all() if c
    ]
    regions = [
        r for (r,) in db.execute(
            select(Location.region).join(Discovery, Discovery.location_id == Location.id)
            .where(Location.region.is_not(None)).distinct()
        ).all() if r
    ]

    recent_rows = db.execute(
        select(Discovery, Species, Location)
        .join(Species, Discovery.species_id == Species.id)
        .outerjoin(Location, Discovery.location_id == Location.id)
        .order_by(Discovery.discovered_on.desc(), Discovery.id.desc())
        .limit(6)
    ).all()
    image_map = species_service.primary_image_map(db, [sp.id for _d, sp, _l in recent_rows])
    recent = []
    for discovery, species, location in recent_rows:
        _url, thumb = images_service.url_for(image_map.get(species.id))
        recent.append(
            {
                "discovery_id": discovery.id,
                "species_id": species.id,
                "name_es": species.name_es,
                "scientific_name": species.scientific_name,
                "discovered_on": discovery.discovered_on,
                "rarity": species.rarity_category,
                "location": (location.locality or location.name or location.region) if location else None,
                "region": location.region if location else None,
                "country": location.country if location else None,
                "thumb_url": thumb,
            }
        )

    raw_progress = {
        p.achievement_id: p for p in db.execute(select(UserProgress)).scalars()
    }
    achievements = []
    for ach in db.execute(select(Achievement).order_by(Achievement.sort_order)).scalars():
        row = raw_progress.get(ach.id)
        achievements.append(
            AchievementOut(
                id=ach.id, slug=ach.slug, title=ach.title, description=ach.description,
                icon=ach.icon, rule=ach.rule,
                current=row.current if row else 0,
                target=row.target if row else float(ach.rule.get("threshold", 1)),
                unlocked=bool(row and row.unlocked),
                unlocked_at=row.unlocked_at if row else None,
                progress=min(100.0, 100 * (row.current if row else 0) / max(1.0, (row.target if row else 1))),
            )
        )
    recent_achievements = sorted(
        [a for a in achievements if a.unlocked and a.unlocked_at],
        key=lambda a: a.unlocked_at,
        reverse=True,
    )[:3]

    upcoming = []
    for tl in db.execute(select(TargetList).where(TargetList.is_archived.is_(False))).scalars():
        items = list(tl.items)
        pending = [i for i in items if i.completed_on is None]
        if not pending:
            continue
        upcoming.append(
            {
                "list_id": tl.id,
                "name": tl.name,
                "color": tl.color,
                "pending": len(pending),
                "total": len(items),
                "progress": round(100 * (len(items) - len(pending)) / len(items), 1) if items else 0,
                "next": [
                    {
                        "species_id": i.species_id,
                        "name_es": i.species.name_es,
                        "scientific_name": i.species.scientific_name,
                    }
                    for i in pending[:3]
                ],
            }
        )

    pending_rarity = db.execute(
        select(func.count(Species.id)).where(
            Species.discovered.is_(True), Species.rarity_category.is_(None)
        )
    ).scalar() or 0

    return DashboardOut(
        totals={
            "discovered": total_discovered,
            "catalogue": total_catalogue,
            "birds": next((g["discovered_count"] for g in by_group if g["slug"] == "aves"), 0),
            "mammals": next((g["discovered_count"] for g in by_group if g["slug"] == "mamiferos"), 0),
            "others": total_discovered - sum(
                g["discovered_count"] for g in by_group if g["slug"] in ("aves", "mamiferos")
            ),
            "rare": sum(rarity.get(k, 0) for k in ("raro", "muy raro", "excepcional")),
            "exceptional": rarity.get("excepcional", 0),
            "countries": len(countries),
            "regions": len(regions),
            "families": db.execute(
                select(func.count(func.distinct(Species.family_id))).where(Species.discovered.is_(True))
            ).scalar() or 0,
        },
        by_group=by_group,
        rarity_breakdown=rarity,
        collection_progress=progress.collection_progress(db),
        countries=sorted(countries),
        regions=sorted(regions),
        recent_discoveries=recent,
        achievements_recent=recent_achievements,
        upcoming_targets=upcoming[:4],
        pending_rarity=pending_rarity,
    )


@router.get("/stats", response_model=StatsOut)
def stats(db: Session = Depends(get_db)):
    by_group = progress.groups_overview(db)
    total_discovered = db.execute(
        select(func.count(Species.id)).where(Species.discovered.is_(True))
    ).scalar() or 0

    family_rows = db.execute(
        select(Species.family_name, func.count(Species.id))
        .where(Species.discovered.is_(True), Species.family_name.is_not(None))
        .group_by(Species.family_name)
        .order_by(func.count(Species.id).desc())
        .limit(12)
    ).all()

    year_rows = db.execute(
        select(
            func.extract("year", Discovery.discovered_on),
            func.count(Discovery.id),
        )
        .group_by(func.extract("year", Discovery.discovered_on))
        .order_by(func.extract("year", Discovery.discovered_on))
    ).all()

    month_rows = db.execute(
        select(
            func.extract("month", Discovery.discovered_on),
            func.count(Discovery.id),
        )
        .group_by(func.extract("month", Discovery.discovered_on))
        .order_by(func.extract("month", Discovery.discovered_on))
    ).all()

    top_countries = [
        {"name": name, "count": count}
        for name, count in db.execute(
            select(Location.country, func.count(Discovery.id))
            .join(Discovery, Discovery.location_id == Location.id)
            .where(Location.country.is_not(None))
            .group_by(Location.country)
            .order_by(func.count(Discovery.id).desc())
            .limit(10)
        ).all()
    ]
    top_regions = [
        {"name": name, "count": count}
        for name, count in db.execute(
            select(Location.region, func.count(Discovery.id))
            .join(Discovery, Discovery.location_id == Location.id)
            .where(Location.region.is_not(None))
            .group_by(Location.region)
            .order_by(func.count(Discovery.id).desc())
            .limit(10)
        ).all()
    ]
    cons_rows = db.execute(
        select(Species.conservation_status, func.count(Species.id))
        .where(Species.discovered.is_(True))
        .group_by(Species.conservation_status)
    ).all()

    first_rows = db.execute(
        select(Discovery, Species, Location)
        .join(Species, Discovery.species_id == Species.id)
        .outerjoin(Location, Discovery.location_id == Location.id)
        .where(Discovery.is_first.is_(True))
        .order_by(Discovery.discovered_on.desc())
        .limit(5)
    ).all()
    image_map = species_service.primary_image_map(db, [sp.id for _d, sp, _l in first_rows])

    return StatsOut(
        totals={
            "discovered": total_discovered,
            "discoveries": db.execute(select(func.count(Discovery.id))).scalar() or 0,
            "catalogue": db.execute(select(func.count(Species.id))).scalar() or 0,
            "families": db.execute(
                select(func.count(func.distinct(Species.family_name))).where(Species.discovered.is_(True))
            ).scalar() or 0,
        },
        by_group=by_group,
        by_family=[{"name": n, "count": c} for n, c in family_rows],
        by_year=[{"year": int(y or 0), "count": c} for y, c in year_rows],
        by_month=[{"month": int(m or 0), "count": c} for m, c in month_rows],
        rarity_breakdown=_rarity_breakdown(db),
        top_countries=top_countries,
        top_regions=top_regions,
        conservation_breakdown={k or "sin datos": v for k, v in cons_rows},
        first_discoveries=[
            {
                "species_id": sp.id,
                "name_es": sp.name_es,
                "scientific_name": sp.scientific_name,
                "discovered_on": d.discovered_on,
                "region": loc.region if loc else None,
                "thumb_url": images_service.url_for(image_map.get(sp.id))[1],
            }
            for d, sp, loc in first_rows
        ],
        streak_months=progress.current_streak_months(db),
    )

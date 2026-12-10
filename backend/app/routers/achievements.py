from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Achievement, UserProgress
from ..schemas import AchievementOut
from ..services import progress

router = APIRouter(prefix="/api/achievements", tags=["achievements"])


def _list(db: Session) -> list[AchievementOut]:
    rows = {p.achievement_id: p for p in db.execute(select(UserProgress)).scalars()}
    out = []
    for ach in db.execute(select(Achievement).order_by(Achievement.sort_order)).scalars():
        p = rows.get(ach.id)
        target = p.target if p else float((ach.rule or {}).get("threshold", 1))
        current = p.current if p else 0
        out.append(
            AchievementOut(
                id=ach.id, slug=ach.slug, title=ach.title, description=ach.description,
                icon=ach.icon, rule=ach.rule, current=current, target=target,
                unlocked=bool(p and p.unlocked), unlocked_at=p.unlocked_at if p else None,
                progress=round(min(100.0, 100 * current / max(1.0, target)), 1),
            )
        )
    return out


@router.get("", response_model=list[AchievementOut])
def list_achievements(db: Session = Depends(get_db)):
    progress.refresh_achievements(db)
    db.commit()
    return _list(db)


@router.post("/refresh", response_model=list[AchievementOut])
def refresh(db: Session = Depends(get_db)):
    progress.refresh_achievements(db)
    db.commit()
    return _list(db)

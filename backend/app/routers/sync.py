"""Sincronización offline.

El cliente PWA encola operaciones en IndexedDB y las reenvía al recuperar la
conexión. Cada operación lleva un `operation_id` idempotente: reenviarla no
duplica registros.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Discovery, Location, Species, SyncQueue, TargetList, TargetListSpecies
from ..schemas import (
    DiscoveryIn,
    SpeciesCreate,
    SpeciesUpdate,
    SyncOperationResult,
    SyncRequest,
    SyncResponse,
)
from ..services import rarity, species_service
from ..services.progress import refresh_achievements

log = logging.getLogger("biliscout.sync")
router = APIRouter(prefix="/api/sync", tags=["sync"])


def _apply(species_id: int | None, op, db: Session) -> tuple[int | None, str | None]:
    payload = op.payload or {}
    if op.entity == "discovery":
        target_id = species_id or payload.get("species_id")
        species = db.get(Species, target_id)
        if not species:
            return None, "La especie no existe en el servidor"
        location = None
        if payload.get("location"):
            location = species_service.resolve_location(db, payload["location"])
        if payload.get("client_uuid"):
            existing = db.execute(
                select(Discovery).where(Discovery.client_uuid == payload["client_uuid"])
            ).scalar_one_or_none()
            if existing:
                return existing.id, None
        discovery = species_service.register_discovery(
            db, species,
            discovered_on=_parse_date(payload["discovered_on"]),
            discovered_time=_parse_time(payload.get("discovered_time")),
            location=location,
            count_observed=payload.get("count_observed"),
            sex=payload.get("sex"),
            age_plumage=payload.get("age_plumage"),
            notes=payload.get("notes"),
            client_uuid=payload.get("client_uuid"),
        )
        return discovery.id, None

    if op.entity == "species":
        if op.action == "create":
            try:
                data = SpeciesCreate(**payload)
            except Exception as exc:  # noqa: BLE001
                return None, f"Datos de especie no válidos: {exc}"
            try:
                species = species_service.create_species(db, data, is_custom=True)
            except ValueError as exc:
                return None, str(exc)
            if data.discovery:
                loc = species_service.resolve_location(db, data.discovery.location)
                species_service.register_discovery(
                    db, species,
                    discovered_on=data.discovery.discovered_on,
                    discovered_time=data.discovery.discovered_time,
                    location=loc,
                    count_observed=data.discovery.count_observed,
                    notes=data.discovery.notes,
                    client_uuid=data.discovery.client_uuid,
                )
            return species.id, None
        if op.action == "update":
            species = db.get(Species, species_id or payload.get("species_id"))
            if not species:
                return None, "La especie no existe"
            try:
                species_service.update_species(db, species, SpeciesUpdate(**payload))
            except ValueError as exc:
                return None, str(exc)
            return species.id, None

    if op.entity == "target_list" and op.action == "create":
        tl = TargetList(name=payload.get("name", "Lista"), description=payload.get("description"))
        db.add(tl)
        db.flush()
        for sci in payload.get("species", []):
            sp = species_service.find_duplicate(db, sci)
            if sp is None:
                sp = species_service.create_species(
                    db, SpeciesCreate(scientific_name=sci), is_custom=True
                )
            db.add(TargetListSpecies(target_list_id=tl.id, species_id=sp.id))
        return tl.id, None

    return None, f"Operación no soportada: {op.entity}/{op.action}"


def _parse_date(value):
    if isinstance(value, str):
        return datetime.fromisoformat(value).date()
    return value


def _parse_time(value):
    if isinstance(value, str) and value:
        try:
            return datetime.fromisoformat(value).time()
        except ValueError:
            return None
    return None


@router.post("", response_model=SyncResponse)
def push(request: SyncRequest, db: Session = Depends(get_db)):
    results: list[SyncOperationResult] = []
    for op in request.operations[: settings.sync_max_batch]:
        seen = db.execute(
            select(SyncQueue).where(SyncQueue.operation_id == op.operation_id)
        ).scalar_one_or_none()
        if seen:
            results.append(
                SyncOperationResult(
                    operation_id=op.operation_id,
                    status="duplicate",
                    entity_id=(seen.result or {}).get("entity_id"),
                )
            )
            continue
        try:
            entity_id, error = _apply(None, op, db)
            status = "failed" if error else "applied"
            if error:
                db.rollback()
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            entity_id, error, status = None, str(exc), "failed"
            log.warning("operación fallida %s: %s", op.operation_id, exc)
        queue_row = SyncQueue(
            operation_id=op.operation_id,
            entity=op.entity,
            action=op.action,
            status=status,
            payload=op.payload,
            result={"entity_id": entity_id},
            error=error,
            client_timestamp=op.client_timestamp,
        )
        db.add(queue_row)
        try:
            refresh_achievements(db)
            db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
        results.append(
            SyncOperationResult(
                operation_id=op.operation_id, status=status, entity_id=entity_id, error=error
            )
        )
    return SyncResponse(results=results, server_time=datetime.now(timezone.utc))


@router.get("/state")
def sync_state(db: Session = Depends(get_db)):
    """Resumen para que el cliente sepa qué debe refrescar."""
    from sqlalchemy import func

    return {
        "server_time": datetime.now(timezone.utc),
        "species_count": db.execute(select(func.count(Species.id))).scalar(),
        "discoveries_count": db.execute(select(func.count(Discovery.id))).scalar(),
        "locations_count": db.execute(select(func.count(Location.id))).scalar(),
        "last_operation": (
            db.execute(select(SyncQueue).order_by(SyncQueue.id.desc()).limit(1))
            .scalar_one_or_none()
            .created_at
            if db.execute(select(SyncQueue.id).limit(1)).scalar()
            else None
        ),
    }

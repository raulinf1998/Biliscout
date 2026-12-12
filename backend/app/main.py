from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from .config import settings
from .db import Base, SessionLocal, engine
from .models import ExternalSource
from .routers import (
    achievements,
    dashboard,
    discoveries,
    health,
    images,
    maps,
    settings_router,
    species,
    sync,
    targets,
)
from .services.importer import SOURCE_META
from .services.progress import seed_achievements

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("biliscout")


def bootstrap() -> None:
    """Crea tablas, grupos animales y logros base (idempotente)."""
    Base.metadata.create_all(bind=engine)
    # Las tablas nuevas las crea create_all, pero las COLUMNAS nuevas hay que
    # añadirlas a mano o una actualización sobre datos existentes rompería.
    from .db_migrate import apply_light_migrations

    apply_light_migrations(engine)
    db = SessionLocal()
    try:
        from .models import AnimalGroup

        if db.query(AnimalGroup).count() == 0:
            grupos = [
                ("aves", "Aves", "Birds", "bird", 1, 11000),
                ("mamiferos", "Mamíferos", "Mammals", "paw", 2, 6500),
                ("reptiles", "Reptiles", "Reptiles", "lizard", 3, 11700),
                ("anfibios", "Anfibios", "Amphibians", "frog", 4, 8700),
                ("peces", "Peces", "Fish", "fish", 5, 35000),
                ("insectos", "Insectos", "Insects", "insect", 6, 1000000),
                ("otros", "Otros", "Others", "compass", 7, None),
            ]
            for slug, es, en, icon, order, described in grupos:
                db.add(
                    AnimalGroup(
                        slug=slug, name_es=es, name_en=en, icon=icon,
                        sort_order=order, described_species=described,
                    )
                )
        for slug, meta in SOURCE_META.items():
            if not db.get(ExternalSource, 1):
                pass
            existing = db.query(ExternalSource).filter_by(slug=slug).first()
            if not existing:
                db.add(ExternalSource(slug=slug, **meta))
        seed_achievements(db)
        db.commit()
    except Exception:  # pragma: no cover
        db.rollback()
        raise
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):  # noqa: ARG001
    Path(settings.data_dir).mkdir(parents=True, exist_ok=True)
    Path(settings.media_dir).mkdir(parents=True, exist_ok=True)
    Path(settings.backup_dir).mkdir(parents=True, exist_ok=True)
    bootstrap()
    # Copia de seguridad diaria en segundo plano (un .zip reimportable).
    from .services import scheduler

    scheduler.start()
    log.info("Biliscout listo (v%s)", settings.app_version)
    try:
        yield
    finally:
        await scheduler.stop()


app = FastAPI(
    title="Biliscout API",
    description="Pokédex personal de naturaleza — API REST",
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Total-Count"],
)


@app.middleware("http")
async def auth_and_errors(request: Request, call_next):
    if settings.api_token and request.url.path.startswith("/api"):
        if request.url.path.startswith("/api/health"):
            return await call_next(request)
        auth = request.headers.get("authorization", "")
        token = auth[7:] if auth.lower().startswith("bearer ") else request.headers.get("x-api-token")
        if token != settings.api_token:
            return JSONResponse({"detail": "Token de API no válido"}, status_code=401)
    try:
        return await call_next(request)
    except Exception as exc:  # noqa: BLE001
        log.exception("error no controlado en %s", request.url.path)
        return JSONResponse(
            {"detail": "Error interno del servidor", "error": str(exc) if settings.debug else None},
            status_code=500,
        )


for router in (
    health.router,
    species.router,
    discoveries.router,
    images.router,
    maps.router,
    dashboard.router,
    targets.router,
    achievements.router,
    sync.router,
    settings_router.router,
):
    app.include_router(router)

media_path = Path(settings.media_dir)
media_path.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=media_path), name="media")


@app.get("/api/health", tags=["health"])
def healthcheck():
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        db_ok = True
    except Exception:  # noqa: BLE001
        db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "version": settings.app_version,
        "database": "ok" if db_ok else "error",
    }

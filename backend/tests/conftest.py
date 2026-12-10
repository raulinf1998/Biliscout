from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

# Entorno aislado ANTES de importar la app.
_tmp = tempfile.mkdtemp(prefix="biliscout-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["DATA_DIR"] = _tmp
os.environ["MEDIA_DIR"] = f"{_tmp}/media"
os.environ["BACKUP_DIR"] = f"{_tmp}/backups"
os.environ["ENABLE_EXTERNAL_LOOKUP"] = "false"
os.environ["API_TOKEN"] = ""

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app import config  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app, bootstrap  # noqa: E402


@pytest.fixture(scope="session")
def client():
    Base.metadata.drop_all(bind=engine)
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture(scope="session", autouse=True)
def _bootstrap():
    bootstrap()


@pytest.fixture()
def settings():
    return config.settings

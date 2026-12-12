"""Copias de seguridad: un `.zip` con datos + imágenes, que se puede restaurar.

Lo que se comprueba aquí:
  * la copia contiene manifest, datos y las imágenes (con su ruta),
  * importarla en una base VACÍA reconstruye especies, descubrimientos,
    ilustraciones (con su sexo) y devuelve los ficheros a media_dir,
  * importar dos veces no duplica nada ni borra lo que ya había,
  * la copia diaria no se repite el mismo día.
"""
from __future__ import annotations

import io
import json
import zipfile
from datetime import date, datetime, timezone
from pathlib import Path

from PIL import Image
from sqlalchemy import select

from app.models import AnimalGroup, Discovery, ImageAsset, Species
from app.services import backup as svc
from app.services import images as images_service


def _png(color=(10, 120, 60, 255)) -> bytes:
    img = Image.new("RGBA", (32, 32), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _group(db, slug: str = "aves") -> AnimalGroup:
    group = db.execute(select(AnimalGroup).where(AnimalGroup.slug == slug)).scalars().first()
    if group is None:
        group = AnimalGroup(slug=slug, name_es=slug.title(), sort_order=1)
        db.add(group)
        db.flush()
    return group


def _species(db, name: str) -> Species:
    sp = Species(scientific_name=name, name_es=name.split()[0], discovered=True,
                 first_discovery_date=date(2026, 5, 1))
    sp.group_id = _group(db).id
    db.add(sp)
    db.flush()
    return sp


def test_copia_contiene_datos_e_imagenes(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path / "media"))
    monkeypatch.setattr(svc.settings, "backup_dir", str(tmp_path / "backups"))
    (tmp_path / "media").mkdir()

    sid = _species(db, "Turdus merula").id
    images_service.store_image(db, sid, _png(), "macho.png", kind="illustration", sex="macho")
    db.add(Discovery(species_id=sid, discovered_on=date(2026, 5, 1), count_observed=2))
    db.commit()

    path = svc.create_backup(db)
    assert path.exists() and path.name.endswith(".zip")

    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        assert svc.MANIFEST in names and svc.DATA in names
        assert any(n.startswith("media/") for n in names), "faltan las imágenes"
        manifest = json.loads(zf.read(svc.MANIFEST).decode())
    # La base de pruebas es compartida: se comprueba que cuenta lo que hay.
    assert manifest["format"] == svc.FORMAT
    assert manifest["species"] >= 1
    assert manifest["discoveries"] >= 1
    assert manifest["media_files"] >= 1


def test_importar_en_base_vacia_lo_reconstruye_todo(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path / "media"))
    monkeypatch.setattr(svc.settings, "backup_dir", str(tmp_path / "backups"))
    (tmp_path / "media").mkdir()

    sid = _species(db, "Parus major").id
    img = images_service.store_image(
        db, sid, _png(), "hembra.png", kind="illustration", sex="MACHO izquierda, HEMBRA derecha"
    )
    db.add(Discovery(species_id=sid, discovered_on=date(2026, 4, 2), notes="en el jardín"))
    db.commit()
    path = svc.create_backup(db)

    # Se «pierde» esa especie (y solo esa: la base de pruebas es compartida).
    sp = db.execute(select(Species).where(Species.scientific_name == "Parus major")).scalars().one()
    sp_uuid = sp.uuid
    db.query(Discovery).filter(Discovery.species_id == sp.id).delete()
    db.query(ImageAsset).filter(ImageAsset.species_id == sp.id).delete()
    db.query(Species).filter(Species.id == sp.id).delete()
    db.commit()
    for f in (tmp_path / "media").rglob("*"):
        if f.is_file():
            f.unlink()
    db.expire_all()

    report = svc.import_backup(db, path)

    assert report["species_created"] == 1
    assert report["discoveries_created"] == 1
    assert report["images_created"] == 1
    assert report["media_restored"] >= 1

    sp = db.execute(select(Species).where(Species.uuid == sp_uuid)).scalars().one()
    assert sp.scientific_name == "Parus major"
    assert sp.group is not None and sp.group.slug == "aves"
    again = db.execute(select(ImageAsset).where(ImageAsset.uuid == img.uuid)).scalars().one()
    assert again.sex == "MACHO izquierda, HEMBRA derecha"
    assert (tmp_path / "media" / again.filename).exists(), "la imagen no volvió al disco"
    disc = db.execute(
        select(Discovery).where(Discovery.species_id == sp.id)
    ).scalars().one()
    assert disc.notes == "en el jardín"


def test_importar_dos_veces_no_duplica_ni_borra(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path / "media"))
    monkeypatch.setattr(svc.settings, "backup_dir", str(tmp_path / "backups"))
    (tmp_path / "media").mkdir()

    sp = _species(db, "Pica pica")
    db.add(Discovery(species_id=sp.id, discovered_on=date(2026, 3, 3)))
    db.commit()
    path = svc.create_backup(db)

    svc.import_backup(db, path)
    segundo = svc.import_backup(db, path)

    assert segundo["species_created"] == 0
    assert segundo["discoveries_created"] == 0
    assert len(db.execute(select(Species).where(Species.uuid == sp.uuid)).scalars().all()) == 1
    assert len(
        db.execute(select(Discovery).where(Discovery.species_id == sp.id)).scalars().all()
    ) == 1


def test_copia_diaria_solo_una_vez_al_dia(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "backup_dir", str(tmp_path / "backups"))
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path / "media"))
    (tmp_path / "media").mkdir()
    _species(db, "Apus apus")
    db.commit()

    primero = svc.daily_backup(db)
    segundo = svc.daily_backup(db)

    assert primero["created"] is True
    assert segundo["created"] is False
    assert len(svc.list_backups()) == 1


def test_archivo_que_no_es_una_copia_se_rechaza(db, tmp_path):
    falso = tmp_path / "biliscout-falso.zip"
    with zipfile.ZipFile(falso, "w") as zf:
        zf.writestr("otra-cosa.txt", "hola")
    try:
        svc.read_backup(falso)
    except svc.BackupError as exc:
        assert "data.json" in str(exc)
    else:  # pragma: no cover
        raise AssertionError("debería haber rechazado el archivo")

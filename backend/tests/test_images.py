"""Imágenes: fondo transparente, dos ilustraciones (macho/hembra) y lotes.

Reglas que se comprueban aquí:
  * Un PNG con transparencia NO se convierte a JPEG (perdería el recorte y
    aparecería con fondo negro/blanco en el árbol).
  * Caben como máximo dos ilustraciones; «ambos» sustituye a las demás.
  * El sexo solo tiene sentido en ilustraciones.
  * Una imagen rota en un lote no impide guardar el resto.
"""
from __future__ import annotations

import io

from PIL import Image

from app.models import ImageAsset
from app.services import images as svc


def _png(size=(40, 40), alpha=True) -> bytes:
    img = Image.new("RGBA" if alpha else "RGB", size, (10, 120, 60, 128) if alpha else (10, 120, 60))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _jpg() -> bytes:
    img = Image.new("RGB", (40, 40), (200, 90, 30))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


def _species(db, name: str) -> int:
    from app.schemas import SpeciesCreate
    from app.services import species_service

    sp = species_service.create_species(db, SpeciesCreate(scientific_name=name), is_custom=True)
    db.flush()
    return sp.id


def test_png_transparente_se_guarda_como_png(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus alpha")
    asset = svc.store_image(db, sid, _png(), "ilustracion.png", kind="illustration")

    assert asset.filename.endswith(".png"), "un PNG con alfa no debe convertirse a JPEG"
    assert asset.mime in ("image/png", "image/webp")
    # Y la miniatura también conserva transparencia.
    assert asset.thumb_filename and asset.thumb_filename.endswith(".webp")
    saved = Image.open(tmp_path / asset.filename)
    assert saved.mode in ("RGBA", "P", "LA"), saved.mode


def test_jpeg_sigue_siendo_jpeg(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus beta")
    asset = svc.store_image(db, sid, _jpg(), "foto.jpg", kind="personal")
    assert asset.filename.endswith(".jpg")
    assert asset.mime == "image/jpeg"


def test_maximo_dos_ilustraciones(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus gamma")
    a = svc.store_image(db, sid, _png(), "m.png", kind="illustration", sex="macho")
    b = svc.store_image(db, sid, _png(), "h.png", kind="illustration", sex="hembra")
    assert {a.id, b.id} <= {i.id for i in db.query(ImageAsset).filter_by(species_id=sid)}

    # Una tercera sin sexo expulsa a la más antigua: nunca tres.
    svc.store_image(db, sid, _png(), "x.png", kind="illustration")
    remaining = db.query(ImageAsset).filter_by(species_id=sid, kind="illustration").all()
    assert len(remaining) <= 2, [r.filename for r in remaining]


def test_ilustracion_ambos_sustituye_al_resto(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus delta")
    svc.store_image(db, sid, _png(), "m.png", kind="illustration", sex="macho")
    svc.store_image(db, sid, _png(), "h.png", kind="illustration", sex="hembra")
    svc.store_image(db, sid, _png(), "a.png", kind="illustration", sex="ambos")
    remaining = db.query(ImageAsset).filter_by(species_id=sid, kind="illustration").all()
    assert len(remaining) == 1
    assert remaining[0].sex == "ambos"


def test_sexo_solo_en_ilustraciones(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus epsilon")
    asset = svc.store_image(db, sid, _jpg(), "f.jpg", kind="personal", sex="macho")
    assert asset.sex is None


def test_orden_macho_hembra(db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus zeta")
    hembra = svc.store_image(db, sid, _png(), "h.png", kind="illustration", sex="hembra")
    macho = svc.store_image(db, sid, _png(), "m.png", kind="illustration", sex="macho")
    ordered = svc.illustrations([hembra, macho])
    assert [i.sex for i in ordered] == ["macho", "hembra"]


def test_lote_sube_lo_valido_y_avisa_de_lo_roto(client, db, tmp_path, monkeypatch):
    """Una imagen dañada no debe tumbar el resto del lote."""
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus lote")
    db.commit()

    files = [
        ("files", ("buena.jpg", _jpg(), "image/jpeg")),
        ("files", ("rota.jpg", b"esto no es una imagen", "image/jpeg")),
        ("files", ("otra.png", _png(), "image/png")),
    ]
    r = client.post(
        f"/api/species/{sid}/images/bulk",
        files=files,
        data={"kind": "personal"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["saved"] == 2
    assert body["failed"] == 1
    fallos = [x for x in body["results"] if not x["ok"]]
    assert fallos[0]["filename"] == "rota.jpg"
    assert fallos[0]["error"]


def test_lote_valida_sexo(client, db, tmp_path, monkeypatch):
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus sexo")
    db.commit()
    r = client.post(
        f"/api/species/{sid}/images/bulk",
        files=[("files", ("x.png", _png(), "image/png"))],
        data={"kind": "illustration", "sex": "desconocido"},
    )
    assert r.status_code == 422

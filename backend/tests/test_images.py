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
from sqlalchemy import select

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


def test_lote_admite_texto_libre_de_sexo(client, db, tmp_path, monkeypatch):
    """El sexo es texto libre: el usuario escribe lo que quiera y se guarda.

    Antes solo valían «macho», «hembra» o «ambos», y una ilustración con los dos
    sexos mostraba un «AMBOS» fijo. Ahora se puede escribir, por ejemplo,
    «MACHO izquierda, HEMBRA derecha».
    """
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus sexo")
    db.commit()
    r = client.post(
        f"/api/species/{sid}/images/bulk",
        files=[("files", ("x.png", _png(), "image/png"))],
        data={"kind": "illustration", "sex": "  MACHO izquierda, HEMBRA derecha  "},
    )
    assert r.status_code == 200, r.text
    guardadas = (
        db.query(ImageAsset).filter(ImageAsset.species_id == sid).all()
    )
    assert guardadas[0].sex == "MACHO izquierda, HEMBRA derecha"

    # Un texto desmedido no se acepta (no cabe en la ficha).
    r2 = client.post(
        f"/api/species/{sid}/images/bulk",
        files=[("files", ("y.png", _png(), "image/png"))],
        data={"kind": "illustration", "sex": "x" * 61},
    )
    assert r2.status_code == 422


def test_la_ilustracion_elegida_es_la_del_arbol(db, tmp_path, monkeypatch):
    """Con macho y hembra, el usuario elige cuál sale en el árbol y la Pokédex.

    Elegir una no borra la otra (siguen las dos en la ficha), y volver a subir
    una ilustración no cambia la que ya estaba elegida.
    """
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus electus")
    macho = svc.store_image(db, sid, _png(), "macho.png", kind="illustration", sex="macho")
    hembra = svc.store_image(db, sid, _png(), "hembra.png", kind="illustration", sex="hembra")
    db.flush()

    # Sin elegir nada manda el orden de presentación (macho primero).
    assert svc.main_image(svc.illustrations([macho, hembra])) is macho

    # El usuario pulsa «Mostrar esta» en la hembra.
    svc.set_primary(db, hembra)
    db.flush()
    todas = [macho, hembra]
    assert svc.main_image(svc.illustrations(todas)) is hembra
    assert len(svc.illustrations(todas)) == 2, "las dos siguen disponibles en la ficha"

    # Y una subida posterior no le quita el sitio a la elegida.
    otra = svc.store_image(db, sid, _png(), "otra.png", kind="illustration", sex="macho")
    db.flush()
    assert svc.main_image(svc.illustrations([macho, hembra, otra])) is hembra


def test_una_tercera_ilustracion_no_borra_la_elegida(db, tmp_path, monkeypatch):
    """Si sobra una ilustración, se descarta otra antes que la elegida."""
    monkeypatch.setattr(svc.settings, "media_dir", str(tmp_path))
    sid = _species(db, "Testus custos")
    macho = svc.store_image(db, sid, _png(), "macho.png", kind="illustration", sex="macho")
    db.flush()
    svc.set_primary(db, macho)
    hembra = svc.store_image(db, sid, _png(), "hembra.png", kind="illustration", sex="hembra")
    db.flush()
    # Tercera sin sexo: sobra una y debe irse la que NO está elegida.
    svc.store_image(db, sid, _png(), "extra.png", kind="illustration")
    db.flush()

    vivas = svc.illustrations(
        list(db.execute(select(ImageAsset).where(ImageAsset.species_id == sid)).scalars())
    )
    nombres = {a.filename for a in vivas}
    assert macho.filename in nombres, "la elegida para el árbol no se borra"
    assert hembra.filename not in nombres, "se descarta la que no estaba elegida"

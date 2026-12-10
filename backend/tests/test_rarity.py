"""El motor de rareza es la pieza con más riesgo de "inventar" datos.

Estas pruebas fijan tres garantías:
  1. Sin datos reales → no se asigna categoría (not_calculable).
  2. Con datos reales → categoría derivada de umbrales documentados.
  3. El ajuste manual conserva SIEMPRE el cálculo automático.
"""
from __future__ import annotations

from app.models import Species, SpeciesExternalId, SpeciesOccurrenceStat
from app.services import rarity


def _species(db, name: str) -> Species:
    sp = Species(scientific_name=name, canonical_name=name, rank="SPECIES")
    db.add(sp)
    db.flush()
    return sp


def _add_gbif_id(db, sp, key="2494000"):
    db.add(SpeciesExternalId(species_id=sp.id, source="gbif", external_id=key))
    db.flush()


def _add_stats(db, sp, regional: int | None, global_: int | None, monthly=None, last_year=None):
    if regional is not None:
        db.add(
            SpeciesOccurrenceStat(
                species_id=sp.id, source="gbif", region="ES:Asturias",
                record_count=regional, monthly_presence=monthly, last_year_records=last_year,
            )
        )
    if global_ is not None:
        db.add(
            SpeciesOccurrenceStat(
                species_id=sp.id, source="gbif", region="global", record_count=global_
            )
        )
    db.flush()


def test_sin_identificador_gbif_no_calcula(db):
    sp = _species(db, "Testus sineident")
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    assert outcome.status == "not_calculable"
    assert outcome.effective_category is None
    assert "GBIF" in outcome.explanation


def test_sin_datos_estadisticos_no_calcula(db):
    sp = _species(db, "Testus sinstats")
    _add_gbif_id(db, sp)
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    assert outcome.status == "not_calculable"
    assert outcome.effective_category is None


def test_especie_abundante_es_comun(db):
    sp = _species(db, "Testus abundans")
    _add_gbif_id(db, sp)
    _add_stats(db, sp, regional=120_000, global_=20_000_000, last_year=4000,
               monthly=list(range(1, 13)))
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    assert outcome.status == "calculated"
    assert outcome.regional_category == "común"
    assert outcome.effective_category == "común"


def test_especie_escasa_regional_es_rara_aunque_global_comun(db):
    """Caso clave del enunciado: común globalmente, rara en la región."""
    sp = _species(db, "Testus rarusregionalis")
    _add_gbif_id(db, sp)
    _add_stats(db, sp, regional=150, global_=8_000_000, last_year=12,
               monthly=[0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    # 150 registros => "raro"; sin registros recientes ni estacionalidad lo agravan.
    assert outcome.regional_category in ("raro", "muy raro", "excepcional")
    assert outcome.global_category == "común"
    assert outcome.effective_category != "común"


def test_ausencia_reciente_agrava_categoria(db):
    sp = _species(db, "Testus historicus")
    _add_gbif_id(db, sp)
    # 60.000 registros => común, pero 0 en el último año => sube un nivel.
    _add_stats(db, sp, regional=60_000, global_=9_000_000, last_year=0)
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    assert outcome.regional_category == "poco común"
    assert outcome.evidence["signals"]["escalated"]


def test_solo_datos_regionales_es_provisional(db):
    sp = _species(db, "Testus provisionalis")
    _add_gbif_id(db, sp)
    _add_stats(db, sp, regional=4000, global_=None, last_year=100)
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    assert outcome.status == "provisional"
    assert outcome.effective_category == outcome.regional_category


def test_solo_datos_globales_no_asigna_categoria(db):
    sp = _species(db, "Testus globalis")
    _add_gbif_id(db, sp)
    _add_stats(db, sp, regional=None, global_=1_000_000)
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    assert outcome.status == "provisional"
    assert outcome.effective_category is None


def test_ajuste_manual_conserva_calculo_automatico(db):
    sp = _species(db, "Testus manualis")
    _add_gbif_id(db, sp)
    _add_stats(db, sp, regional=100, global_=1_000_000, last_year=3)

    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    automatic = outcome.effective_category
    rarity.apply_rarity(db, sp, outcome)
    assert sp.rarity_category == automatic

    rarity.set_manual_rarity(db, sp, "excepcional", "Muy escasa en mi zona")
    db.flush()

    latest = sp.rarity_assessments[-1]
    assert latest.effective_category == "excepcional"
    assert latest.is_manual is True
    assert latest.manual_category == "excepcional"
    assert latest.manual_note == "Muy escasa en mi zona"
    # El cálculo automático sigue intacto:
    assert latest.regional_category == outcome.regional_category
    assert sp.rarity_category == "excepcional"

    # Un recálculo posterior NO borra el ajuste manual.
    outcome2 = rarity.compute_rarity(db, sp, allow_network=False)
    rarity.apply_rarity(db, sp, outcome2)
    db.flush()
    assert sp.rarity_category == "excepcional"


def test_quitar_ajuste_manual_vuelve_al_automatico(db):
    sp = _species(db, "Testus revertus")
    _add_gbif_id(db, sp)
    _add_stats(db, sp, regional=120_000, global_=20_000_000, last_year=5000)
    outcome = rarity.compute_rarity(db, sp, allow_network=False)
    rarity.apply_rarity(db, sp, outcome)
    rarity.set_manual_rarity(db, sp, "excepcional", None)
    db.flush()
    rarity.set_manual_rarity(db, sp, None, None)
    db.flush()
    latest = sp.rarity_assessments[-1]
    assert latest.is_manual is False
    assert latest.manual_category is None
    assert latest.effective_category == latest.regional_category


def test_umbrales_son_coherentes():
    """Documenta que los umbrales están ordenados y cubren 0."""
    values = [t[0] for t in rarity.REGIONAL_THRESHOLDS]
    assert values == sorted(values, reverse=True)
    assert values[-1] == 0
    assert rarity.REGIONAL_WEIGHT > rarity.GLOBAL_WEIGHT

"""Le tonnage d'une ligne, cas par cas — la table partagée avec le front.

`docs/tonnage-par-serie.json` est lue ici et par `web/src/lib/tonnage-partage.test.ts` :
changer la règle d'un seul côté rougit.
"""

import json
import pathlib

import pytest
from sqlalchemy import text

_CAS = json.loads((pathlib.Path(__file__).parent.parent / "docs/tonnage-par-serie.json").read_text())["cas"]


@pytest.mark.parametrize("cas", _CAS, ids=lambda c: c["dit"])
def test_le_tonnage_d_une_ligne(pg, cas):
    """MUTATIONS QUI ROUGISSENT : sommer `generate_series(1, tenues)` au lieu des positions
    tenues ; rendre `sets` seul dans `ff_series_comptees`."""
    ligne = cas["ligne"]
    rendu = pg.execute(text(
        "SELECT ff_tonnage(n.series, :reps, :rd, :unite, :poids, :pd, "
        "ff_ressentis(n.series, :rpe, CAST(:rpes AS text[])), CAST(:rds AS text[]), CAST(:pds AS text[])) "
        "FROM (SELECT ff_series_comptees(:sets, CAST(:faites AS int)) AS series) n"),
        {"sets": ligne.get("sets"), "faites": ligne.get("seriesFaites"), "reps": ligne.get("reps"), "rd": ligne.get("repsDone"),
         "unite": ligne.get("repsUnit", "count"), "poids": ligne.get("weight"), "pd": ligne.get("weightDone"),
         "rpe": ligne.get("feltRPE"), "rpes": ligne.get("feltRPEBySet"),
         "rds": ligne.get("repsDoneBySet"), "pds": ligne.get("weightDoneBySet")}).scalar()
    assert (None if rendu is None else float(rendu)) == cas["attendu"]


def test_la_table_reste_peuplee():
    assert len(_CAS) > 10

"""Une saisie impossible est REFUSÉE (422), jamais une panne (500).

Un 500 dit au front « réessaie » : la saisie repart en boucle, et le coach lit une
panne là où sa date n'existe pas. Vider un nom, lui, est un geste ordinaire.
"""

import pytest
from sqlalchemy import text

from tests.conftest import AUTH, client_de

COACH = "coach-1"


@pytest.fixture
def arbre(pg):
    pg.execute(text("INSERT INTO users (uid, email) VALUES ('coach-1','a@x.fr')"))
    pg.execute(text("INSERT INTO coaches (uid) VALUES ('coach-1')"))
    pg.execute(text("INSERT INTO athletes (id, legacy_id, coach_uid, first_name) VALUES "
                    "('11111111-1111-1111-1111-111111111111','a1','coach-1','A')"))
    pg.execute(text("INSERT INTO programs (id, coach_uid, athlete_id) VALUES "
                    "('p1','coach-1','11111111-1111-1111-1111-111111111111')"))
    ids = {}
    ids["macros"] = pg.execute(text("INSERT INTO training_macros (program_id, legacy_id, number, name) "
                                    "VALUES ('p1','m1',1,'PREPA') RETURNING id")).scalar()
    ids["blocks"] = pg.execute(text("INSERT INTO training_blocks (macro_id, legacy_id, number, name) "
                                    "VALUES (:m,'b1',1,'FORCE') RETURNING id"), {"m": ids["macros"]}).scalar()
    ids["weeks"] = pg.execute(text(
        "INSERT INTO training_weeks (block_id, legacy_id, number, name, start_date, end_date) "
        "VALUES (:b,'w1',1,'DELOAD','2026-09-07','2026-09-13') RETURNING id"), {"b": ids["blocks"]}).scalar()
    ids["sessions"] = pg.execute(text("INSERT INTO training_sessions (week_id, legacy_id, position, name) "
                                      "VALUES (:w,'s1',0,'Lundi') RETURNING id"), {"w": ids["weeks"]}).scalar()
    ids["exercises"] = pg.execute(text("INSERT INTO training_exercises (session_id, position, name, weight_locked) "
                                       "VALUES (:s,0,'SQUAT',true) RETURNING id"), {"s": ids["sessions"]}).scalar()
    return {"pg": pg, **{k: str(v) for k, v in ids.items()}}


def _patch(arbre, quoi, corps):
    return client_de(COACH).patch(f"/programs/p1/{quoi}/{arbre[quoi]}", headers=AUTH, json=corps)


@pytest.mark.parametrize("quoi", ["macros", "blocks", "weeks"])
@pytest.mark.parametrize("vide", ["", "  ", None])
def test_vider_un_nom_le_rend_ABSENT(arbre, quoi, vide):
    """MUTATION QUI ROUGIT : écrire `''` tel quel (500 sur la semaine, qui a un CHECK)."""
    assert _patch(arbre, quoi, {"name": vide}).status_code == 200
    table = {"macros": "training_macros", "blocks": "training_blocks", "weeks": "training_weeks"}[quoi]
    assert arbre["pg"].execute(text(f"SELECT name FROM {table}")).scalar() is None


@pytest.mark.parametrize("quoi, corps", [
    ("weeks", {"startDate": "2027-02-31"}),
    ("weeks", {"endDate": "9026-09-13"}),
    ("weeks", {"startDate": "2026-09-14", "endDate": "2026-09-07"}),
    ("weeks", {"endDate": "2026-09-01"}),
    ("weeks", {"hidden": None}),
    ("sessions", {"sessionDate": "2027-02-31"}),
    ("sessions", {"name": None}),
])
def test_une_valeur_impossible_est_un_422(arbre, quoi, corps):
    r = _patch(arbre, quoi, corps)
    assert r.status_code == 422, r.text


@pytest.mark.parametrize("corps, verrou", [({"weightLocked": None}, False), ({"mechano": 3.5}, True)])
def test_une_ligne_relue_puis_renvoyée_passe(arbre, corps, verrou):
    """`null` sur un drapeau vaut « non » ; un champ dérivé seul ne fait rien."""
    assert _patch(arbre, "exercises", corps).status_code == 200
    assert arbre["pg"].execute(text("SELECT weight_locked FROM training_exercises")).scalar() is verrou


def test_un_principe_sans_tier_est_refuse(arbre):
    r = client_de(COACH).put(f"/programs/p1/blocks/{arbre['blocks']}/base", headers=AUTH,
                             json={"base": {"principles": [{"name": "SQUAT", "sets": "3"}]}})
    assert r.status_code == 422, r.text

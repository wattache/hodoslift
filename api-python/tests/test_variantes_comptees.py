"""Les variantes qui comptent pour les records, réglées par structure (FRE-264)."""

import pytest
from sqlalchemy import text

from tests.conftest import AUTH


@pytest.fixture
def monde(pg):
    pg.execute(text("INSERT INTO users (uid, email, is_admin) VALUES "
                    "('william','w@x.fr',true), ('aubin','a@x.fr',false)"))
    pg.execute(text("INSERT INTO coaches (uid, structure) VALUES ('aubin','french-forge')"))
    return pg


def _bench(r):
    return next(m["variantes"] for m in r.json()["mouvements"] if m["mouvement"] == "BENCH PRESS")


def test_l_admin_lit_les_sept_mouvements_avec_la_regle_de_depart(auth_as, monde):
    r = auth_as(uid="william").get("/structures/french-forge/variantes-comptees", headers=AUTH)
    assert r.status_code == 200, r.text[:300]
    assert [m["mouvement"] for m in r.json()["mouvements"]] == [
        "MUSCLE UP", "PULL UP", "CHIN UP", "DIPS", "SQUAT", "BENCH PRESS", "DEADLIFT"]
    assert _bench(r) == ["COMP", "FREE", "FULL STIFF SLEEVES", "RAW"]


def test_l_admin_remplace_la_regle_d_un_mouvement_sans_toucher_les_autres(auth_as, monde):
    """MUTATION QUI ROUGIT : effacer toute la structure avant d'écrire — le
    squat perd ses variantes."""
    c = auth_as(uid="william")
    r = c.put("/structures/french-forge/variantes-comptees", headers=AUTH,
              json={"mouvements": [{"mouvement": "BENCH PRESS", "variantes": [" LARSEN ", "COMP", "COMP", ""]}]})
    assert r.status_code == 200, r.text[:300]
    assert _bench(r) == ["COMP", "LARSEN"]
    squat = next(m["variantes"] for m in r.json()["mouvements"] if m["mouvement"] == "SQUAT")
    assert "SOFT SLEEVES SQUAT" in squat
    autre = c.get("/structures/scappulift/variantes-comptees", headers=AUTH)
    assert "LARSEN" not in _bench(autre)


def test_un_coach_n_y_touche_pas(auth_as, monde):
    c = auth_as(uid="aubin")
    assert c.get("/structures/french-forge/variantes-comptees", headers=AUTH).status_code == 403
    assert c.put("/structures/french-forge/variantes-comptees", headers=AUTH,
                 json={"mouvements": []}).status_code == 403


def test_une_structure_inconnue_rend_404(auth_as, monde):
    r = auth_as(uid="william").get("/structures/nulle-part/variantes-comptees", headers=AUTH)
    assert r.status_code == 404 and r.json()["code"] == "structure_inconnue"


def test_un_mouvement_hors_des_sept_est_refuse(auth_as, monde):
    r = auth_as(uid="william").put("/structures/french-forge/variantes-comptees", headers=AUTH,
                                   json={"mouvements": [{"mouvement": "CURL", "variantes": []}]})
    assert r.status_code == 422


# --------------------------------------------------------------------------- #
# L'ADMIN D'UNE STRUCTURE (FRE-265)
# --------------------------------------------------------------------------- #

def test_l_admin_de_SA_structure_la_regle_et_pas_les_autres(auth_as, monde):
    """Aubin administre French Forge : il règle ses variantes, pas celles de
    SCAPPULIFT. MUTATION QUI ROUGIT : ne plus filtrer `admins_de_structure` sur
    la structure demandée — Aubin écrit chez SCAPPULIFT."""
    monde.execute(text("INSERT INTO admins_de_structure VALUES ('aubin', 'french-forge')"))
    c = auth_as(uid="aubin")
    corps = {"mouvements": [{"mouvement": "BENCH PRESS", "variantes": ["COMP", "LARSEN"]}]}
    assert c.get("/structures/french-forge/variantes-comptees", headers=AUTH).status_code == 200
    assert c.put("/structures/french-forge/variantes-comptees", headers=AUTH, json=corps).status_code == 200
    assert c.get("/structures/scappulift/variantes-comptees", headers=AUTH).status_code == 403
    assert c.put("/structures/scappulift/variantes-comptees", headers=AUTH, json=corps).status_code == 403


def test_l_admin_de_la_plateforme_donne_et_retire_le_role(auth_as, monde):
    """Le rôle se lit dans l'annuaire et dans `/users/me` — un rôle posé doit se
    lire, sinon l'admin ne peut pas vérifier ce qu'il a fait."""
    w = auth_as(uid="william")
    r = w.put("/users/aubin/admin-structure", headers=AUTH,
              json={"structure": "french-forge", "isAdmin": True})
    assert r.status_code == 200, r.text[:300]
    annuaire = {u["uid"]: u for u in w.get("/users", headers=AUTH).json()}
    assert annuaire["aubin"]["adminStructures"] == ["french-forge"]
    moi = auth_as(uid="aubin").get("/users/me", headers=AUTH).json()
    assert {s["slug"]: s["isAdmin"] for s in moi["structures"]}["french-forge"] is True
    # ⚠️ `auth_as` remplace l'identité de TOUS les clients : on reprend William.
    r = auth_as(uid="william").put("/users/aubin/admin-structure", headers=AUTH,
                                   json={"structure": "french-forge", "isAdmin": False})
    assert r.status_code == 200, r.text[:300]
    assert auth_as(uid="aubin").get("/structures/french-forge/variantes-comptees", headers=AUTH).status_code == 403


def test_seul_l_admin_de_la_plateforme_donne_le_role(auth_as, monde):
    """Un admin de structure ne se nomme pas lui-même, ni d'autres."""
    monde.execute(text("INSERT INTO admins_de_structure VALUES ('aubin', 'french-forge')"))
    r = auth_as(uid="aubin").put("/users/aubin/admin-structure", headers=AUTH,
                                 json={"structure": "scappulift", "isAdmin": True})
    assert r.status_code == 403

"""Le bloc du kiné qui attend sa semaine — contre un VRAI Postgres.

Le kiné ne crée pas de semaine. Sa semaine 1 est celle qui suit la semaine en
cours, découpée comme les semaines de l'athlète. Absente, son bloc est PRÉVU
(`blocs_kine_prevus`) et se pose dans la même écriture que celle qui la fait
exister — quel que soit le geste qui l'y amène.
"""
from __future__ import annotations

import pytest
from sqlalchemy import text

from tests.conftest import AUTH, client_de
from tests.test_natures_de_ligne import (
    _COACH, _KINE, _ecrire, _generer_par, _les_deux_trames, _lignes_de,
    _seances, _trame, _trame_du_kine,
)


def _prevus(monde) -> list[tuple]:
    return [(str(d),) for (d,) in monde["pg"].execute(text(
        "SELECT debut FROM blocs_kine_prevus WHERE program_id = 'p1'")).all()]


def _semaine_vide(monde, debut: str, fin: str, *, seance: bool = False) -> str:
    """Une semaine posée à la main par le coach, avec ou sans séance."""
    sessions = [{"name": "J1", "exercises": []}] if seance else []
    r = client_de(_COACH).post(f"/programs/p1/blocks/{monde['bloc']}/weeks", headers=AUTH,
                               json={"startDate": debut, "endDate": fin, "sessions": sessions})
    assert r.status_code == 201, r.text[:300]
    return r.json()["ids"]["week"]


def _prevoir(monde) -> None:
    """Le kiné génère sans semaine à venir : son bloc est prévu au lundi 07/09."""
    _les_deux_trames(monde)
    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert r.json() == {"plannedStart": "2026-09-07"}


def _kine_dans(monde, seance: str) -> list[str]:
    return [n for n, k, _ in _lignes_de(monde, seance) if k == "rehab"]


# --------------------------------------------------------------------------- #
# CHAQUE GESTE QUI FAIT EXISTER LA SEMAINE POSE LE BLOC
# --------------------------------------------------------------------------- #

def _par_macro(monde) -> None:
    r = client_de(_COACH).post("/programs/p1/macros", headers=AUTH, json={"block": {"base": _trame(), "week": {
        "startDate": "2026-09-07", "endDate": "2026-09-13", "sessions": [{"name": "J1", "exercises": []}]}}})
    assert r.status_code == 201, r.text[:300]


def _par_bloc(monde) -> None:
    macro = str(monde["pg"].execute(text("SELECT id FROM training_macros WHERE program_id = 'p1'")).scalar())
    r = client_de(_COACH).post(f"/programs/p1/macros/{macro}/blocks", headers=AUTH, json={"base": _trame(), "week": {
        "startDate": "2026-09-07", "endDate": "2026-09-13", "sessions": [{"name": "J1", "exercises": []}]}})
    assert r.status_code == 201, r.text[:300]


def _par_semaine(monde) -> None:
    _semaine_vide(monde, "2026-09-07", "2026-09-13", seance=True)


def _par_redatage(monde) -> None:
    semaine = _semaine_vide(monde, "2026-08-31", "2026-09-06", seance=True)
    r = client_de(_COACH).patch(f"/programs/p1/weeks/{semaine}", headers=AUTH,
                                json={"startDate": "2026-09-07", "endDate": "2026-09-13"})
    assert r.status_code == 200, r.text[:300]


def _par_contenu(monde) -> None:
    semaine = _semaine_vide(monde, "2026-09-07", "2026-09-13")
    r = client_de(_COACH).put(f"/programs/p1/weeks/{semaine}/content", headers=AUTH,
                              json={"sessions": [{"name": "J1", "exercises": []}]})
    assert r.status_code == 200, r.text[:300]


def _par_seance(monde) -> None:
    semaine = _semaine_vide(monde, "2026-09-07", "2026-09-13")
    r = client_de(_COACH).post(f"/programs/p1/weeks/{semaine}/sessions", headers=AUTH, json={"name": "J1"})
    assert r.status_code == 201, r.text[:300]


def _par_generation(monde) -> None:
    assert _generer_par(monde, _COACH).status_code == 201


def _par_annulation(monde) -> None:
    semaine = _semaine_vide(monde, "2026-08-31", "2026-09-06", seance=True)
    r = client_de(_COACH).delete(f"/programs/p1/weeks/{semaine}", headers=AUTH)
    assert r.status_code == 200, r.text[:300]
    geste = r.json()["annulation"]
    # Entre la suppression et son annulation, la semaine annulée est celle du 07/09.
    monde["pg"].execute(text(
        "UPDATE corbeille SET ligne = jsonb_set(jsonb_set(ligne, '{start_date}', '\"2026-09-07\"'), "
        "'{end_date}', '\"2026-09-13\"') WHERE geste = CAST(:g AS uuid) AND table_origine = 'training_weeks'"),
        {"g": geste})
    r = client_de(_COACH).post(f"/programs/p1/suppressions/{geste}/annulation", headers=AUTH)
    assert r.status_code == 200, r.text[:300]


@pytest.mark.parametrize("geste", [
    _par_generation, _par_macro, _par_bloc, _par_semaine, _par_redatage, _par_contenu, _par_seance,
    _par_annulation,
], ids=lambda f: f.__name__)
def test_chaque_geste_qui_fait_exister_la_semaine_pose_le_bloc_prevu(monde, geste):
    """La semaine du 07/09 naît par un geste du coach : le bloc du kiné s'y pose
    dans la même écriture, numéroté 1, et le bloc prévu disparaît.

    MUTATION QUI ROUGIT : `poser_le_bloc_kine_prevu` retiré de la route du geste."""
    _prevoir(monde)
    geste(monde)
    assert _prevus(monde) == []
    semaine, seance = monde["pg"].execute(text(
        "SELECT w.id, s.id FROM semaines_lues w JOIN training_sessions s ON s.week_id = w.id "
        "WHERE w.start_date = '2026-09-07' AND w.numero_kine = 1 AND s.name = 'J1'")).one()
    assert _kine_dans(monde, str(seance)) == ["LEG CURL"]


def test_une_semaine_sans_seance_attend_et_le_bloc_ne_saute_pas_a_la_suivante(monde):
    """La semaine du 07/09 existe sans séance : le kiné qui génère voit son bloc
    prévu, pas refusé. Le coach remplit d'abord la semaine du 14/09 : le bloc
    attend toujours la sienne.

    MUTATIONS QUI ROUGISSENT : `semaine_qui_recoit` sans l'exigence des séances
    (409 au kiné) ; la semaine vide écartée de la recherche (le bloc se pose au 14/09)."""
    _les_deux_trames(monde)
    _semaine_vide(monde, "2026-09-07", "2026-09-13")
    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert r.json() == {"plannedStart": "2026-09-07"}
    _semaine_vide(monde, "2026-09-14", "2026-09-20", seance=True)
    assert _prevus(monde) == [("2026-09-07",)]


def test_le_bloc_attend_les_jours_du_coach_puis_se_pose_avec_sa_trame(monde):
    """Le coach ouvre un bloc sans trame, avec une semaine au 07/09 : les lignes du
    kiné n'y auraient aucun jour, le bloc reste prévu. La trame du coach arrive :
    il se pose.

    MUTATIONS QUI ROUGISSENT : `semaine_qui_recoit` sans l'exigence des jours (le
    bloc démarre sans aucune ligne) ; `PUT /blocks/{b}/base` sans la pose."""
    _prevoir(monde)
    macro = str(monde["pg"].execute(text("SELECT id FROM training_macros WHERE program_id = 'p1'")).scalar())
    r = client_de(_COACH).post(f"/programs/p1/macros/{macro}/blocks", headers=AUTH, json={"week": {
        "startDate": "2026-09-07", "endDate": "2026-09-13", "sessions": [{"name": "J1", "exercises": []}]}})
    assert r.status_code == 201, r.text[:300]
    assert _prevus(monde) == [("2026-09-07",)]

    assert _ecrire({**monde, "bloc": r.json()["ids"]["block"]}, _COACH, _trame()).status_code == 200
    assert _prevus(monde) == []
    seance = str(monde["pg"].execute(text(
        "SELECT s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id "
        "WHERE w.block_id = CAST(:b AS uuid)"), {"b": r.json()["ids"]["block"]}).scalar())
    assert _kine_dans(monde, seance) == ["LEG CURL"]


def test_une_semaine_d_avant_la_date_ne_recoit_pas_le_bloc(monde):
    """Le coach ajoute une semaine qui commence AVANT la date prévue : rien ne s'y
    pose, le bloc attend la sienne.

    MUTATION QUI ROUGIT : `semaine_qui_recoit` sans la borne `start_date >= debut`."""
    _prevoir(monde)
    _semaine_vide(monde, "2026-08-31", "2026-09-06", seance=True)
    assert _prevus(monde) == [("2026-09-07",)]


# --------------------------------------------------------------------------- #
# LA DATE SUIT LE DÉCOUPAGE DE L'ATHLÈTE
# --------------------------------------------------------------------------- #

def test_la_semaine_visee_suit_les_semaines_de_l_athlete_pas_le_lundi(monde, jour):
    """Ses semaines vont du jeudi au mercredi, sur 8 jours pour la dernière : le
    kiné qui génère pendant elle vise le jeudi qui la suit, sur 8 jours aussi —
    pas le lundi.

    MUTATION QUI ROUGIT : `semaine_visee` qui rend le lundi suivant, 7 jours."""
    _les_deux_trames(monde)
    _semaine_vide(monde, "2026-09-03", "2026-09-10", seance=True)
    jour("2026-09-08")
    r = client_de(_KINE).post(f"/programs/p1/blocks/{monde['bloc']}/base/week-diff", headers=AUTH,
                              json={"base": _trame_du_kine(("LEG CURL", "J1")), "natures": ["rehab"]})
    assert r.status_code == 200, r.text[:300]
    assert r.json()["kineStart"] == {"startDate": "2026-09-11", "endDate": "2026-09-18", "weekExists": False}
    assert _generer_par(monde, _KINE).json() == {"plannedStart": "2026-09-11"}


def test_entre_deux_semaines_la_visee_est_la_prochaine_qui_commence(monde, jour):
    """Aucune semaine ne couvre aujourd'hui : la prochaine qui commence est la
    sienne, et ses lignes y vont tout de suite.

    MUTATION QUI ROUGIT : `semaine_visee` qui extrapole depuis la dernière semaine
    au lieu de prendre la prochaine existante."""
    _les_deux_trames(monde)
    _semaine_vide(monde, "2026-09-14", "2026-09-20", seance=True)
    _semaine_vide(monde, "2026-09-21", "2026-09-27", seance=True)
    jour("2026-09-09")
    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["startDate"], r.json()["kineNumber"]) == ("2026-09-14", 1)


# --------------------------------------------------------------------------- #
# GÉNÉRER À NOUVEAU REMPLACE, L'ATHLÈTE VOIT CE QUI VIENT
# --------------------------------------------------------------------------- #

def test_generer_a_nouveau_remplace_le_bloc_prevu(monde):
    """Un seul bloc prévu par programme : le second remplace le premier, sa trame
    comprise.

    MUTATION QUI ROUGIT : `prevoir` qui ignore le conflit au lieu de le remplacer
    (la trame posée reste la première)."""
    _prevoir(monde)
    assert _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1"))).status_code == 200
    assert _generer_par(monde, _KINE).json() == {"plannedStart": "2026-09-07"}
    assert _prevus(monde) == [("2026-09-07",)]
    _par_generation(monde)
    assert _kine_dans(monde, _seances(monde)["J1"]) == ["ROWING"]


def test_l_athlete_voit_le_bloc_qui_vient_et_le_staff_d_ailleurs_non(monde):
    """L'athlète lit ce que son kiné a prévu, ses seules lignes, à sa date. Un
    coach qui ne programme pas l'athlète n'y lit rien.

    MUTATIONS QUI ROUGISSENT : `apercu` qui rend la semaine entière (les lignes du
    coach y paraissent) ; la route ouverte à tout membre (200 pour l'autre coach)."""
    monde["pg"].execute(text(
        "INSERT INTO users (uid, email) VALUES ('athlete-1','x@x.fr'), ('coach-2','y@x.fr')"))
    monde["pg"].execute(text("INSERT INTO coaches (uid) VALUES ('coach-2')"))
    monde["pg"].execute(text(
        "UPDATE athletes SET user_uid = 'athlete-1' WHERE id = '11111111-1111-1111-1111-111111111111'"))
    assert client_de("athlete-1").get("/programs/p1/kine/planned-block", headers=AUTH).json() is None
    _prevoir(monde)

    r = client_de("athlete-1").get("/programs/p1/kine/planned-block", headers=AUTH)
    assert r.status_code == 200, r.text[:300]
    assert r.json()["startDate"] == "2026-09-07"
    assert [[l["name"] for l in s["exercises"]] for s in r.json()["week"]["sessions"]] == [["LEG CURL"]]
    assert client_de("coach-2").get("/programs/p1/kine/planned-block", headers=AUTH).status_code == 403


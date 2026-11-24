"""LES RÈGLES PAR SEMAINE D'UN PRINCIPE DE BASE (FRE-272).

Un coach pose, sur une ligne de trame, les séries d'une semaine donnée ou une
semaine allégée en pourcentage de la précédente. La génération de la semaine
suivante les relit dans la trame.
"""

import json
import re
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.entrainement.avancement_objectifs import bases_des_blocs
from app.entrainement.regles_par_semaine import A_LA_BARRE, charges_prevues
from app.entrainement.semaine_suivante import semaine_suivante
from tests.conftest import AUTH
from tests.test_semaine_suivante import _client, base_vide, bloc, ligne, monde, seance, semaine  # noqa: F401

_CAS = json.loads((Path(__file__).parent / "cas_regles_par_semaine.json").read_text())["cas"]


def _principe(**over):
    """Une ligne de TRAME, aux champs que l'éditeur envoie."""
    champs = {k: v for k, v in ligne(**over).items()
              if k not in {"id", "groupId", "repsDone", "weightDone", "restActual", "feltRPE",
                           "feltRPEBySet", "athleteFeedback", "link", "mechano"}}
    return {**champs, "tier": over.get("tier", 1)}


def _derouler(principe, semaines, disques, realise=None):
    """Les semaines 1 à `semaines`, chacune générée depuis la précédente.

    La S1 est la ligne de trame recopiée, comme la génération depuis la BASE la
    produit. `realise` : le réalisé à poser sur la semaine de ce numéro avant de
    générer la suivante."""
    base = base_vide(principles=[principe])
    s1 = ligne(**{k: v for k, v in principe.items() if k not in {"tier", "weekRules"}}, tier=1)
    weeks = [semaine([seance([s1])])]
    while len(weeks) < semaines:
        n = len(weeks)
        if realise and n in realise:
            weeks[-1]["sessions"][0]["exercises"][0].update(realise[n])
        suivante = semaine_suivante(bloc(weeks, base), disques)
        suivante["id"] = f"wk-{n + 1}"
        weeks.append(suivante)
    return [w["sessions"][0]["exercises"][0] for w in weeks]


# --------------------------------------------------------------------------- #
# LES CAS PARTAGÉS AVEC L'ÉDITEUR
# --------------------------------------------------------------------------- #

@pytest.mark.parametrize("cas", _CAS, ids=[c["nom"] for c in _CAS])
def test_la_generation_rend_les_semaines_que_l_editeur_projette(cas):
    """Le même fichier de cas est joué par la projection de l'éditeur
    (`regles-par-semaine.test.ts`) : une règle qui change d'un seul côté fait
    rougir l'un des deux."""
    lignes = _derouler(_principe(**cas["ligne"]), len(cas["attendu"]), cas["disques"])
    assert [[l["sets"], l["weight"]] for l in lignes] == cas["attendu"]


@pytest.mark.parametrize("cas", [c for c in _CAS if c["ligne"]["weight"].replace(".", "").isdigit()
                                 and c["ligne"]["increment"]], ids=lambda c: c["nom"])
def test_le_plan_d_objectif_prevoit_les_charges_de_la_generation(cas):
    """Le plan d'objectif (`avancement_objectifs`) projette les mêmes charges que
    la génération et l'éditeur, sur les cas à charge et incrément chiffrés : sans
    eux, l'objectif n'a pas de plan."""
    l = cas["ligne"]
    assert charges_prevues(l["name"], float(l["weight"]), float(l["increment"]), l["weekRules"],
                           len(cas["attendu"]), cas["disques"]) == [float(w) for _, w in cas["attendu"]]


def test_A_LA_BARRE_est_la_meme_liste_qu_au_front():
    """Deux définitions de « à la barre » : l'arrondi du serveur et l'avertissement
    d'incrément de l'éditeur. MUTATION QUI ROUGIT : ajouter un mouvement d'un seul
    côté."""
    disques_ts = (Path(__file__).parents[2] / "web/src/lib/disques.ts").read_text()
    liste = re.search(r"A_LA_BARRE = new Set\(\[([^\]]*)\]\)", disques_ts)
    assert liste, "A_LA_BARRE introuvable dans disques.ts"
    assert set(re.findall(r"'([^']+)'", liste.group(1))) == A_LA_BARRE


# --------------------------------------------------------------------------- #
# CE QUE LE TICKET PROMET
# --------------------------------------------------------------------------- #

_SQUAT = dict(name="SQUAT", sets="2", reps="3", weight="100", increment="5", incrementUnit="kg")


def test_S2_porte_les_series_de_sa_regle_ET_l_increment():
    """« S2 : 3×3 + incrément ». MUTATION QUI ROUGIT : ne pas appliquer les séries
    de la règle — S2 reste en 2×3."""
    lignes = _derouler(_principe(**_SQUAT, weekRules=[{"week": 2, "sets": 3}]), 2, [1.25])
    assert (lignes[1]["sets"], lignes[1]["weight"]) == ("3", "105")


def test_la_semaine_allegee_part_du_FAIT():
    """S3 prescrite à 110, faite à 105 : 70 % de 105 = 73,5, arrondi à 72,5 à la
    barre. MUTATION QUI ROUGIT : partir du prescrit — 77,5."""
    principe = _principe(**_SQUAT, weekRules=[{"week": 2, "sets": 3}, {"week": 4, "loadPercent": 70}])
    lignes = _derouler(principe, 4, [1.25, 2.5], realise={3: {"weightDone": "105"}})
    assert (lignes[3]["sets"], lignes[3]["weight"]) == ("3", "72.5")


def test_la_regle_de_S4_se_retrouve_apres_un_changement_de_series():
    """⚠️ L'APPARIEMENT NE SE PROUVE PAS SUR S3 : la ligne de semaine porte son
    incrément recopié, S3 monte de 5 kg avec ou sans appariement. Il se prouve sur
    S4, dont la règle n'existe que dans la trame, après un passage de 2×3 à 3×3.
    MUTATION QUI ROUGIT : comparer la ligne à la trame NON projetée — S4 à 115."""
    principe = _principe(**_SQUAT, weekRules=[{"week": 2, "sets": 3}, {"week": 4, "loadPercent": 70}])
    lignes = _derouler(principe, 4, [1.25, 2.5])
    assert lignes[3]["weight"] == "77.5"


def test_trois_DEADLIFT_ne_se_confondent_pas():
    """Trois lignes DEADLIFT de tier 1, distinguées par séries×reps : seule la 2×3
    porte la semaine allégée. MUTATION QUI ROUGIT : apparier sans séries ni reps
    (l'identité de `ecart_semaine.cle`)."""
    base = base_vide(principles=[
        _principe(name="DEADLIFT", sets="2", reps="3", weight="150", increment="5",
                  weekRules=[{"week": 2, "loadPercent": 70}]),
        _principe(name="DEADLIFT", sets="1", reps="4", weight="140", increment="5"),
        _principe(name="DEADLIFT", sets="1", reps="5", weight="130", increment="5"),
    ])
    s1 = [ligne(name="DEADLIFT", sets=s, reps=r, weight=w, increment="5", tier=1)
          for s, r, w in (("2", "3", "150"), ("1", "4", "140"), ("1", "5", "130"))]
    s2 = semaine_suivante(bloc([semaine([seance(s1)])], base), [1.25])
    assert [l["weight"] for l in s2["sessions"][0]["exercises"]] == ["105", "145", "135"]


def test_une_regle_ne_se_copie_pas_sur_la_semaine():
    """La règle vit dans la trame : la ligne de semaine n'en porte pas (FRE-150)."""
    lignes = _derouler(_principe(**_SQUAT, weekRules=[{"week": 2, "sets": 3}]), 2, [])
    assert "weekRules" not in lignes[1]


def test_le_redacteur_n_efface_pas_une_regle():
    """« Décrire la trame » ne sait pas poser de règle, et rend la trame entière :
    une ligne qu'il ne touche pas garde les siennes. MUTATION QUI ROUGIT : rendre
    la ligne sans `weekRules` dans `_ligne_au_contrat`."""
    from app.entrainement.operations_de_trame import Brouillon
    from app.entrainement.redacteur import base_au_contrat
    regles = [{"week": 4, "loadPercent": 70}]
    brouillon = Brouillon(base_vide(principles=[_principe(**_SQUAT, weekRules=regles)]))
    brouillon.modifier_ligne("P0", {"rest": "180"})
    assert base_au_contrat(brouillon.base)["principles"][0]["weekRules"] == regles


# --------------------------------------------------------------------------- #
# L'ÉCRITURE ET LA ROUTE
# --------------------------------------------------------------------------- #

def _poser(monde, principe):
    return _client().put(f"/programs/p1/blocks/{monde['bloc']}/base", headers=AUTH, json={
        "base": {"s1StartDate": "2026-03-02", "s1EndDate": "2026-03-08", "principles": [principe]}})


def _regles_en_base(monde):
    return [tuple(r) for r in monde["pg"].execute(text(
        "SELECT r.semaine, r.series, r.pourcentage FROM regles_de_principe r "
        "JOIN training_base_principles l ON l.id = r.principe_id "
        "WHERE l.block_id = CAST(:b AS uuid) ORDER BY r.semaine"), {"b": monde["bloc"]})]


def _principes_lus(monde, bloc=None):
    lue = _client().get("/programs/p1/training", headers=AUTH).json()
    return [p for m in lue["macros"] for b in m["blocks"] if b["id"] == (bloc or monde["bloc"])
            for p in b["base"]["principles"]]


def test_sans_regle_rien_n_est_ecrit_et_la_lecture_rend_une_liste(monde):
    r = _poser(monde, {"name": "SQUAT", "tier": 1, "weekRules": []})
    assert r.status_code == 200, r.text[:300]
    assert _regles_en_base(monde) == []
    assert _principes_lus(monde)[0]["weekRules"] == []


def test_les_regles_s_ecrivent_une_ligne_par_semaine_et_se_relisent(monde):
    regles = [{"week": 4, "loadPercent": 70}, {"week": 2, "sets": 3}]
    assert _poser(monde, {"name": "SQUAT", "tier": 1, "weekRules": regles}).status_code == 200
    assert _regles_en_base(monde) == [(2, 3, None), (4, None, 70)]
    assert _principes_lus(monde)[0]["weekRules"] == [{"week": 2, "sets": 3, "loadPercent": None},
                                                     {"week": 4, "sets": None, "loadPercent": 70}]


def test_reecrire_la_trame_ne_laisse_pas_d_anciennes_regles(monde):
    """La trame se remplace en entier : les règles partent avec leur principe.
    MUTATION QUI ROUGIT : `ON DELETE CASCADE` retiré — la suppression lève."""
    _poser(monde, {"name": "SQUAT", "tier": 1, "weekRules": [{"week": 2, "sets": 3}]})
    assert _poser(monde, {"name": "SQUAT", "tier": 1, "weekRules": [{"week": 3, "loadPercent": 80}]}).status_code == 200
    assert _regles_en_base(monde) == [(3, None, 80)]


def test_dupliquer_un_bloc_garde_ses_regles(monde):
    """Le front duplique un bloc en renvoyant la trame lue (`POST …/blocks`)."""
    regles = [{"week": 2, "sets": 3}, {"week": 4, "loadPercent": 70}]
    _poser(monde, {"name": "SQUAT", "tier": 1, "weekRules": regles})
    macro = str(monde["pg"].execute(text("SELECT macro_id FROM training_blocks WHERE id = CAST(:b AS uuid)"),
                                    {"b": monde["bloc"]}).scalar())
    lue = [b for m in _client().get("/programs/p1/training", headers=AUTH).json()["macros"]
           for b in m["blocks"] if b["id"] == monde["bloc"]][0]["base"]
    r = _client().post(f"/programs/p1/macros/{macro}/blocks", headers=AUTH, json={"name": "Copie", "base": lue})
    assert r.status_code in (200, 201), r.text[:300]
    assert _principes_lus(monde, r.json()["ids"]["block"])[0]["weekRules"] == [
        {"week": 2, "sets": 3, "loadPercent": None}, {"week": 4, "sets": None, "loadPercent": 70}]


@pytest.mark.parametrize("valeurs", [
    {"semaine": 1, "series": 3, "pourcentage": None},
    {"semaine": 3, "series": None, "pourcentage": None},
    {"semaine": 3, "series": None, "pourcentage": 120},
    {"semaine": 3, "series": 0, "pourcentage": None},
], ids=["semaine 1", "règle vide", "plus de 100 %", "zéro série"])
def test_la_base_refuse_seule_une_regle_invalide(monde, valeurs):
    """La forme est gardée par Postgres, pas seulement par brokkr : une écriture
    à la main ne la contourne pas. MUTATION QUI ROUGIT : le CHECK retiré du schéma."""
    _poser(monde, {"name": "SQUAT", "tier": 1})
    principe = monde["pg"].execute(text(
        "SELECT id FROM training_base_principles WHERE block_id = CAST(:b AS uuid)"), {"b": monde["bloc"]}).scalar()
    with pytest.raises(IntegrityError), monde["pg"].begin_nested():
        monde["pg"].execute(text(
            "INSERT INTO regles_de_principe (principe_id, semaine, series, pourcentage) "
            "VALUES (:p, :semaine, :series, :pourcentage)"), {"p": principe, **valeurs})


def test_la_base_refuse_deux_regles_la_meme_semaine(monde):
    _poser(monde, {"name": "SQUAT", "tier": 1, "weekRules": [{"week": 2, "sets": 3}]})
    principe = monde["pg"].execute(text(
        "SELECT id FROM training_base_principles WHERE block_id = CAST(:b AS uuid)"), {"b": monde["bloc"]}).scalar()
    with pytest.raises(IntegrityError), monde["pg"].begin_nested():
        monde["pg"].execute(text(
            "INSERT INTO regles_de_principe (principe_id, semaine, pourcentage) VALUES (:p, 2, 70)"),
            {"p": principe})


@pytest.mark.parametrize("regles", [
    [{"week": 1, "sets": 3}],
    [{"week": 2, "sets": 3}, {"week": 2, "loadPercent": 70}],
    [{"week": 3}],
    [{"week": 3, "loadPercent": 120}],
], ids=["semaine 1", "semaine en double", "règle vide", "plus de 100 %"])
def test_une_regle_invalide_est_refusee_et_rien_n_est_ecrit(monde, regles):
    r = _poser(monde, {"name": "SQUAT", "tier": 1, "weekRules": regles})
    assert r.status_code == 422, r.text[:300]
    assert monde["pg"].execute(text(
        "SELECT count(*) FROM training_base_principles WHERE block_id = CAST(:b AS uuid)"),
        {"b": monde["bloc"]}).scalar() == 0


def test_la_route_arrondit_avec_les_disques_de_l_athlete(monde):
    """La S1 du décor : SQUAT à 100. 73 % = 73, juste au pas de 1 kg à la barre
    (disque de 0,5, compté double). MUTATION QUI ROUGIT : ne pas transmettre les
    disques de l'athlète — le pas par défaut donne 72,5."""
    monde["pg"].execute(text("UPDATE athletes SET disques_techniques = '{0.5}'"))
    assert _poser(monde, {"name": "SQUAT", "tier": 1, "increment": "4",
                          "weekRules": [{"week": 2, "loadPercent": 73}]}).status_code == 200
    r = _client().post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH)
    assert r.status_code == 201, r.text[:300]
    assert r.json()["sessions"][0]["exercises"][0]["weight"] == "73"


def test_le_plan_d_objectif_lit_les_exceptions_et_les_disques(monde):
    """MUTATION QUI ROUGIT : `_BASES` sans les exceptions — le plan redevient
    linéaire sans erreur."""
    monde["pg"].execute(text("UPDATE athletes SET disques_techniques = '{0.5}'"))
    _poser(monde, {"name": "SQUAT", "tier": 1, "weight": "100", "increment": "5",
                   "weekRules": [{"week": 2, "sets": 3}, {"week": 4, "loadPercent": 70}]})
    [principe] = bases_des_blocs(monde["pg"], block_id=monde["bloc"])[monde["bloc"]]
    assert principe["regles"] == [{"week": 4, "loadPercent": 70}]
    assert [float(d) for d in principe["disques"]] == [0.5]

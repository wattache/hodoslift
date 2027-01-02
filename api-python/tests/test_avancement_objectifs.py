"""Où en est l'athlète sur un objectif de bloc (FRE-254) — la règle, sans base."""
import pytest
from sqlalchemy import text

from app.entrainement.avancement_objectifs import avancement, lignes_realisees


@pytest.fixture
def monde_seance(pg):
    """Un programme `p1` avec UNE séance vide."""
    pg.execute(text("INSERT INTO users (uid, email) VALUES ('coach-1','c@x.fr')"))
    pg.execute(text("INSERT INTO coaches (uid) VALUES ('coach-1')"))
    athlete = pg.execute(text("INSERT INTO athletes (coach_uid, first_name) VALUES ('coach-1','A') RETURNING id")).scalar()
    pg.execute(text("INSERT INTO programs (id, coach_uid, athlete_id) VALUES ('p1','coach-1',:a)"), {"a": athlete})
    macro = pg.execute(text("INSERT INTO training_macros (program_id, legacy_id, number) "
                            "VALUES ('p1','m1',1) RETURNING id")).scalar()
    bloc = pg.execute(text("INSERT INTO training_blocks (macro_id, legacy_id, number) "
                           "VALUES (:m,'b1',1) RETURNING id"), {"m": macro}).scalar()
    semaine = pg.execute(text("INSERT INTO training_weeks (block_id, legacy_id, number) "
                              "VALUES (:b,'w1',1) RETURNING id"), {"b": bloc}).scalar()
    pg.execute(text("INSERT INTO training_sessions (week_id, legacy_id, position, name) "
                    "VALUES (:w,'s1',0,'Lundi')"), {"w": semaine})
    return pg


def ligne(semaine, charge, name="SQUAT", tier=1, variant=None, format=None, tempo=None):
    return {"semaine": semaine, "charge": charge, "name": name, "tier": tier,
            "variant": variant or [], "format": format, "tempo": tempo}


def objectif(**k):
    base = {"exercise": "SQUAT", "variant": "", "format": "", "tempo": "", "sets": "4", "reps": "4",
            "weight_min": "90", "weight_max": "", "atteint_le": None, "source": "principe", "tier": 1}
    return {**base, **k}


def test_en_route_depuis_la_premiere_semaine_mesuree():
    """La jauge part d'un pas sous S1, pas de zéro : 80 → 90 en 4 semaines, c'est
    3 pas de 3,33 ; S1 réussie en vaut un, 85 en ajoute 1,5 → 0,625.
    MUTATIONS QUI ROUGISSENT : une jauge depuis zéro (0,94) ; depuis S1 (0,5)."""
    a = avancement(objectif(), [ligne(1, 80), ligne(2, 85), ligne(3, 82.5)])
    a.pop("semaines")
    assert a == {"etat": "en_route", "fait": 85.0, "semaine": 2, "depart": 80.0, "reste": 5.0, "jauge": 0.625}


def test_la_semaine_1_compte_dans_la_jauge():
    """William, 14/11 : « réussir la semaine 1 ça compte ». Plan 5 → 12,5 en
    4 semaines, S3 à 10 faite : 3/4. S1 seule : 1/4, pas zéro. Sur 6 semaines
    prévues, S1 seule vaut 1/6. MUTATION QUI ROUGIT : ignorer `semaines_prevues`."""
    o = objectif(weight_min="12,5")
    plan = [base(weight="5", increment="2,5")]
    assert avancement(o, [ligne(1, 5), ligne(2, 7.5), ligne(3, 10)], plan)["jauge"] == 0.75
    assert avancement(o, [ligne(1, 5)], plan)["jauge"] == 0.25
    six = [base(weight="5", increment="1,5", semaines=6)]
    assert avancement(o, [ligne(1, 5)], six)["jauge"] == round(1 / 6, 3)


def test_seul_le_principe_de_l_objectif_compte_son_tier_et_sa_forme():
    """Mouvement, variantes, format, tempo, TIER : un squat tier 2 ou en tempo 310
    n'est pas le principe de l'objectif. Séries et reps n'y entrent pas : elles
    progressent. MUTATIONS QUI ROUGISSENT : ignorer le tier ; ignorer le tempo."""
    lignes = [ligne(1, 80), ligne(2, 100, tier=2), ligne(2, 95, tempo="310"), ligne(3, 87.5)]
    assert avancement(objectif(), lignes)["fait"] == 87.5


def test_un_renfo_n_a_pas_de_tier():
    o = objectif(exercise="HIP THRUST", source="renfo", tier=None, weight_min="120")
    lignes = [ligne(1, 100, "HIP THRUST", tier=None), ligne(1, 140, "HIP THRUST", tier=1)]
    assert avancement(o, lignes)["fait"] == 100.0


def test_une_fourchette_se_rejoint_par_sa_borne_basse():
    o = objectif(exercise="CHIN UP", weight_min="1,25", weight_max="2,5")
    assert avancement(o, [ligne(1, 1.25, "CHIN UP")])["etat"] == "dans_la_cible"
    assert avancement(o, [ligne(1, 0, "CHIN UP")])["etat"] == "en_route"


def test_rien_n_est_invente():
    """Non lié : sans ligne. Lié sans série faite : sans mesure. Sans charge
    visée : sans cible. La coche prime sur tout."""
    assert avancement(objectif(source=None, tier=None), [ligne(1, 85)])["etat"] == "sans_ligne"
    assert avancement(objectif(), []) == {"etat": "sans_mesure", "fait": None, "semaine": None,
                                         "depart": None, "reste": None, "jauge": None, "semaines": []}
    assert avancement(objectif(weight_min="", weight_max=""), [ligne(1, 80)])["etat"] == "sans_cible"
    assert avancement(objectif(atteint_le="2026-10-18"), [])["etat"] == "atteint"


def base(weight="62,5", increment="2,5", unite="kg", semaines=None, **k):
    """Une ligne de BASE telle que `bases_des_blocs` la rend."""
    return {"source": "principe", "tier": 1, "name": "SQUAT", "variant": [], "format": None, "tempo": None,
            "weight": weight, "increment": increment, "increment_unit": unite, "semaines_prevues": semaines, **k}


def test_chaque_semaine_a_son_prevu_et_son_fait():
    """FRE-267 : le plan vient de la ligne de BASE (départ + rang × incrément, sur
    les semaines prévues), le fait est la meilleure charge comparable de la
    semaine. MUTATION QUI ROUGIT : prendre la PREMIÈRE ligne de la semaine."""
    lignes = [ligne(1, 62.5), ligne(2, 60), ligne(2, 65), ligne(2, 100, tier=2)]
    assert avancement(objectif(weight_min="70"), lignes, [base()])["semaines"] == [
        {"semaine": 1, "prevu": 62.5, "fait": 62.5},
        {"semaine": 2, "prevu": 65.0, "fait": 65.0},
        {"semaine": 3, "prevu": 67.5, "fait": None},
        {"semaine": 4, "prevu": 70.0, "fait": None},
    ]


def test_le_plan_s_affiche_avant_la_premiere_seance():
    """Rien de joué : les quatre cases du plan sont déjà là — c'est la raison
    d'être de l'affichage. MUTATION QUI ROUGIT : ignorer `semaines_prevues`."""
    s = avancement(objectif(), [], [base(semaines=6)])["semaines"]
    assert [x["prevu"] for x in s] == [62.5, 65.0, 67.5, 70.0, 72.5, 75.0]
    assert all(x["fait"] is None for x in s)


def test_sans_exception_le_plan_est_celui_d_avant():
    """FRE-272 ne change rien aux trames sans exception, même à l'incrément à
    trois décimales qu'une trame de production porte (3,755). MUTATION QUI
    ROUGIT : compter l'incrément de proche en proche."""
    s = avancement(objectif(), [], [base(weight="72,5", increment="3,755", semaines=8)])
    assert [x["prevu"] for x in s["semaines"]] == [round(72.5 + i * 3.755, 2) for i in range(8)]


def test_le_plan_suit_les_exceptions_de_la_trame():
    """FRE-272 : une S4 à 70 % de la S3 est prévue allégée, arrondie au disque de
    l'athlète (1,25 doublé à la barre). MUTATION QUI ROUGIT : le plan linéaire —
    S4 prévue à 70, l'athlète « en retard » sur sa semaine allégée."""
    s = avancement(objectif(), [], [base(regles=[{"week": 4, "loadPercent": 70}], disques=[1.25, 2.5])])
    assert [x["prevu"] for x in s["semaines"]] == [62.5, 65.0, 67.5, 47.5]


def test_pas_de_plan_sans_la_ligne_ou_hors_des_kilos():
    """L'objectif d'une autre ligne, un incrément en reps, une ligne sans
    incrément, un objectif libre : aucun plan. MUTATION QUI ROUGIT : apparier
    sur le seul nom."""
    assert avancement(objectif(), [], [base(tier=2)])["semaines"] == []
    assert avancement(objectif(), [], [base(unite="reps")])["semaines"] == []
    assert avancement(objectif(), [], [base(increment=None)])["semaines"] == []
    assert avancement(objectif(source=None, tier=None), [], [base()])["semaines"] == []


def test_une_semaine_jouee_au_dela_du_plan_reste_visible():
    s = avancement(objectif(), [ligne(5, 75)], [base()])["semaines"]
    assert s[-1] == {"semaine": 5, "prevu": None, "fait": 75.0}


# --------------------------------------------------------------------------- #
# La charge FAITE se lit par série tenue
# --------------------------------------------------------------------------- #

def _faites(pg, **colonnes):
    pg.execute(text("DELETE FROM training_exercises"))
    seance = pg.execute(text("SELECT id FROM training_sessions LIMIT 1")).scalar()
    champs = {"name": "SQUAT", "sets": "3", "reps": "5", "weight": "100", "tier": 1, "felt_rpe": "8", **colonnes}
    pg.execute(text(f"INSERT INTO training_exercises (session_id, position, {', '.join(champs)}) "
                    f"VALUES (:s, 0, {', '.join(':' + c for c in champs)})"), {"s": seance, **champs})
    return [float(l["charge"]) for lignes in lignes_realisees(pg, program_id="p1").values() for l in lignes]


def test_la_charge_faite_est_celle_de_la_série_tenue_la_plus_lourde(monde_seance):
    """MUTATIONS QUI ROUGISSENT : la moyenne (140) ; la série échouée (150)."""
    assert _faites(monde_seance, weight_done="140", weight_done_by_set=["130", "140", "150"]) == [150.0]
    assert _faites(monde_seance, weight_done="140", weight_done_by_set=["130", "140", "150"],
                   felt_rpe="FAIL", felt_rpe_by_set=["8", "9", "FAIL"]) == [140.0]


def test_une_série_AJOUTÉE_plus_lourde_atteint_l_objectif(monde_seance):
    """MUTATION QUI ROUGIT : ne lire que les séries prescrites (`x.sets`)."""
    assert _faites(monde_seance, series_faites=4, weight_done="135",
                   weight_done_by_set=["130", "130", "130", "150"]) == [150.0]


def test_un_échec_n_atteint_pas_un_objectif(monde_seance):
    assert _faites(monde_seance, felt_rpe="FAIL") == []
    assert _faites(monde_seance, felt_rpe="FAIL", felt_rpe_by_set=["FAIL"]) == []




def test_un_objectif_posé_sur_une_ligne_du_kiné_avance_avec_elle(monde_seance):
    """L'objectif se mesure sur la nature de SA ligne de trame.
    MUTATION QUI ROUGIT : n'admettre que l'entraînement (`sans_mesure`)."""
    def etat(nature_faite, nature_trame):
        _faites(monde_seance, kind=nature_faite)
        [lignes] = lignes_realisees(monde_seance, program_id="p1").values()
        return avancement(objectif(exercise="SQUAT", variant=None, format=None, tempo=None, weight_min="120"),
                          lignes, [base(name="SQUAT", variant=[], format=None, tempo=None, kind=nature_trame)])
    assert etat("rehab", "rehab")["fait"] == 100.0
    assert etat("rehab", "training")["etat"] == "sans_mesure"
    assert etat("training", "rehab")["etat"] == "sans_mesure"

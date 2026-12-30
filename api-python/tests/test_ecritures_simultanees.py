"""Deux écritures simultanées d'un même programme passent l'une APRÈS l'autre.

Le verrou commun (`app/entrainement/ecriture.py`) met à la file la structure, les
lignes, la trame et l'annulation. Sans lui, chaque règle lue avant d'écrire — le
dernier bloc d'un macro, la semaine déjà remplie, le prochain numéro, la version
des objectifs — se décide sur un état que l'autre est en train de changer.

⚠️ DE VRAIES CONNEXIONS, par HTTP : ce fichier ne passe pas par `pg`. Il sème son
décor sous des identifiants à lui, et le retire en sortant.
"""

import ast
import pathlib
import threading
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

import app.socle.db as db_mod
from app.main import app
from app.socle.auth import verify_token

_ATHLETE = "dddddddd-1111-1111-1111-111111111111"
_MOUVEMENT = "ECRITURE SIMULTANEE"
_P = "/programs/p-si"
_TRAME = {
    "daySplit": [{"day": "J1", "tiers": {_MOUVEMENT: 1}}, {"day": "J2", "tiers": {}}],
    "selectedPrincipaux": [_MOUVEMENT], "s1StartDate": "2027-02-01", "s1EndDate": "2027-02-07",
    "principles": [{"name": _MOUVEMENT, "tier": 1, "sets": "5", "reps": "5", "weight": "100"}],
    "accessories": [{"name": _MOUVEMENT, "day": "J2", "sets": "3", "reps": "12"}],
}


@pytest.fixture
def salle(pg_engine, monkeypatch):
    """Un coach, son athlète et un programme vide, committés ; rend le client HTTP."""
    monkeypatch.setattr(db_mod, "get_engine", lambda: pg_engine)
    app.dependency_overrides[verify_token] = lambda: {"uid": "coach-si"}
    with pg_engine.begin() as conn:
        conn.execute(text("INSERT INTO users (uid, email) VALUES ('coach-si', 'si@x.fr')"))
        conn.execute(text("INSERT INTO coaches (uid) VALUES ('coach-si')"))
        conn.execute(text("INSERT INTO athletes (id, coach_uid, first_name, legacy_id) "
                          "VALUES (CAST(:a AS uuid), 'coach-si', 'A', 'a-si')"), {"a": _ATHLETE})
        conn.execute(text("INSERT INTO programs (id, coach_uid, athlete_id) "
                          "VALUES ('p-si', 'coach-si', CAST(:a AS uuid))"), {"a": _ATHLETE})
        conn.execute(text("INSERT INTO library_entries (category, name) VALUES ('exercices', :n)"),
                     {"n": _MOUVEMENT})
    try:
        yield TestClient(app, raise_server_exceptions=False)
    finally:
        with pg_engine.begin() as conn:
            conn.execute(text("DELETE FROM programs WHERE id = 'p-si'"))
            conn.execute(text("DELETE FROM athletes WHERE id = CAST(:a AS uuid)"), {"a": _ATHLETE})
            conn.execute(text("DELETE FROM coaches WHERE uid = 'coach-si'"))
            conn.execute(text("DELETE FROM users WHERE uid = 'coach-si'"))
            conn.execute(text("DELETE FROM library_entries WHERE name = :n"), {"n": _MOUVEMENT})


def _ensemble(*gestes) -> list:
    """Lance les gestes au même instant, chacun dans son fil ; rend leurs réponses."""
    depart, rendus = threading.Barrier(len(gestes)), [None] * len(gestes)

    def jouer(rang, geste):
        depart.wait()
        rendus[rang] = geste()

    fils = [threading.Thread(target=jouer, args=c) for c in enumerate(gestes)]
    for fil in fils:
        fil.start()
    for fil in fils:
        fil.join(30)
    return rendus


def _bloc(client) -> tuple[str, str]:
    ids = client.post(f"{_P}/macros", json={"name": "M"}).json()["ids"]
    return ids["macro"], ids["block"]


def _valeurs(engine, sql: str, **p) -> list:
    with engine.connect() as conn:
        return list(conn.execute(text(sql), p).scalars())


def test_deux_generations_ne_font_qu_une_semaine(salle, pg_engine):
    """MUTATION QUI ROUGIT : `tenir_le_programme` vidée (deux semaines identiques)."""
    _, bloc = _bloc(salle)
    assert salle.put(f"{_P}/blocks/{bloc}/base", json={"base": _TRAME}).status_code == 200
    codes = sorted(r.status_code for r in _ensemble(
        *[lambda: salle.post(f"{_P}/blocks/{bloc}/generate-week")] * 2))
    assert codes == [201, 409]
    assert _valeurs(pg_engine, "SELECT number FROM training_weeks WHERE block_id = CAST(:b AS uuid)",
                    b=bloc) == [1]


def test_deux_semaines_suivantes_depuis_la_meme_n_en_font_qu_une(salle, pg_engine):
    """`apresSemaine` : l'écran dit derrière quelle semaine il prolonge."""
    _, bloc = _bloc(salle)
    salle.put(f"{_P}/blocks/{bloc}/base", json={"base": _TRAME})
    premiere = salle.post(f"{_P}/blocks/{bloc}/generate-week").json()["id"]
    reponses = _ensemble(*[lambda: salle.post(f"{_P}/blocks/{bloc}/next-week",
                                              json={"apresSemaine": premiere})] * 2)
    assert sorted(r.status_code for r in reponses) == [201, 409]
    assert [r.json()["code"] for r in reponses if r.status_code == 409] == ["semaine_suivante_existe"]
    assert _valeurs(pg_engine, "SELECT number FROM training_weeks WHERE block_id = CAST(:b AS uuid) "
                    "ORDER BY number", b=bloc) == [1, 2]


def test_deux_creations_prennent_chacune_leur_numero(salle, pg_engine):
    _, bloc = _bloc(salle)
    codes = [r.status_code for r in _ensemble(
        *[lambda: salle.post(f"{_P}/blocks/{bloc}/weeks", json={"sessions": []})] * 3)]
    assert codes == [201, 201, 201]
    assert _valeurs(pg_engine, "SELECT number FROM training_weeks WHERE block_id = CAST(:b AS uuid) "
                    "ORDER BY number", b=bloc) == [1, 2, 3]


def test_supprimer_deux_blocs_a_la_fois_en_garde_un(salle, pg_engine):
    macro, bloc = _bloc(salle)
    autre = salle.post(f"{_P}/macros/{macro}/blocks", json={"name": "B"}).json()["ids"]["block"]
    codes = sorted(r.status_code for r in _ensemble(
        lambda: salle.delete(f"{_P}/blocks/{bloc}"), lambda: salle.delete(f"{_P}/blocks/{autre}")))
    assert codes == [200, 409]
    assert _valeurs(pg_engine, "SELECT number FROM training_blocks WHERE macro_id = CAST(:m AS uuid)",
                    m=macro) == [1]


def test_deux_seances_ajoutees_a_la_fois_existent_toutes_les_deux(salle, pg_engine):
    _, bloc = _bloc(salle)
    salle.put(f"{_P}/blocks/{bloc}/base", json={"base": _TRAME})
    semaine = salle.post(f"{_P}/blocks/{bloc}/generate-week").json()["id"]
    codes = [r.status_code for r in _ensemble(
        *[lambda n=n: salle.post(f"{_P}/weeks/{semaine}/sessions", json={"name": n}) for n in "XYZ"])]
    assert codes == [201, 201, 201]
    assert _valeurs(pg_engine, "SELECT position FROM training_sessions WHERE week_id = CAST(:w AS uuid) "
                    "ORDER BY position", w=semaine) == [0, 1, 2, 3, 4]


def test_deux_ecritures_des_objectifs_du_bloc_la_seconde_est_perimee(salle):
    _, bloc = _bloc(salle)
    version = salle.get(f"{_P}/structure").json()["macros"][0]["blocks"][0]["objectivesVersion"]
    codes = sorted(r.status_code for r in _ensemble(*[
        lambda n=n: salle.put(f"{_P}/blocks/{bloc}/objectives", json={
            "objectives": [{"exercise": _MOUVEMENT, "sets": n}], "version": version}) for n in "12"]))
    assert codes == [200, 409]


def test_deux_ecritures_des_objectifs_de_l_athlete_la_seconde_est_perimee(salle, pg_engine):
    """MUTATION QUI ROUGIT : `FOR NO KEY UPDATE` retiré de `_TENIR_L_ATHLETE_SQL`
    (deux 200, et un objectif perdu)."""
    chemin = "/athletes/a-si/goals"
    version = salle.get(chemin).json()["version"]
    # La fiche tenue de l'extérieur : les deux écritures sont en route ensemble.
    with pg_engine.connect() as dehors:
        dehors.execute(text("SELECT 1 FROM athletes WHERE id = CAST(:a AS uuid) FOR UPDATE"), {"a": _ATHLETE})
        minuteur = threading.Timer(0.4, dehors.rollback)
        minuteur.start()
        codes = sorted(r.status_code for r in _ensemble(*[
            lambda n=n: salle.put(chemin, json={"version": version, "goals": [
                {"id": n, "exercise": _MOUVEMENT, "sets": "1", "reps": "1", "weight": "100",
                 "motivation": "", "createdAt": "2027-01-01"}]}) for n in ("g1", "g2")]))
        minuteur.join()
    assert codes == [200, 409]


def test_reporter_la_trame_attend_la_saisie_en_cours_et_ne_l_efface_pas(salle, pg_engine):
    """L'athlète écrit son réalisé pendant que le coach reporte sa trame : le
    report arrive après, voit la semaine commencée, et refuse."""
    _, bloc = _bloc(salle)
    salle.put(f"{_P}/blocks/{bloc}/base", json={"base": _TRAME})
    semaine = salle.post(f"{_P}/blocks/{bloc}/generate-week").json()
    ligne = semaine["sessions"][1]["exercises"][0]["id"]
    # La trame ne veut plus de cette ligne : un report aveugle la supprimerait.
    sans = {**_TRAME, "accessories": []}
    with pg_engine.connect() as athlete:
        # Ce que fait le PATCH de l'athlète, tenu ouvert.
        athlete.execute(text("SELECT 1 FROM programs WHERE id = 'p-si' FOR NO KEY UPDATE"))
        athlete.execute(text("UPDATE training_exercises SET felt_rpe = '8' WHERE id = CAST(:l AS uuid)"),
                        {"l": ligne})
        minuteur = threading.Timer(0.6, athlete.commit)
        minuteur.start()
        reponse = salle.put(f"{_P}/blocks/{bloc}/base", json={"base": sans, "alignWeek": True})
        minuteur.join()
    assert reponse.status_code == 409
    assert _valeurs(pg_engine, "SELECT felt_rpe FROM training_exercises WHERE id = CAST(:l AS uuid)",
                    l=ligne) == ["8"]


def test_une_ecriture_attend_son_tour(salle, pg_engine):
    """Le programme tenu ailleurs retient une ligne comme une semaine."""
    _, bloc = _bloc(salle)
    with pg_engine.connect() as dehors:
        dehors.execute(text("SELECT 1 FROM programs WHERE id = 'p-si' FOR NO KEY UPDATE"))
        minuteur = threading.Timer(0.5, dehors.rollback)
        debut = time.monotonic()
        minuteur.start()
        assert salle.patch(f"{_P}/blocks/{bloc}", json={"name": "N"}).status_code == 200
        assert time.monotonic() - debut >= 0.45
        minuteur.join()


@pytest.fixture
def suivi(salle, pg_engine):
    """L'athlète a un kiné et un modèle de bilan à un test ; rend l'id du modèle."""
    with pg_engine.begin() as conn:
        conn.execute(text("INSERT INTO kines (uid) VALUES ('coach-si')"))
        conn.execute(text("UPDATE athletes SET kine_uid = 'coach-si' WHERE id = CAST(:a AS uuid)"),
                     {"a": _ATHLETE})
        modele = conn.execute(text("INSERT INTO bilan_modeles (nom) VALUES ('SI') RETURNING id")).scalar()
        rubrique = conn.execute(text("INSERT INTO bilan_rubriques (modele_id, libelle, ordre) "
                                     "VALUES (:m, 'R', 0) RETURNING id"), {"m": modele}).scalar()
        conn.execute(text("INSERT INTO bilan_tests (rubrique_id, libelle, mesure, bilateral, ordre) "
                          "VALUES (:r, 'Grip', 'secondes', false, 0)"), {"r": rubrique})
    try:
        yield str(modele)
    finally:
        with pg_engine.begin() as conn:
            conn.execute(text("DELETE FROM bilans WHERE athlete_id = CAST(:a AS uuid)"), {"a": _ATHLETE})
            conn.execute(text("DELETE FROM bilan_modeles WHERE id = :m"), {"m": modele})
            conn.execute(text("UPDATE athletes SET kine_uid = NULL WHERE id = CAST(:a AS uuid)"), {"a": _ATHLETE})
            conn.execute(text("DELETE FROM kines WHERE uid = 'coach-si'"))


_BILANS = "/athletes/a-si/bilans"


def test_deux_nouveaux_bilans_a_la_fois_n_en_font_qu_un(salle, suivi, pg_engine):
    """Un double clic. MUTATION QUI ROUGIT : `tenir_l_athlete` vidée."""
    reponses = _ensemble(*[lambda: salle.post(_BILANS, json={"modeleId": suivi, "date": "2026-08-21"})] * 3)
    assert [r.status_code for r in reponses] == [201] * 3
    assert len({r.json()["id"] for r in reponses}) == 1


def _pendant(pg_engine, sql: str, geste, **params):
    """Joue `geste` pendant qu'une autre transaction tient `sql`, validée 0,5 s après."""
    with pg_engine.connect() as autre:
        autre.execute(text(sql), params)
        minuteur = threading.Timer(0.5, autre.commit)
        minuteur.start()
        reponse = geste()
        minuteur.join()
    return reponse


def test_un_bilan_qui_se_remplit_n_est_plus_VIERGE(salle, suivi, pg_engine):
    """MUTATION QUI ROUGIT : `bilan_vierge` sans sa relecture sous verrou."""
    rempli = salle.post(_BILANS, json={"modeleId": suivi, "date": "2026-08-21"}).json()["id"]
    nouveau = _pendant(pg_engine, "UPDATE bilans SET notes = 'en cours' WHERE id = CAST(:b AS uuid)",
                       lambda: salle.post(_BILANS, json={"modeleId": suivi, "date": "2026-09-30"}), b=rempli)
    assert nouveau.status_code == 201 and nouveau.json()["id"] != rempli
    assert _valeurs(pg_engine, "SELECT bilan_date::text FROM bilans WHERE id = CAST(:b AS uuid)",
                    b=rempli) == ["2026-08-21"]


def test_une_mesure_n_entre_pas_dans_un_bilan_finalise_au_meme_instant(salle, suivi, pg_engine):
    """MUTATION QUI ROUGIT : `bilan_a_ecrire` sans son `FOR UPDATE`."""
    bilan = salle.post(_BILANS, json={"modeleId": suivi, "date": "2026-08-21"}).json()["id"]
    [resultat] = _valeurs(pg_engine, "SELECT id::text FROM bilan_resultats WHERE bilan_id = CAST(:b AS uuid)",
                          b=bilan)
    reponse = _pendant(pg_engine, "UPDATE bilans SET statut = 'finalise' WHERE id = CAST(:b AS uuid)",
                       lambda: salle.patch(f"{_BILANS}/{bilan}/resultats/{resultat}", json={"mesureGauche": 12}),
                       b=bilan)
    assert (reponse.status_code, reponse.json()["code"]) == (409, "bilan_deja_finalise")
    assert _valeurs(pg_engine, "SELECT mesure_gauche FROM bilan_resultats WHERE id = CAST(:r AS uuid)",
                    r=resultat) == [None]


def test_les_notes_n_entrent_pas_dans_un_bilan_finalise_au_meme_instant(salle, suivi, pg_engine):
    """MUTATION QUI ROUGIT : `patch_bilan` qui lit par `bilan_ou_404`."""
    bilan = salle.post(_BILANS, json={"modeleId": suivi, "date": "2026-08-21"}).json()["id"]
    reponse = _pendant(pg_engine, "UPDATE bilans SET statut = 'finalise' WHERE id = CAST(:b AS uuid)",
                       lambda: salle.patch(f"{_BILANS}/{bilan}", json={"notes": "après coup"}), b=bilan)
    assert (reponse.status_code, reponse.json()["code"]) == (409, "bilan_deja_finalise")


def test_un_verrou_trop_long_dit_PLUS_TARD_pas_une_panne(salle, pg_engine):
    """Le front garde ce qu'un 503 refuse, et abandonne ce qu'un 500 refuse."""
    _, bloc = _bloc(salle)
    with pg_engine.connect() as dehors:
        dehors.execute(text("SELECT 1 FROM programs WHERE id = 'p-si' FOR NO KEY UPDATE"))
        reponse = salle.patch(f"{_P}/blocks/{bloc}", json={"name": "N"})
    assert (reponse.status_code, reponse.json()["code"]) == (503, "base_injoignable")


def test_la_premiere_semaine_demandee_deux_fois_n_en_fait_qu_une(salle, pg_engine):
    """Un bloc sans semaine : l'écran dit `null`, et brokkr le compare aussi."""
    _, bloc = _bloc(salle)
    salle.put(f"{_P}/blocks/{bloc}/base", json={"base": _TRAME})
    reponses = _ensemble(*[lambda: salle.post(f"{_P}/blocks/{bloc}/next-week",
                                              json={"apresSemaine": None})] * 2)
    assert sorted(r.status_code for r in reponses) == [201, 409]


#: Des POST qui ne font que LIRE et calculer.
_SANS_ECRITURE = {"preview_week", "week_diff", "propose_base"}
_ENTRAINEMENT = pathlib.Path(__file__).resolve().parent.parent / "app"


def test_aucune_route_d_ecriture_de_l_arbre_n_oublie_le_verrou():
    """⚠️ UNE SEULE ROUTE QUI L'OUBLIE ROUVRE LA COURSE POUR TOUTES LES AUTRES."""
    vues, fautives = 0, []
    for nom in ("entrainement/routes_training_structure.py", "entrainement/routes_training_lines.py",
                "corbeille/routes_corbeille.py"):
        for f in ast.walk(ast.parse((_ENTRAINEMENT / nom).read_text(encoding="utf-8"))):
            if not isinstance(f, ast.FunctionDef) or f.name in _SANS_ECRITURE:
                continue
            verbes = {d.func.attr for d in f.decorator_list
                      if isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute)}
            if not verbes & {"post", "put", "patch", "delete"}:
                continue
            vues += 1
            appels = {getattr(n.func, "id", "") for n in ast.walk(f) if isinstance(n, ast.Call)}
            if "ecriture_du_programme" not in appels or "get_session" in appels:
                fautives.append(f.name)
    assert vues >= 20
    assert fautives == []

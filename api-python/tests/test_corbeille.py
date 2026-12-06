"""La corbeille : annuler une suppression de l'arbre — contre un VRAI Postgres.

Ce que l'annulation promet tient en une phrase : la base redevient EXACTEMENT
ce qu'elle était avant la suppression. Les specs du premier groupe le
constatent par une photo de TOUTES les tables, prise avant et après — une table
que la cascade emporte et que la corbeille n'a pas gardée y manque aussitôt.

Fautes vues rouges (jouées dans une copie du dépôt) : un déclencheur retiré
d'une table, les retouches rendues dans l'ordre au lieu d'à rebours, les
retouches rendues avant les lignes, la fenêtre laissée ouverte après le bloc,
le filtre sur l'auteur retiré, la corbeille non vidée après l'annulation, les
contraintes jamais revérifiées, la durée ignorée, le ménage retiré.
"""

import copy
from pathlib import Path

import pytest
from sqlalchemy import text

from app.corbeille import metier_corbeille as corbeille
from app.socle.erreurs import ErreurMetier
from tests.chargeur_arbre import Arbre, load
from tests.conftest import AUTH, client_de
from tests.fixtures_training import arbre_de_test

_ATHLETE = "11111111-1111-1111-1111-111111111111"


def _arbre() -> list[dict]:
    """Deux macros ; le premier a un bloc de trois semaines, dont deux portent
    des séances — de quoi voir renuméroter des voisins à chaque niveau."""
    macro = arbre_de_test("p1")[0]
    bloc = macro["blocs"][0]
    pleine = bloc["semaines"][0]
    seconde = copy.deepcopy(pleine["seances"][0])
    seconde.update(legacy_id="seance-2", position=1, name="Jeudi — Haut")
    pleine["seances"].append(seconde)
    troisieme = copy.deepcopy(pleine)
    troisieme.update(legacy_id="sem-3", number=3, start_date="2026-01-19", end_date="2026-01-25")
    bloc["semaines"].append(troisieme)
    autre = copy.deepcopy(macro)
    autre.update(legacy_id="macro-2", number=2, name="Suite")
    return [macro, autre]


@pytest.fixture
def monde(pg):
    pg.execute(text("INSERT INTO users (uid, email) VALUES ('coach-1','a@x.fr'), "
                    "('coach-2','b@x.fr'), ('ath-1','c@x.fr'), ('kine-1','k@x.fr')"))
    pg.execute(text("INSERT INTO coaches (uid) VALUES ('coach-1'), ('coach-2')"))
    pg.execute(text("INSERT INTO kines (uid) VALUES ('kine-1')"))
    pg.execute(text(
        "INSERT INTO athletes (id, coach_uid, first_name, last_name, user_uid, kine_uid) VALUES "
        f"('{_ATHLETE}','coach-1','A','Un','ath-1','kine-1'),"
        "('22222222-2222-2222-2222-222222222222','coach-2','B','Deux',NULL,NULL)"))
    pg.execute(text(
        "INSERT INTO programs (id, coach_uid, athlete_id) VALUES "
        f"('p1','coach-1','{_ATHLETE}'), ('p2','coach-2','22222222-2222-2222-2222-222222222222')"))
    load(pg, Arbre(macros=_arbre()))
    load(pg, Arbre(macros=arbre_de_test("p2")))
    # Ce que l'arbre chargé ne porte pas, et qu'une suppression emporte ou délie.
    pg.execute(text(
        "INSERT INTO training_sets (athlete_id, program_id, session_index, exercise_index, "
        "                           exercise, exercise_id, felt_rpe, tonnage_kg) "
        # Un décimal à zéros de fin, comme la production en porte.
        "SELECT 'a-1', 'p1', s.position, e.position, e.name, e.id, 8, 2500.00 "
        "  FROM training_exercises e JOIN training_sessions s ON s.id = e.session_id "
        " WHERE e.felt_rpe IS NOT NULL"))
    douleur = pg.execute(text("INSERT INTO douleurs (athlete_id, nom) VALUES (:a, 'Épaule') RETURNING id"),
                         {"a": _ATHLETE}).scalar()
    log = pg.execute(text("INSERT INTO douleur_logs (douleur_id, log_date, intensite) "
                          "VALUES (:d, '2026-01-05', 4) RETURNING id"), {"d": douleur}).scalar()
    pg.execute(text("INSERT INTO douleur_log_exercices (log_id, exercise_id, name) "
                    "SELECT :l, e.id, e.name FROM training_exercises e WHERE e.name = 'SQUAT'"),
               {"l": log})
    pg.execute(text("INSERT INTO block_objectives (block_id, position, exercise) "
                    "SELECT b.id, 0, 'SQUAT' FROM training_blocks b WHERE b.legacy_id = 'bloc-1'"))
    pg.execute(text("INSERT INTO regles_de_principe (principe_id, semaine, series) "
                    "SELECT id, 2, 4 FROM training_base_principles WHERE name = 'SQUAT'"))
    # Le kiné a démarré son bloc en semaine 1 : la supprimer le passe à la suivante.
    pg.execute(text("UPDATE training_weeks SET debut_de_bloc_kine = true WHERE legacy_id = 'sem-1'"))
    return pg


def _photo(conn) -> dict:
    """Toutes les lignes de toutes les tables, sauf la corbeille elle-même.

    ⚠️ EN TEXTE, pas en JSON relu : `5.00` et `5.0` sont le même nombre une fois
    relus, et c'est justement l'écart qu'une remise approximative laisserait."""
    tables = conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public' "
                               "AND tablename <> 'corbeille' ORDER BY 1")).scalars().all()
    return {t: conn.execute(text(
        f"SELECT coalesce(array_agg(to_jsonb(x)::text ORDER BY to_jsonb(x)::text), '{{}}') FROM {t} x"
    )).scalar() for t in tables}


def _ecarts(avant: dict, apres: dict) -> dict:
    return {t: sorted(set(avant[t]) ^ set(apres[t]))[:2] for t in avant if avant[t] != apres[t]}


_VISER = {
    "une ligne": ("exercises", "SELECT e.id FROM training_exercises e "
                  "JOIN training_sessions s ON s.id = e.session_id JOIN training_weeks w ON w.id = s.week_id "
                  "JOIN training_blocks b ON b.id = w.block_id JOIN training_macros m ON m.id = b.macro_id "
                  "WHERE m.program_id = 'p1' AND m.number = 1 AND w.number = 1 AND s.position = 0 "
                  "AND e.name = 'SQUAT' AND e.position = 0"),
    "une ligne d'un bi-set": ("exercises", "SELECT e.id FROM training_exercises e "
                  "JOIN training_sessions s ON s.id = e.session_id JOIN training_weeks w ON w.id = s.week_id "
                  "JOIN training_blocks b ON b.id = w.block_id JOIN training_macros m ON m.id = b.macro_id "
                  "WHERE m.program_id = 'p1' AND m.number = 1 AND w.number = 1 AND s.position = 0 "
                  "AND e.name = 'CURL BICEPS'"),
    "une séance": ("sessions", "SELECT s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id "
                   "JOIN training_blocks b ON b.id = w.block_id JOIN training_macros m ON m.id = b.macro_id "
                   "WHERE m.program_id = 'p1' AND m.number = 1 AND w.number = 1 AND s.position = 0"),
    "une semaine": ("weeks", "SELECT w.id FROM training_weeks w JOIN training_blocks b ON b.id = w.block_id "
                    "JOIN training_macros m ON m.id = b.macro_id "
                    "WHERE m.program_id = 'p1' AND m.number = 1 AND b.number = 1 AND w.number = 1"),
    "un bloc": ("blocks", "SELECT b.id FROM training_blocks b JOIN training_macros m ON m.id = b.macro_id "
                "WHERE m.program_id = 'p1' AND m.number = 1 AND b.number = 1"),
    "un macro": ("macros", "SELECT id FROM training_macros WHERE program_id = 'p1' AND number = 1"),
}


def _supprimer(conn, quoi: str, uid: str = "coach-1"):
    chemin, sql = _VISER[quoi]
    r = client_de(uid).delete(f"/programs/p1/{chemin}/{conn.execute(text(sql)).scalar()}", headers=AUTH)
    assert r.status_code == 200, r.text
    return r.json()["annulation"]


def _annuler(geste: str, uid: str = "coach-1", programme: str = "p1"):
    return client_de(uid).post(f"/programs/{programme}/suppressions/{geste}/annulation", headers=AUTH)


def _gardees(conn) -> int:
    return conn.execute(text("SELECT count(*) FROM corbeille")).scalar()


_DROITS = Path(__file__).parents[2] / "infra/sql/brokkr_app.sql"


@pytest.fixture
def role_applicatif(monde):
    """Le rôle sous lequel la production parle à la base, avec les droits que
    `infra/sql/brokkr_app.sql` lui donne, et eux seuls.

    ⚠️ La suite tourne en superutilisateur, pour qui un droit manquant n'existe
    pas : seule une requête jouée sous ce rôle dit ce que la production refuse."""
    corps = _DROITS.read_text(encoding="utf-8").split("\nBEGIN;", 1)[1].split("\nCOMMIT;", 1)[0]
    ordres = " ".join(ligne for ligne in corps.splitlines() if not ligne.lstrip().startswith("--"))
    monde.execute(text("CREATE ROLE brokkr_app NOLOGIN"))
    for ordre in map(str.strip, ordres.split(";")):
        # Le rôle est créé au-dessus, et la base du conteneur porte un autre nom.
        if ordre.startswith(("GRANT", "REVOKE")) and " ON DATABASE " not in ordre:
            monde.execute(text(ordre))
    return "brokkr_app"


# --------------------------------------------------------------------------- #
# 1. Annuler remet la base telle qu'elle était
# --------------------------------------------------------------------------- #

@pytest.mark.parametrize("quoi", list(_VISER))
def test_annuler_remet_la_base_telle_qu_elle_etait(monde, quoi):
    """Les lignes parties reviennent, cascade comprise ; les voisins retrouvent
    leurs numéros, le bi-set son lien, la gêne sa ligne, le kiné son début de bloc."""
    avant = _photo(monde)
    geste = _supprimer(monde, quoi)
    assert _ecarts(avant, _photo(monde)), "la suppression n'a rien changé : le témoin ne vaut rien"

    r = _annuler(geste)
    assert r.status_code == 200, r.text
    assert _ecarts(avant, _photo(monde)) == {}
    assert _gardees(monde) == 0


@pytest.mark.parametrize("quoi", list(_VISER))
def test_supprimer_puis_annuler_tient_sous_le_role_applicatif(monde, role_applicatif, quoi):
    """Chaque requête du geste et de son annulation passe avec les seuls droits
    de l'application — `FOR UPDATE` compris, qui réclame le privilège UPDATE."""
    avant = _photo(monde)
    monde.execute(text(f"SET LOCAL ROLE {role_applicatif}"))
    geste = _supprimer(monde, quoi)
    r = _annuler(geste)
    monde.execute(text("RESET ROLE"))

    assert r.status_code == 200, r.text
    assert _ecarts(avant, _photo(monde)) == {}


def test_chaque_table_de_la_liste_porte_le_declencheur_et_reciproquement(monde):
    """`TABLES` dit l'ordre de remise, le déclencheur dit ce qui est gardé : une
    table d'un seul côté, et l'annulation échoue ou ampute."""
    gardees = set(monde.execute(text(
        "SELECT tgrelid::regclass::text FROM pg_trigger WHERE tgname = 'corbeille'")).scalars())
    assert gardees == set(corbeille.TABLES)


# --------------------------------------------------------------------------- #
# 2. Le module seul : l'ordre de remise
# --------------------------------------------------------------------------- #

def _une_seance(conn) -> str:
    return str(conn.execute(text(_VISER["une séance"][1])).scalar())


def test_une_ligne_retouchee_deux_fois_retrouve_sa_PREMIERE_valeur(monde):
    seance = _une_seance(monde)
    with corbeille.geste_annulable(monde, program_id="p1", uid="coach-1") as geste:
        for nom in ("Deuxième", "Troisième"):
            monde.execute(text("UPDATE training_sessions SET name = :n WHERE id = CAST(:s AS uuid)"),
                          {"n": nom, "s": seance})
    corbeille.annuler(monde, geste=geste, program_id="p1", uid="coach-1")
    assert monde.execute(text("SELECT name FROM training_sessions WHERE id = CAST(:s AS uuid)"),
                         {"s": seance}).scalar() == "Lundi — Bas"


def test_une_ligne_retouchee_PUIS_supprimee_revient_dans_son_etat_d_origine(monde):
    seance = _une_seance(monde)
    with corbeille.geste_annulable(monde, program_id="p1", uid="coach-1") as geste:
        monde.execute(text("UPDATE training_sessions SET name = 'Renommée' WHERE id = CAST(:s AS uuid)"),
                      {"s": seance})
        monde.execute(text("DELETE FROM training_sessions WHERE id = CAST(:s AS uuid)"), {"s": seance})
    corbeille.annuler(monde, geste=geste, program_id="p1", uid="coach-1")
    assert monde.execute(text("SELECT name FROM training_sessions WHERE id = CAST(:s AS uuid)"),
                         {"s": seance}).scalar() == "Lundi — Bas"


# --------------------------------------------------------------------------- #
# 3. Seul un geste annoncé se garde
# --------------------------------------------------------------------------- #

def test_hors_d_un_geste_rien_ne_va_a_la_corbeille_ni_avant_ni_apres(monde):
    """Une frappe d'athlète, une ligne supprimée par un script : rien. Et la
    fenêtre se REFERME — sur la connexion qui vient de porter un geste, le
    réglage est vide et non absent, et une écriture ordinaire n'y laisse rien."""
    seance = _une_seance(monde)
    renommer = text("UPDATE training_sessions SET name = :n WHERE id = CAST(:s AS uuid)")
    monde.execute(renommer, {"n": "Avant", "s": seance})
    assert _gardees(monde) == 0

    with corbeille.geste_annulable(monde, program_id="p1", uid="coach-1"):
        monde.execute(renommer, {"n": "Pendant", "s": seance})
    assert _gardees(monde) == 1

    monde.execute(renommer, {"n": "Après", "s": seance})
    monde.execute(text("DELETE FROM training_exercises WHERE session_id = CAST(:s AS uuid)"), {"s": seance})
    assert _gardees(monde) == 1


def test_une_ecriture_qui_ne_change_rien_ne_laisse_rien(monde):
    with corbeille.geste_annulable(monde, program_id="p1", uid="coach-1"):
        monde.execute(text("UPDATE training_sessions SET name = name"))
    assert _gardees(monde) == 0


# --------------------------------------------------------------------------- #
# 4. Qui annule, et quoi
# --------------------------------------------------------------------------- #

def test_seul_l_auteur_annule_son_geste(monde):
    """Le kiné de l'athlète entre dans le programme, lui aussi : ce n'est pas son
    geste. Le coach d'un autre programme n'entre même pas."""
    geste = _supprimer(monde, "une séance")
    r = _annuler(geste, uid="kine-1")
    assert (r.status_code, r.json()["code"]) == (404, "suppression_introuvable")
    assert _annuler(geste, uid="coach-2").status_code == 403
    assert _gardees(monde) > 0
    assert _annuler(geste).status_code == 200


def test_un_geste_ne_s_annule_que_dans_son_programme(monde):
    monde.execute(text("UPDATE programs SET coach_uid = 'coach-1' WHERE id = 'p2'"))
    geste = _supprimer(monde, "une séance")
    r = _annuler(geste, programme="p2")
    assert (r.status_code, r.json()["code"]) == (404, "suppression_introuvable")


def test_annuler_deux_fois_ne_remet_qu_une_fois(monde):
    geste = _supprimer(monde, "une séance")
    assert _annuler(geste).status_code == 200
    r = _annuler(geste)
    assert (r.status_code, r.json()["code"]) == (404, "suppression_introuvable")


def test_un_geste_inconnu_ou_mal_forme_est_refuse(monde):
    assert _annuler("00000000-0000-0000-0000-000000000000").status_code == 404
    assert _annuler("pas-un-geste").status_code == 422


# --------------------------------------------------------------------------- #
# 5. Quand l'arbre a changé depuis
# --------------------------------------------------------------------------- #

def _semaines(conn) -> list[tuple[int, str]]:
    return [tuple(r) for r in conn.execute(text(
        "SELECT w.number, w.legacy_id FROM training_weeks w JOIN training_blocks b ON b.id = w.block_id "
        "JOIN training_macros m ON m.id = b.macro_id "
        "WHERE m.program_id = 'p1' AND m.number = 1 AND b.number = 1 ORDER BY w.number, w.legacy_id"))]


def test_si_la_place_est_reprise_rien_n_est_remis_et_le_geste_reste_annulable(monde):
    """La semaine 1 partie, les deux autres deviennent 1 et 2 ; une semaine neuve
    prend le numéro 3 — celui qu'il faudrait rendre à l'ancienne troisième."""
    geste = _supprimer(monde, "une semaine")
    bloc = monde.execute(text(_VISER["un bloc"][1])).scalar()
    monde.execute(text("INSERT INTO training_weeks (block_id, legacy_id, number) VALUES (:b, 'neuve', 3)"),
                  {"b": bloc})
    apres_coup = _semaines(monde)

    # ⚠️ Un SAVEPOINT de test : le refus annule l'écriture de la requête, comme
    # la transaction de la route le fait en production.
    r = _annuler(geste)
    assert (r.status_code, r.json()["code"]) == (409, "annulation_impossible")
    assert _semaines(monde) == apres_coup
    assert _gardees(monde) > 0

    monde.execute(text("DELETE FROM training_weeks WHERE legacy_id = 'neuve'"))
    assert _annuler(geste).status_code == 200
    assert [n for n, _ in _semaines(monde)] == [1, 2, 3]


def test_annuler_ne_rend_que_ce_que_le_geste_avait_retouche(monde):
    """La semaine 3 a été renumérotée par la suppression, puis RENOMMÉE par
    quelqu'un : l'annulation lui rend son numéro, pas son ancien nom."""
    geste = _supprimer(monde, "une semaine")
    monde.execute(text("UPDATE training_weeks SET name = 'Renommée depuis' WHERE legacy_id = 'sem-3' "
                       "AND block_id = (" + _VISER["un bloc"][1] + ")"))
    assert _annuler(geste).status_code == 200
    assert monde.execute(text(
        "SELECT number, name FROM training_weeks WHERE legacy_id = 'sem-3' "
        "AND block_id = (" + _VISER["un bloc"][1] + ")")).one() == (3, "Renommée depuis")


# --------------------------------------------------------------------------- #
# 6. La durée
# --------------------------------------------------------------------------- #

def test_passe_la_duree_le_geste_ne_s_annule_plus_et_le_suivant_le_jette(monde):
    ancien = _supprimer(monde, "une ligne")
    monde.execute(text("UPDATE corbeille SET garde_le = now() - interval '25 hours'"))
    r = _annuler(ancien)
    assert (r.status_code, r.json()["code"]) == (404, "suppression_introuvable")
    assert _gardees(monde) > 0

    recent = _supprimer(monde, "une ligne d'un bi-set")
    assert set(monde.execute(text("SELECT geste::text FROM corbeille")).scalars()) == {recent}


def test_le_module_refuse_un_geste_absent(monde):
    with pytest.raises(ErreurMetier) as refus:
        corbeille.annuler(monde, geste="00000000-0000-0000-0000-000000000000",
                          program_id="p1", uid="coach-1")
    assert refus.value.code == "suppression_introuvable"

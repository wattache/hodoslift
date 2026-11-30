"""À qui appartient une ligne : `rehab` au kiné ASSIGNÉ, le reste au coach.

Ce que ces specs gardent, par ordre d'importance :

  1. LE LIEN, pas le métier : c'est `athletes.kine_uid` qui donne la nature
     `rehab`. Sans kiné assigné, personne ne l'écrit ; un coach assigné aussi
     comme kiné écrit tout.
  2. TOUS LES GESTES : créer, modifier, changer de nature, dupliquer, déplacer,
     réordonner, supprimer. Une règle posée sur le seul PATCH laisse le coach
     retirer la ligne qu'il ne peut pas modifier.
  3. LES TROIS TABLES : la trame génère des lignes de séance, donc elle porte la
     même règle — y compris par OMISSION, puisqu'elle se remplace en entier.
  4. L'ATHLÈTE rapporte son réalisé sur toutes ses lignes, celles du kiné comprises.

La grille par rôle (modifier, supprimer) vit dans `test_role_kine.py`.
"""

import pytest
from sqlalchemy import text

from tests.chargeur_arbre import Arbre, load
from tests.conftest import AUTH, client_de
from tests.fixtures_training import arbre_de_test
from tests.test_generation_semaine import _accessoire, _base, _generer, _principe

_A1 = "11111111-1111-1111-1111-111111111111"
_COACH, _KINE, _ATHLETE = "coach-1", "kine-1", "ath-1"


@pytest.fixture
def arbre(pg):
    """p1 : coaché par coach-1, suivi par kine-1, porté par ath-1 — trois comptes
    DISTINCTS. Le rôle combiné se fabrique dans la spec qui l'éprouve."""
    pg.execute(text("INSERT INTO users (uid, email) VALUES "
                    "('coach-1','c@x.fr'), ('kine-1','k@x.fr'), ('ath-1','a@x.fr')"))
    pg.execute(text("INSERT INTO coaches (uid) VALUES ('coach-1')"))
    pg.execute(text("INSERT INTO kines (uid) VALUES ('kine-1')"))
    pg.execute(text(
        "INSERT INTO athletes (id, legacy_id, coach_uid, first_name, last_name, user_uid, kine_uid) "
        "VALUES (CAST(:a AS uuid),'ath-a','coach-1','A','Un','ath-1','kine-1')"), {"a": _A1})
    pg.execute(text("INSERT INTO programs (id, coach_uid, athlete_id) "
                    "VALUES ('p1','coach-1',CAST(:a AS uuid))"), {"a": _A1})
    load(pg, Arbre(macros=arbre_de_test("p1")))
    return pg


def _ligne(conn, nom: str) -> dict:
    """La première ligne de ce nom, lue EN BASE — le témoin de chaque spec."""
    return dict(conn.execute(text(
        "SELECT e.id::text AS id, e.session_id::text AS seance, e.kind, e.weight, e.reps_done, "
        "       e.group_id, e.position "
        "FROM training_exercises e WHERE e.name = :n ORDER BY e.position LIMIT 1"),
        {"n": nom}).mappings().one())


def _refuse(r) -> None:
    assert r.status_code == 403, r.text[:300]
    assert r.json()["code"] == "nature_reservee"


def _seconde_ligne_kine(conn, seance: str) -> str:
    """Une DEUXIÈME ligne `rehab` dans la séance : il en faut deux pour qu'un
    ordre entre elles existe."""
    return str(conn.execute(text(
        "INSERT INTO training_exercises (session_id, position, name, kind) "
        "SELECT CAST(:s AS uuid), max(position) + 1, 'LEG CURL', 'rehab' "
        "FROM training_exercises WHERE session_id = CAST(:s AS uuid) RETURNING id"),
        {"s": seance}).scalar())


def _ordre(conn, seance: str) -> list[str]:
    return [str(r[0]) for r in conn.execute(text(
        "SELECT id FROM training_exercises WHERE session_id = CAST(:s AS uuid) ORDER BY position"),
        {"s": seance}).all()]


# --------------------------------------------------------------------------- #
# CRÉER
# --------------------------------------------------------------------------- #

def test_le_coach_ne_cree_pas_de_ligne_kine(arbre):
    """MUTATION QUI ROUGIT : `add_exercise` sans `refuser_la_nature`."""
    seance = _ligne(arbre, "DIPS")["seance"]
    r = client_de(_COACH).post(f"/programs/p1/sessions/{seance}/exercises", headers=AUTH,
                               json={"name": "LEG CURL", "kind": "rehab"})
    _refuse(r)
    assert arbre.execute(text(
        "SELECT count(*) FROM training_exercises WHERE name = 'LEG CURL'")).scalar() == 0


def test_le_kine_cree_SA_ligne_et_pas_celle_du_coach(arbre):
    """Les deux moitiés : `rehab` passe, et une ligne sans nature — de
    l'entraînement — est refusée. Une spec qui n'aurait que la première passerait
    sur un kiné qui écrit tout."""
    seance = _ligne(arbre, "DIPS")["seance"]
    kine = client_de(_KINE)
    r = kine.post(f"/programs/p1/sessions/{seance}/exercises", headers=AUTH,
                  json={"name": "LEG CURL", "kind": "rehab"})
    assert r.status_code == 201, r.text[:300]
    assert _ligne(arbre, "LEG CURL")["kind"] == "rehab"

    _refuse(kine.post(f"/programs/p1/sessions/{seance}/exercises", headers=AUTH,
                      json={"name": "ROWING"}))
    assert arbre.execute(text(
        "SELECT count(*) FROM training_exercises WHERE name = 'ROWING'")).scalar() == 0


# --------------------------------------------------------------------------- #
# CHANGER DE NATURE — la nature d'ARRIVÉE compte autant que celle de départ
# --------------------------------------------------------------------------- #

def test_le_coach_ne_fait_pas_d_un_echauffement_une_ligne_kine(arbre):
    """La ligne est à lui AVANT le patch, plus après : ne regarder que la nature
    de départ laisserait passer la création d'une ligne kiné en deux gestes.

    MUTATION QUI ROUGIT : `fourni["kind"]` retiré de la liste des natures."""
    echauffement = _ligne(arbre, "BAND PULL APART")
    _refuse(client_de(_COACH).patch(f"/programs/p1/exercises/{echauffement['id']}",
                                    headers=AUTH, json={"kind": "rehab"}))
    assert _ligne(arbre, "BAND PULL APART")["kind"] == "warmup"


def test_le_kine_ne_sort_pas_sa_ligne_de_son_domaine(arbre):
    """Le miroir : `rehab` → `warmup` ferait une ligne du coach écrite par le kiné."""
    kine = _ligne(arbre, "STRAIGHT LEG RAISE")
    _refuse(client_de(_KINE).patch(f"/programs/p1/exercises/{kine['id']}",
                                   headers=AUTH, json={"kind": "warmup"}))
    assert _ligne(arbre, "STRAIGHT LEG RAISE")["kind"] == "rehab"


# --------------------------------------------------------------------------- #
# LE RÉALISÉ — l'athlète, et lui seul, traverse les natures
# --------------------------------------------------------------------------- #

def test_l_athlete_rapporte_son_realise_sur_la_ligne_du_kine(arbre):
    """MUTATION QUI ROUGIT : l'exception du réalisé retirée de `refuser_la_nature`
    — l'athlète ne pourrait plus noter l'exercice que son kiné lui prescrit."""
    kine = _ligne(arbre, "STRAIGHT LEG RAISE")
    assert kine["reps_done"] != "12"
    r = client_de(_ATHLETE).patch(f"/programs/p1/exercises/{kine['id']}",
                                  headers=AUTH, json={"repsDone": "12"})
    assert r.status_code == 200, r.text[:300]
    assert _ligne(arbre, "STRAIGHT LEG RAISE")["reps_done"] == "12"


def test_le_coach_ne_saisit_pas_le_realise_d_une_ligne_kine(arbre):
    """L'exception tient au rôle ATHLÈTE, pas au champ : un coach qui n'est pas
    l'athlète lit la ligne kiné, réalisé compris, et n'y écrit rien.

    MUTATION QUI ROUGIT : l'exception accordée sur les seuls champs
    (`set(fourni) <= CHAMPS_REALISE`), sans regarder le rôle."""
    kine = _ligne(arbre, "STRAIGHT LEG RAISE")
    _refuse(client_de(_COACH).patch(f"/programs/p1/exercises/{kine['id']}",
                                    headers=AUTH, json={"repsDone": "12"}))
    assert _ligne(arbre, "STRAIGHT LEG RAISE")["reps_done"] != "12"


# --------------------------------------------------------------------------- #
# LE LIEN
# --------------------------------------------------------------------------- #

def test_sans_kine_assigne_personne_n_ecrit_de_ligne_kine(arbre):
    """⚠️ PAS DE REPLI SUR LE COACH : un athlète sans kiné n'a personne pour
    écrire `rehab`, et c'est voulu — les lignes déjà là se lisent, rien ne s'y
    ajoute."""
    arbre.execute(text("UPDATE athletes SET kine_uid = NULL"))
    kine = _ligne(arbre, "STRAIGHT LEG RAISE")
    _refuse(client_de(_COACH).patch(f"/programs/p1/exercises/{kine['id']}",
                                    headers=AUTH, json={"weight": "999"}))
    _refuse(client_de(_COACH).delete(f"/programs/p1/exercises/{kine['id']}", headers=AUTH))
    assert _ligne(arbre, "STRAIGHT LEG RAISE")["weight"] != "999"


def test_le_coach_assigne_AUSSI_comme_kine_ecrit_les_deux(arbre):
    """LE RÔLE COMBINÉ, et c'est l'usage quotidien d'un coach qui suit ses propres
    athlètes : les natures sont l'UNION de ses rôles.

    MUTATION QUI ROUGIT : `natures_ecrites` qui ne garde que le premier rôle."""
    arbre.execute(text("INSERT INTO kines (uid) VALUES ('coach-1')"))
    arbre.execute(text("UPDATE athletes SET kine_uid = 'coach-1'"))
    c = client_de(_COACH)
    for nom in ("STRAIGHT LEG RAISE", "DIPS"):
        r = c.patch(f"/programs/p1/exercises/{_ligne(arbre, nom)['id']}",
                    headers=AUTH, json={"weight": "999"})
        assert r.status_code == 200, f"{nom} : {r.text[:200]}"
        assert _ligne(arbre, nom)["weight"] == "999"


# --------------------------------------------------------------------------- #
# LES GESTES QUI N'ÉCRIVENT AUCUN CHAMP
# --------------------------------------------------------------------------- #

def test_le_coach_ne_duplique_ni_ne_deplace_une_ligne_kine(arbre):
    """MUTATION QUI ROUGIT : la garde retirée de `duplicate_exercise`, puis de
    `move_exercise` — chacune fait tomber SA moitié."""
    kine = _ligne(arbre, "STRAIGHT LEG RAISE")
    c = client_de(_COACH)
    _refuse(c.post(f"/programs/p1/exercises/{kine['id']}/duplicate", headers=AUTH))
    assert arbre.execute(text(
        "SELECT count(*) FROM training_exercises WHERE name = 'STRAIGHT LEG RAISE'")).scalar() == 1

    semaine = str(arbre.execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"),
        {"s": kine["seance"]}).scalar())
    creee = c.post(f"/programs/p1/weeks/{semaine}/sessions", headers=AUTH, json={"name": "J2"})
    assert creee.status_code == 201, creee.text[:300]
    autre = creee.json()["id"]
    _refuse(c.put(f"/programs/p1/exercises/{kine['id']}/seance", headers=AUTH,
                  json={"sessionId": autre}))
    assert _ligne(arbre, "STRAIGHT LEG RAISE")["seance"] == kine["seance"]


def test_le_coach_reordonne_SES_lignes_pas_celles_du_kine(arbre):
    """La liste est COMPLÈTE, donc elle contient les lignes du kiné : le coach les
    renvoie, dans l'ordre où il les a lues.

    MUTATION QUI ROUGIT : `reorder_exercises` sans la comparaison des lignes figées."""
    seance = _ligne(arbre, "STRAIGHT LEG RAISE")["seance"]
    _seconde_ligne_kine(arbre, seance)
    avant = _ordre(arbre, seance)
    kine_1, kine_2 = _ligne(arbre, "STRAIGHT LEG RAISE")["id"], _ligne(arbre, "LEG CURL")["id"]
    c = client_de(_COACH)

    # Les deux lignes kiné interverties, tout le reste en place.
    echange = [kine_2 if i == kine_1 else kine_1 if i == kine_2 else i for i in avant]
    _refuse(c.put(f"/programs/p1/sessions/{seance}/exercises/order", headers=AUTH,
                  json={"exerciseIds": echange}))
    assert _ordre(arbre, seance) == avant

    # Ses deux premières lignes interverties, celles du kiné dans leur ordre.
    siennes = [avant[1], avant[0], *avant[2:]]
    r = c.put(f"/programs/p1/sessions/{seance}/exercises/order", headers=AUTH,
              json={"exerciseIds": siennes})
    assert r.status_code == 200, r.text[:300]
    # Son ordre est écrit ; les lignes du kiné sont rangées en tête de séance.
    assert _ordre(arbre, seance) == [kine_1, kine_2, *(i for i in siennes if i not in (kine_1, kine_2))]


# --------------------------------------------------------------------------- #
# L'ORDRE — le bloc du kiné en tête de séance
# --------------------------------------------------------------------------- #

def test_la_ligne_que_le_kine_ajoute_se_range_en_tete_de_seance(arbre):
    """Ajoutée en DERNIER, elle rejoint les lignes kiné, devant celles du coach :
    le rang que le front envoie ensuite se compte dans cet ordre-là.

    MUTATION QUI ROUGIT : `add_exercise` sans `ranger_les_natures`."""
    seance = _ligne(arbre, "STRAIGHT LEG RAISE")["seance"]
    r = client_de(_KINE).post(f"/programs/p1/sessions/{seance}/exercises", headers=AUTH,
                              json={"name": "LEG CURL", "kind": "rehab"})
    assert r.status_code == 201, r.text[:300]
    natures = [n for (n,) in arbre.execute(text(
        "SELECT coalesce(kind, 'training') FROM training_exercises "
        "WHERE session_id = CAST(:s AS uuid) ORDER BY position"), {"s": seance}).all()]
    assert natures[:2] == ["rehab", "rehab"] and "rehab" not in natures[2:]
    # L'ordre ENTRE les deux lignes kiné est celui de leur arrivée.
    assert _ordre(arbre, seance)[:2] == [_ligne(arbre, "STRAIGHT LEG RAISE")["id"], r.json()["id"]]


def test_le_coach_ne_lie_pas_sa_ligne_au_groupe_du_kine(arbre):
    """Rejoindre un groupe l'écrit en entier (séries partagées, nature commune).

    MUTATION QUI ROUGIT : les natures du groupe REJOINT retirées du PATCH."""
    seance = _ligne(arbre, "STRAIGHT LEG RAISE")["seance"]
    _seconde_ligne_kine(arbre, seance)
    arbre.execute(text("UPDATE training_exercises SET group_id = 'g-kine', group_kind = 'biset' "
                       "WHERE name IN ('STRAIGHT LEG RAISE', 'LEG CURL')"))
    dips = _ligne(arbre, "DIPS")
    _refuse(client_de(_COACH).patch(f"/programs/p1/exercises/{dips['id']}", headers=AUTH,
                                    json={"groupId": "g-kine"}))
    assert _ligne(arbre, "DIPS")["group_id"] == dips["group_id"]


# --------------------------------------------------------------------------- #
# LA TRAME — la même règle, sur les deux tables de BASE
# --------------------------------------------------------------------------- #

def _trame(**over) -> dict:
    return _base(daySplit=[{"day": "J1", "tiers": {"SQUAT": 1}}], selectedPrincipaux=["SQUAT"],
                 principles=[_principe("SQUAT", 1, weight="100")],
                 accessories=[_accessoire("CURL", "J1")], **over)


def _ecrire(monde, uid: str, base: dict, **corps):
    return client_de(uid).put(f"/programs/p1/blocks/{monde['bloc']}/base", headers=AUTH,
                              json={"base": base, **corps})


def _accessoires(monde) -> list[tuple]:
    return [tuple(r) for r in monde["pg"].execute(text(
        "SELECT name, coalesce(kind, 'training') FROM training_base_accessories "
        "WHERE block_id = CAST(:b AS uuid) ORDER BY position"), {"b": monde["bloc"]}).all()]


def _assigner(monde, uid: str) -> None:
    """Assigne `uid` comme kiné de l'athlète — en le déclarant kiné d'abord."""
    pg = monde["pg"]
    pg.execute(text("INSERT INTO users (uid, email) VALUES (:u, :e) ON CONFLICT DO NOTHING"),
               {"u": uid, "e": f"{uid}@x.fr"})
    pg.execute(text("INSERT INTO kines (uid) VALUES (:u) ON CONFLICT DO NOTHING"), {"u": uid})
    pg.execute(text("UPDATE athletes SET kine_uid = :u"), {"u": uid})


def test_le_coach_ne_pose_pas_de_ligne_kine_dans_la_trame(monde):
    """MUTATION QUI ROUGIT : `replace_base` sans `refuser_la_nature` — la ligne
    entrerait par la trame, et la génération en ferait une ligne de séance."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    base = _trame()
    base["accessories"].append(_accessoire("LEG CURL", "J1", kind="rehab"))
    _refuse(_ecrire(monde, _COACH, base))
    assert _accessoires(monde) == [("CURL", "training")]


def test_le_coach_n_efface_pas_la_ligne_kine_de_la_trame_en_l_omettant(monde):
    """⚠️ LA TRAME SE REMPLACE EN ENTIER : le corps du coach est irréprochable —
    aucune ligne kiné — et c'est justement ce qui effacerait celle qui est en base.

    MUTATION QUI ROUGIT : la garde qui ne regarde que le CORPS reçu."""
    _assigner(monde, _COACH)
    base = _trame()
    base["accessories"].append(_accessoire("LEG CURL", "J1", kind="rehab"))
    assert _ecrire(monde, _COACH, base).status_code == 200
    avec = _accessoires(monde)
    assert ("LEG CURL", "rehab") in avec

    _assigner(monde, _KINE)                     # le coach n'est plus que coach
    _refuse(_ecrire(monde, _COACH, _trame()))
    assert _accessoires(monde) == avec


def test_le_kine_n_ecrit_pas_la_trame_du_coach(monde):
    """Le miroir, par omission aussi : sa trame vide effacerait celle du coach."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    _assigner(monde, _KINE)
    _refuse(_ecrire(monde, _KINE, _base(accessories=[_accessoire("LEG CURL", "J1", kind="rehab")])))
    assert _accessoires(monde) == [("CURL", "training")]


def test_reporter_la_trame_ne_retire_pas_la_ligne_que_le_kine_a_posee(monde):
    """Reporter rend la semaine 1 ÉGALE à ce que la trame génère : la ligne que le
    kiné y a ajoutée à la main partirait par le geste du coach. L'aperçu l'annonce
    (`alignable`), l'écriture le refuse — et la trame avec, dans la même transaction.

    MUTATION QUI ROUGIT : la condition des natures retirée de `raison_de_ne_pas_aligner`."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _generer(monde).status_code == 201
    _assigner(monde, _KINE)
    pg = monde["pg"]
    seance = str(pg.execute(text(
        "SELECT s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id "
        "WHERE w.block_id = CAST(:b AS uuid) ORDER BY s.position LIMIT 1"),
        {"b": monde["bloc"]}).scalar())
    posee = client_de(_KINE).post(f"/programs/p1/sessions/{seance}/exercises", headers=AUTH,
                                  json={"name": "LEG CURL", "kind": "rehab"})
    assert posee.status_code == 201, posee.text[:300]

    retouchee = _trame()
    retouchee["accessories"][0]["rest"] = "90"
    apercu = client_de(_COACH).post(f"/programs/p1/blocks/{monde['bloc']}/base/week-diff",
                                    headers=AUTH, json={"base": retouchee})
    assert apercu.status_code == 200, apercu.text[:300]
    assert apercu.json()["alignable"] is False

    r = _ecrire(monde, _COACH, retouchee, alignWeek=True)
    assert r.status_code == 409, r.text[:300]
    assert r.json()["code"] == "semaine_non_alignable"
    assert pg.execute(text(
        "SELECT count(*) FROM training_exercises WHERE name = 'LEG CURL'")).scalar() == 1


def _natures_dans_l_ordre(conn, seance: str) -> list[str]:
    return [n for (n,) in conn.execute(text(
        "SELECT coalesce(kind, 'training') FROM training_exercises "
        "WHERE session_id = CAST(:s AS uuid) ORDER BY position"), {"s": seance}).all()]


def test_la_ligne_kine_DEPLACEE_se_range_en_tete_de_la_seance_d_arrivee(arbre):
    """Sans rang demandé, un déplacement pose la ligne en DERNIER — derrière
    celles du coach.

    MUTATION QUI ROUGIT : `move_exercise` sans `ranger_les_natures`."""
    kine = _ligne(arbre, "STRAIGHT LEG RAISE")
    semaine = str(arbre.execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"),
        {"s": kine["seance"]}).scalar())
    coach = client_de(_COACH)
    j2 = coach.post(f"/programs/p1/weeks/{semaine}/sessions", headers=AUTH, json={"name": "J2"}).json()["id"]
    assert coach.post(f"/programs/p1/sessions/{j2}/exercises", headers=AUTH,
                      json={"name": "ROWING"}).status_code == 201

    r = client_de(_KINE).put(f"/programs/p1/exercises/{kine['id']}/seance", headers=AUTH,
                             json={"sessionId": j2})
    assert r.status_code == 200, r.text[:300]
    assert _natures_dans_l_ordre(arbre, j2) == ["rehab", "training"]


def test_une_ligne_qui_DEVIENT_kine_rejoint_la_tete_de_seance(arbre):
    """Seul celui qui porte les deux rôles change une ligne de domaine, et la
    ligne change alors de place avec lui.

    MUTATION QUI ROUGIT : `patch_exercise` sans `ranger_les_natures`."""
    arbre.execute(text("INSERT INTO kines (uid) VALUES ('coach-1')"))
    arbre.execute(text("UPDATE athletes SET kine_uid = 'coach-1'"))
    dips = _ligne(arbre, "DIPS")
    assert dips["position"] > 0
    r = client_de(_COACH).patch(f"/programs/p1/exercises/{dips['id']}", headers=AUTH,
                                json={"kind": "rehab"})
    assert r.status_code == 200, r.text[:300]
    assert _natures_dans_l_ordre(arbre, dips["seance"])[:2] == ["rehab", "rehab"]
    assert _ligne(arbre, "DIPS")["position"] < 2


def test_la_semaine_generee_range_la_ligne_kine_en_tete_et_se_reporte(monde):
    """La génération écrit dans l'ordre où la semaine sera RELUE. Sans cela, le
    report de la trame — qui exige que la semaine relue égale celle que la trame
    génère — échoue pour celui qui porte les deux rôles.

    MUTATION QUI ROUGIT : le tri retiré de `generer_semaine`."""
    _assigner(monde, _COACH)
    base = _trame()
    base["accessories"].append(_accessoire("LEG CURL", "J1", kind="rehab"))
    assert _ecrire(monde, _COACH, base).status_code == 200
    assert _generer(monde).status_code == 201
    seance = str(monde["pg"].execute(text(
        "SELECT s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id "
        "WHERE w.block_id = CAST(:b AS uuid) ORDER BY s.position LIMIT 1"),
        {"b": monde["bloc"]}).scalar())
    assert _natures_dans_l_ordre(monde["pg"], seance) == ["rehab", "training", "training"]

    base["accessories"][0]["rest"] = "90"
    r = _ecrire(monde, _COACH, base, alignWeek=True)
    assert r.status_code == 200, r.text[:300]
    assert _natures_dans_l_ordre(monde["pg"], seance) == ["rehab", "training", "training"]

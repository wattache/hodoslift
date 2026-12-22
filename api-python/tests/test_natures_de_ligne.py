"""À qui appartient une ligne : `rehab` au kiné ASSIGNÉ, le reste au coach.

Ce que ces specs gardent, par ordre d'importance :

  1. LE LIEN, pas le métier : c'est `athletes.kine_uid` qui donne la nature
     `rehab`. Sans kiné assigné, personne ne l'écrit ; un coach assigné aussi
     comme kiné écrit tout.
  2. TOUS LES GESTES : créer, modifier, changer de nature, dupliquer, déplacer,
     réordonner, supprimer. Une règle posée sur le seul PATCH laisse le coach
     retirer la ligne qu'il ne peut pas modifier.
  3. LES TROIS TABLES : la trame génère des lignes de séance, donc elle porte la
     même règle. Elle se remplace PAR NATURE : chacun y réécrit ses lignes, et
     celles de l'autre restent — même omises du corps, même retouchées dedans.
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
    # Le kiné a démarré son bloc à la première semaine : sans cela, aucune ligne
    # `rehab` ne s'écrit (`bloc_du_kine_non_demarre`, éprouvé plus bas).
    pg.execute(text("UPDATE training_weeks SET debut_de_bloc_kine = true WHERE number = 1"))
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
# LA TRAME — elle se remplace PAR NATURE : chacun ses lignes, celles de l'autre restent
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


def test_la_ligne_kine_que_le_corps_du_coach_porte_n_est_pas_ecrite(monde):
    """La trame se lit ENTIÈRE et se renvoie telle quelle : une ligne kiné dans le
    corps d'un coach n'est pas une faute, mais elle n'est pas à lui — rien ne
    s'écrit.

    MUTATION QUI ROUGIT : `ecrire_la_base` qui insère toutes les lignes reçues."""
    base = _trame()
    base["accessories"].append(_accessoire("LEG CURL", "J1", kind="rehab"))
    assert _ecrire(monde, _COACH, base).status_code == 200
    assert _accessoires(monde) == [("CURL", "training")]


def test_le_coach_reecrit_SA_trame_et_la_ligne_du_kine_reste(monde):
    """⚠️ LE CORPS DU COACH NE PORTE AUCUNE LIGNE KINÉ, et c'est justement ce qui
    l'effacerait si la trame se remplaçait en entier. Elle reste, EN TÊTE.

    MUTATION QUI ROUGIT : le `DELETE` de `ecrire_la_base` sans le filtre des natures."""
    _assigner(monde, _KINE)
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _ecrire(monde, _KINE, _base(accessories=[
        _accessoire("LEG CURL", "J1", kind="rehab")])).status_code == 200
    assert _accessoires(monde) == [("LEG CURL", "rehab"), ("CURL", "training")]

    retouchee = _trame()
    retouchee["accessories"] = [_accessoire("ROWING", "J1"), _accessoire("CURL", "J1")]
    assert _ecrire(monde, _COACH, retouchee).status_code == 200
    assert _accessoires(monde) == [("LEG CURL", "rehab"), ("ROWING", "training"), ("CURL", "training")]


def _meta(monde) -> tuple:
    return tuple(monde["pg"].execute(text(
        "SELECT day_split::text, s1_start_date::text FROM training_blocks WHERE id = CAST(:b AS uuid)"),
        {"b": monde["bloc"]}).one())


def test_le_kine_ecrit_SES_lignes_de_trame_et_rien_d_autre(monde):
    """Son corps peut tout porter — il renvoie ce qu'il a lu — : seules ses lignes
    `rehab` s'écrivent. Ni la ligne du coach qu'il aurait retouchée, ni la
    répartition des jours, ni les dates.

    MUTATIONS QUI ROUGISSENT : la méta écrite sans regarder la portée ;
    `ecrire_la_base` qui insère toutes les lignes reçues."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    _assigner(monde, _KINE)
    meta = _meta(monde)

    corps = _trame()
    corps.update(daySplit=[], s1StartDate="2030-01-07", s1EndDate="2030-01-13")
    corps["accessories"][0]["rest"] = "999"                    # la ligne du COACH, retouchée
    corps["accessories"].append(_accessoire("LEG CURL", "J1", kind="rehab"))
    corps["principles"] = []                                   # et ses principes, omis
    assert _ecrire(monde, _KINE, corps).status_code == 200

    assert _accessoires(monde) == [("LEG CURL", "rehab"), ("CURL", "training")]
    pg = monde["pg"]
    assert pg.execute(text("SELECT rest FROM training_base_accessories WHERE name = 'CURL'")).scalar() != "999"
    assert pg.execute(text("SELECT count(*) FROM training_base_principles")).scalar() == 1
    assert _meta(monde) == meta


def test_qui_porte_les_deux_roles_annonce_le_domaine_ou_il_travaille(monde):
    """LE RÔLE COMBINÉ. Il a droit aux trois natures : sans `natures`, enregistrer
    ses seules lignes kiné effacerait sa propre trame de coach.

    MUTATION QUI ROUGIT : `natures_visees` qui ignore ce que le corps annonce."""
    _assigner(monde, _COACH)
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    r = _ecrire(monde, _COACH, _base(accessories=[_accessoire("LEG CURL", "J1", kind="rehab")]),
                natures=["rehab"])
    assert r.status_code == 200, r.text[:300]
    assert _accessoires(monde) == [("LEG CURL", "rehab"), ("CURL", "training")]
    assert monde["pg"].execute(text("SELECT count(*) FROM training_base_principles")).scalar() == 1


def test_on_n_annonce_pas_une_nature_qui_n_est_pas_a_soi(monde):
    """MUTATION QUI ROUGIT : `natures_visees` sans `refuser_la_nature`."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    _assigner(monde, _KINE)
    assert _ecrire(monde, _KINE, _base(accessories=[
        _accessoire("LEG CURL", "J1", kind="rehab")])).status_code == 200
    _refuse(_ecrire(monde, _COACH, _base(), natures=["rehab"]))
    assert _accessoires(monde) == [("LEG CURL", "rehab"), ("CURL", "training")]


# --------------------------------------------------------------------------- #
# REPORTER LA TRAME SUR LA SEMAINE 1 — chacun SES lignes ; les séances sont au coach
# --------------------------------------------------------------------------- #

def _seances(monde) -> dict[str, str]:
    """nom → id des séances de la semaine 1."""
    return {nom: str(sid) for nom, sid in monde["pg"].execute(text(
        "SELECT s.name, s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id "
        "WHERE w.block_id = CAST(:b AS uuid) ORDER BY s.position"), {"b": monde["bloc"]}).all()}


def _lignes_de(monde, seance: str) -> list[tuple]:
    return [tuple(r) for r in monde["pg"].execute(text(
        "SELECT name, coalesce(kind, 'training'), rest FROM training_exercises "
        "WHERE session_id = CAST(:s AS uuid) ORDER BY position"), {"s": seance}).all()]


def _le_kine_demarre(monde) -> None:
    """Le kiné démarre son bloc par sa trame, telle qu'elle est — vide, souvent."""
    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]


def _le_kine_pose(monde, seance: str, nom: str = "LEG CURL") -> None:
    r = client_de(_KINE).post(f"/programs/p1/sessions/{seance}/exercises", headers=AUTH,
                              json={"name": nom, "kind": "rehab"})
    assert r.status_code == 201, r.text[:300]


def test_reporter_la_trame_reecrit_les_lignes_du_coach_et_laisse_celle_du_kine(monde):
    """Reporter rend la semaine 1 égale à ce que la trame génère. La ligne que le
    kiné y a posée n'est PAS dans la trame : sans la portée, le report la
    retirerait — et son aperçu l'annoncerait « retirée ».

    MUTATIONS QUI ROUGISSENT : `dans_la_portee` retiré de l'appariement
    (`aligner_la_semaine_1`) ; retiré de la référence de `week_diff`."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _generer(monde).status_code == 201
    _assigner(monde, _KINE)
    _le_kine_demarre(monde)
    j1 = _seances(monde)["J1"]
    _le_kine_pose(monde, j1)

    retouchee = _trame()
    retouchee["accessories"][0]["rest"] = "90"
    apercu = client_de(_COACH).post(f"/programs/p1/blocks/{monde['bloc']}/base/week-diff",
                                    headers=AUTH, json={"base": retouchee})
    assert apercu.status_code == 200, apercu.text[:300]
    assert apercu.json()["alignable"] is True
    # L'écart ne parle que des lignes du coach : rien de retiré, une réécrite.
    assert [s["removed"] for s in apercu.json()["diff"]["sessions"]] == [[]]
    assert [l["fields"] for l in apercu.json()["diff"]["sessions"][0]["lines"]] == [[], ["rest"]]

    r = _ecrire(monde, _COACH, retouchee, alignWeek=True)
    assert r.status_code == 200, r.text[:300]
    assert _lignes_de(monde, j1) == [("LEG CURL", "rehab", None), ("SQUAT", "training", None),
                                     ("CURL", "training", "90")]


def test_une_seance_que_la_trame_ne_genere_plus_reste_tant_qu_elle_porte_une_ligne_du_kine(monde):
    """Le coach retire un jour de sa répartition : ses lignes partent, la séance
    reste avec ce que le kiné y a programmé.

    MUTATION QUI ROUGIT : toutes les séances en trop supprimées, sans regarder
    ce qu'elles portent hors de la portée."""
    deux_jours = _base(
        daySplit=[{"day": "J1", "tiers": {"SQUAT": 1}}, {"day": "J2", "tiers": {"SQUAT": 2}}],
        selectedPrincipaux=["SQUAT"],
        principles=[_principe("SQUAT", 1, weight="100"), _principe("SQUAT", 2, weight="80")],
        accessories=[_accessoire("CURL", "J2")])
    assert _ecrire(monde, _COACH, deux_jours).status_code == 200
    assert _generer(monde).status_code == 201
    _assigner(monde, _KINE)
    _le_kine_demarre(monde)
    j2 = _seances(monde)["J2"]
    _le_kine_pose(monde, j2)

    un_jour = _base(daySplit=[{"day": "J1", "tiers": {"SQUAT": 1}}], selectedPrincipaux=["SQUAT"],
                    principles=[_principe("SQUAT", 1, weight="100")], accessories=[])
    r = _ecrire(monde, _COACH, un_jour, alignWeek=True)
    assert r.status_code == 200, r.text[:300]
    assert _seances(monde).get("J2") == j2
    assert _lignes_de(monde, j2) == [("LEG CURL", "rehab", None)]


def _trame_du_kine(*lignes: tuple[str, str]) -> dict:
    """Le corps du kiné : ses accessoires `rehab`, (nom, jour). Le reste de la
    trame ne s'écrit pas depuis lui."""
    return _base(accessories=[_accessoire(nom, jour, kind="rehab") for nom, jour in lignes])


def _apercu(monde, uid: str, base: dict, **corps) -> dict:
    r = client_de(uid).post(f"/programs/p1/blocks/{monde['bloc']}/base/week-diff",
                            headers=AUTH, json={"base": base, **corps})
    assert r.status_code == 200, r.text[:300]
    return r.json()


def _jours(*rangs: int) -> dict:
    """La trame du coach sur ces jours : un SQUAT par jour, au tier du jour."""
    return _base(daySplit=[{"day": f"J{n}", "tiers": {"SQUAT": n}} for n in rangs],
                 selectedPrincipaux=["SQUAT"],
                 principles=[_principe("SQUAT", n, weight="100") for n in rangs],
                 accessories=[_accessoire("CURL", "J1")])


def test_le_kine_reporte_SES_lignes_et_ne_touche_a_aucune_seance(monde):
    """Le kiné reporte sa trame comme le coach la sienne. La semaine garde SES
    séances : celle que le coach a ajoutée à la main reste, l'ordre qu'il leur a
    donné aussi ; celle que la trame génère et que la semaine n'a pas encore
    n'est pas créée — sa ligne attend le report du coach.

    MUTATIONS QUI ROUGISSENT : `porte_les_seances` qui répond toujours oui (la
    séance du coach part, J3 naît) ; le rang des séances posé par le report du
    kiné ; l'aperçu rendu depuis la trame au lieu de la semaine (J3 y figure)."""
    assert _ecrire(monde, _COACH, _jours(1, 2)).status_code == 200
    assert _generer(monde).status_code == 201
    coach = client_de(_COACH)
    semaine = str(monde["pg"].execute(text(
        "SELECT id FROM training_weeks WHERE block_id = CAST(:b AS uuid)"), {"b": monde["bloc"]}).scalar())
    bonus = coach.post(f"/programs/p1/weeks/{semaine}/sessions", headers=AUTH, json={"name": "BONUS"}).json()["id"]
    nees = _seances(monde)
    assert coach.put(f"/programs/p1/weeks/{semaine}/sessions/order", headers=AUTH,
                     json={"ids": [bonus, nees["J2"], nees["J1"]]}).status_code == 200
    # La trame du coach gagne un jour, qu'il n'a pas reporté.
    trois_jours = _jours(1, 2, 3)
    assert _ecrire(monde, _COACH, trois_jours).status_code == 200
    _assigner(monde, _KINE)
    _le_kine_demarre(monde)

    sienne = {**trois_jours, "accessories": [
        *trois_jours["accessories"], *_trame_du_kine(("LEG CURL", "J1"), ("ROWING", "J3"))["accessories"]]}
    apercu = _apercu(monde, _KINE, sienne)
    assert apercu["alignable"] is True
    # L'aperçu du kiné est LA SEMAINE, telle qu'elle sera : ses séances, dans son
    # ordre, avec les lignes que le coach y a. Sa ligne de J1 s'y ajoute ; celle
    # de J3 n'y figure pas — la semaine n'a pas cette séance, elle attend le coach.
    assert [s["name"] for s in apercu["week"]["sessions"]] == ["BONUS", "J2", "J1"]
    assert [[l["name"] for l in s["exercises"]] for s in apercu["week"]["sessions"]] == [
        [], ["SQUAT"], ["LEG CURL", "SQUAT", "CURL"]]
    assert [[l["added"] for l in s["lines"]] for s in apercu["diff"]["sessions"]] == [
        [], [False], [True, False, False]]
    assert [s["added"] for s in apercu["diff"]["sessions"]] == [False, False, False]
    assert apercu["diff"]["removedSessions"] == []

    r = _ecrire(monde, _KINE, sienne, alignWeek=True)
    assert r.status_code == 200, r.text[:300]
    assert list(_seances(monde).items()) == [("BONUS", bonus), ("J2", nees["J2"]), ("J1", nees["J1"])]
    # Leurs RANGS non plus : renumérotées sans celle du coach, deux séances se disputeraient le même.
    assert [rang for (rang,) in monde["pg"].execute(text(
        "SELECT position FROM training_sessions WHERE week_id = CAST(:w AS uuid) ORDER BY position"),
        {"w": semaine}).all()] == [0, 1, 2]
    assert [(n, k) for n, k, _ in _lignes_de(monde, nees["J1"])] == [
        ("LEG CURL", "rehab"), ("SQUAT", "training"), ("CURL", "training")]
    assert _accessoires(monde) == [("LEG CURL", "rehab"), ("ROWING", "rehab"), ("CURL", "training")]
    # Reporté, l'écart est vide : rien ne réclame un second report.
    assert _apercu(monde, _KINE, sienne)["diff"]["changed"] is False


def test_le_report_du_kine_retire_la_ligne_qu_il_a_sortie_de_sa_trame(monde):
    """Le report rend SES lignes égales à sa trame, dans les deux sens : ce qu'il
    en retire part de la semaine, et la ligne du coach à côté ne bouge pas.

    MUTATION QUI ROUGIT : les lignes en trop gardées quand la portée est celle du kiné."""
    _assigner(monde, _KINE)
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _ecrire(monde, _KINE, _trame_du_kine(("LEG CURL", "J1"), ("ROWING", "J1"))).status_code == 200
    assert _generer(monde).status_code == 201
    assert client_de(_KINE).post(f"/programs/p1/blocks/{monde['bloc']}/generate-week",
                                 headers=AUTH).status_code == 201
    j1 = _seances(monde)["J1"]
    assert [n for n, _, _ in _lignes_de(monde, j1)] == ["LEG CURL", "ROWING", "SQUAT", "CURL"]

    r = _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1")), alignWeek=True)
    assert r.status_code == 200, r.text[:300]
    assert [(n, k) for n, k, _ in _lignes_de(monde, j1)] == [
        ("ROWING", "rehab"), ("SQUAT", "training"), ("CURL", "training")]


# --------------------------------------------------------------------------- #
# GÉNÉRER LA SEMAINE 1 — chacun pose SES lignes, dans l'ordre qu'il veut
# --------------------------------------------------------------------------- #

def _generer_par(monde, uid: str, **corps):
    return client_de(uid).post(f"/programs/p1/blocks/{monde['bloc']}/generate-week", headers=AUTH,
                               **({"json": corps} if corps else {}))


def _ids_de(monde, seance: str) -> dict[str, str]:
    return {nom: str(i) for nom, i in monde["pg"].execute(text(
        "SELECT name, id FROM training_exercises WHERE session_id = CAST(:s AS uuid)"), {"s": seance}).all()}


def _les_deux_trames(monde) -> None:
    _assigner(monde, _KINE)
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _ecrire(monde, _KINE, _trame_du_kine(("LEG CURL", "J1"))).status_code == 200


def test_le_coach_genere_ses_lignes_puis_le_kine_les_siennes(monde):
    """Le coach génère : sa séance, SANS la ligne du kiné que la trame porte. Le
    kiné génère ensuite : sa ligne rejoint la séance, en tête, et celles du coach
    gardent leur identité. Une seconde génération de l'un ou de l'autre est refusée.

    MUTATIONS QUI ROUGISSENT : `dans_la_portee` retiré de `creer_seances` (la
    ligne du kiné naît avec celles du coach) ; la semaine refusée dès qu'elle
    porte une séance (le kiné ne génère plus) ; la garde `deja` retirée."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    j1 = _seances(monde)["J1"]
    assert [(n, k) for n, k, _ in _lignes_de(monde, j1)] == [("SQUAT", "training"), ("CURL", "training")]
    du_coach = _ids_de(monde, j1)

    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert _seances(monde) == {"J1": j1}
    assert [(n, k) for n, k, _ in _lignes_de(monde, j1)] == [
        ("LEG CURL", "rehab"), ("SQUAT", "training"), ("CURL", "training")]
    assert {n: i for n, i in _ids_de(monde, j1).items() if n != "LEG CURL"} == du_coach
    # La réponse est la semaine ENTIÈRE, telle qu'elle existe.
    assert [l["name"] for l in r.json()["sessions"][0]["exercises"]] == ["LEG CURL", "SQUAT", "CURL"]

    refus = _generer_par(monde, _COACH)
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "semaine_deja_remplie"
    # Le kiné qui génère à nouveau REMPLACE son bloc : la même semaine, rien en double.
    assert _generer_par(monde, _KINE).status_code == 201
    assert len(_lignes_de(monde, j1)) == 3


def test_le_kine_genere_le_premier_et_la_generation_du_coach_pose_son_bloc(monde):
    """L'ordre inverse. Le kiné ne crée pas de semaine : sa semaine 1 n'existe pas,
    son bloc est PRÉVU à sa date. Le coach génère : la semaine naît, et le bloc
    prévu s'y pose dans la même écriture — sa ligne en tête de la séance du coach.

    MUTATIONS QUI ROUGISSENT : `generate-week` du coach sans `poser_le_bloc_kine_prevu`
    (la séance n'a que les lignes du coach) ; le kiné qui crée la semaine (une
    séance existe après sa génération)."""
    _les_deux_trames(monde)
    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert r.json() == {"plannedStart": "2026-09-07"}
    assert _seances(monde) == {}

    r = _generer_par(monde, _COACH)
    assert r.status_code == 201, r.text[:300]
    j1 = _seances(monde)["J1"]
    assert [(n, k) for n, k, _ in _lignes_de(monde, j1)] == [
        ("LEG CURL", "rehab"), ("SQUAT", "training"), ("CURL", "training")]
    assert r.json()["kineNumber"] == 1
    assert monde["pg"].execute(text("SELECT count(*) FROM blocs_kine_prevus")).scalar() == 0


def test_qui_porte_les_deux_roles_genere_le_domaine_qu_il_annonce(monde):
    """LE RÔLE COMBINÉ a droit aux trois natures : sans rien annoncer il génère
    tout, et il annonce un domaine pour n'en poser qu'un.

    MUTATION QUI ROUGIT : `generate_week` qui ignore `natures`."""
    _assigner(monde, _COACH)
    base = _trame()
    base["accessories"].append(_accessoire("LEG CURL", "J1", kind="rehab"))
    assert _ecrire(monde, _COACH, base).status_code == 200

    # Annoncé kiné, il démarre un bloc du kiné : prévu, la semaine n'existe pas.
    assert _generer_par(monde, _COACH, natures=["rehab"]).json() == {"plannedStart": "2026-09-07"}
    assert _seances(monde) == {}
    assert _generer_par(monde, _COACH, natures=["training", "warmup"]).status_code == 201
    j1 = _seances(monde)["J1"]
    assert [n for n, _, _ in _lignes_de(monde, j1)] == ["LEG CURL", "SQUAT", "CURL"]


def test_on_ne_genere_pas_les_lignes_d_un_autre(monde):
    """MUTATION QUI ROUGIT : `generate_week` sans `natures_visees`."""
    _les_deux_trames(monde)
    _refuse(_generer_par(monde, _KINE, natures=["training"]))
    _refuse(_generer_par(monde, _COACH, natures=["rehab"]))
    assert _seances(monde) == {}


def _semaine_de(monde, numero: int) -> dict[str, str]:
    """nom → id des séances de la semaine `numero` du bloc."""
    return {nom: str(sid) for nom, sid in monde["pg"].execute(text(
        "SELECT s.name, s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id "
        "WHERE w.block_id = CAST(:b AS uuid) AND w.number = :n ORDER BY s.position"),
        {"b": monde["bloc"], "n": numero}).all()}


def _entamer(monde, seance: str, nom: str) -> None:
    """L'athlète note un ressenti : la semaine est commencée."""
    monde["pg"].execute(text(
        "UPDATE training_exercises SET felt_rpe = '8' WHERE session_id = CAST(:s AS uuid) AND name = :n"),
        {"s": seance, "n": nom})


def test_le_kine_qui_genere_pendant_la_semaine_1_demarre_a_la_suivante_par_les_dates(monde, jour):
    """LA SEMAINE 1 DU KINÉ SUIT LA SEMAINE EN COURS, PAR LES DATES. Pendant S1, elle
    est S2 ; absente, son bloc est prévu au 14/09. « + Semaine » du coach la crée :
    ses lignes y arrivent, la semaine en cours ne bouge pas.

    MUTATIONS QUI ROUGISSENT : la semaine visée prise sans regarder aujourd'hui
    (prévu au 07/09, ses lignes dans S1) ; `next-week` sans `poser_le_bloc_kine_prevu`
    (S2 sans sa ligne)."""
    jour("2026-09-09")
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    s1 = _semaine_de(monde, 1)["J1"]
    avant = _lignes_de(monde, s1)

    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert r.json() == {"plannedStart": "2026-09-14"}
    assert _semaines(monde) == 1

    r = client_de(_COACH).post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["startDate"], r.json()["kineNumber"]) == ("2026-09-14", 1)
    assert _lignes_de(monde, s1) == avant
    assert [(n, k) for n, k, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == [
        ("LEG CURL", "rehab"), ("SQUAT", "training"), ("CURL", "training")]


def test_des_repetitions_notees_sans_ressenti_ouvrent_la_semaine(monde):
    """Commencée dès que l'athlète a noté QUELQUE CHOSE : des répétitions sans RPE
    suffisent, même si la trace du suivi ne les voit pas.

    MUTATION QUI ROUGIT : `_commencee` réduite à la trace (le kiné vise la semaine 1)."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    monde["pg"].execute(text(
        "UPDATE training_exercises SET reps_done = '5' WHERE session_id = CAST(:s AS uuid) AND name = 'SQUAT'"),
        {"s": _semaine_de(monde, 1)["J1"]})
    apercu = _apercu(monde, _KINE, _trame_du_kine(("LEG CURL", "J1")))
    assert (apercu["targetWeek"], apercu["generable"]) == (2, True)


def test_le_coach_garde_la_semaine_1_du_bloc_meme_entamee(monde):
    """La semaine 1 du COACH est celle du bloc : sa trame la date et en fixe les
    séances. Créée à la main, elle a reçu le bloc prévu du kiné, l'athlète l'a
    entamée : le coach n'y génère plus, et ne glisse pas en semaine 2 pour autant.

    MUTATIONS QUI ROUGISSENT : la règle du kiné appliquée au coach (201, une
    semaine 2) ; `POST /weeks` sans `poser_le_bloc_kine_prevu` (rien à entamer)."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _KINE).status_code == 201
    r = client_de(_COACH).post(f"/programs/p1/blocks/{monde['bloc']}/weeks", headers=AUTH, json={
        "startDate": "2026-09-07", "endDate": "2026-09-13", "sessions": [{"name": "J1", "exercises": []}]})
    assert r.status_code == 201, r.text[:300]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 1)["J1"])] == ["LEG CURL"]
    _entamer(monde, _semaine_de(monde, 1)["J1"], "LEG CURL")

    refus = _generer_par(monde, _COACH)
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "semaine_non_alignable"
    assert _semaines(monde) == 1
    apercu = _apercu(monde, _COACH, _trame())
    assert (apercu["targetWeek"], apercu["generable"], apercu["alignable"]) == (1, False, False)


def test_le_kine_pose_ses_lignes_dans_la_semaine_que_le_coach_a_deja_creee(monde, jour):
    """La semaine qui suit la semaine en cours existe déjà : le kiné y AJOUTE ses
    lignes, en tête, au lieu d'en créer une de plus. Puis il reporte sa trame sur ELLE.

    MUTATION QUI ROUGIT : `aligner_la_semaine_1` qui vise toujours la semaine 1 du bloc."""
    jour("2026-09-09")
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    _entamer(monde, _semaine_de(monde, 1)["J1"], "SQUAT")
    assert client_de(_COACH).post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH).status_code == 201

    apercu = _apercu(monde, _KINE, _trame_du_kine(("LEG CURL", "J1")))
    assert (apercu["targetWeek"], apercu["generable"]) == (2, True)
    assert _generer_par(monde, _KINE).status_code == 201
    assert _semaines(monde) == 2
    s2 = _semaine_de(monde, 2)["J1"]
    assert [n for n, _, _ in _lignes_de(monde, s2)] == ["LEG CURL", "SQUAT", "CURL"]

    apercu = _apercu(monde, _KINE, _trame_du_kine(("ROWING", "J1")))
    assert (apercu["targetWeek"], apercu["alignable"]) == (2, True)
    assert _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1")), alignWeek=True).status_code == 200
    assert [n for n, _, _ in _lignes_de(monde, s2)] == ["ROWING", "SQUAT", "CURL"]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 1)["J1"])] == ["SQUAT", "CURL"]


def test_plus_semaine_ne_prolonge_que_les_lignes_de_celui_qui_appuie(monde):
    """DEUX PROGRAMMATIONS INDÉPENDANTES dans des semaines communes. Le premier à
    appuyer sur « + Semaine » y met SES lignes ; l'autre y ajoute les siennes au
    lieu d'en créer une de plus. Seul le coach crée : la semaine du kiné attend
    la sienne. Le coach ne recopie plus le kiné.

    MUTATIONS QUI ROUGISSENT : `semaine_suivante` sur le bloc entier (le coach
    recopie le kiné) ; la semaine suivante toujours créée (une semaine 3 de trop,
    par le coach puis par le kiné)."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    assert _generer_par(monde, _KINE).status_code == 201

    def plus_semaine(uid: str):
        r = client_de(uid).post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH)
        assert r.status_code == 201, r.text[:300]
        return r.json()

    assert [l["name"] for l in plus_semaine(_COACH)["sessions"][0]["exercises"]] == ["SQUAT", "CURL"]
    lue = plus_semaine(_KINE)
    assert lue["weekNumber"] == 2 and _semaines(monde) == 2
    assert [l["name"] for l in lue["sessions"][0]["exercises"]] == ["LEG CURL", "SQUAT", "CURL"]

    # Dans l'autre ordre : le kiné ne crée pas, sa semaine attend celle du coach.
    assert plus_semaine(_KINE) == {"plannedStart": "2026-09-21"}
    assert _semaines(monde) == 2
    assert [l["name"] for l in plus_semaine(_COACH)["sessions"][0]["exercises"]] == ["LEG CURL", "SQUAT", "CURL"]
    assert _semaines(monde) == 3

    # La semaine 1 de chacun est suivie de ses lignes : la trame ne s'y reporte plus.
    j1 = _semaine_de(monde, 1)["J1"]
    avant = _lignes_de(monde, j1)
    r = _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1")), alignWeek=True)
    assert r.status_code == 409, r.text[:300]
    assert r.json()["code"] == "semaine_non_alignable"
    assert _lignes_de(monde, j1) == avant


def test_qui_porte_les_deux_roles_prolonge_le_domaine_qu_il_annonce(monde):
    """LE RÔLE COMBINÉ (William) : « + Semaine » en mode Coach ne prolonge que
    l'entraînement, en mode Kiné que le rehab — chacun dans la même semaine 2.
    Et un kiné n'annonce pas l'entraînement.

    MUTATION QUI ROUGIT : `create_next_week` qui ignore `natures` (le mode Coach
    recopie aussi la ligne kiné)."""
    _assigner(monde, _COACH)
    base = _trame()
    base["accessories"].append(_accessoire("LEG CURL", "J1", kind="rehab"))
    assert _ecrire(monde, _COACH, base).status_code == 200
    assert _generer_par(monde, _COACH).status_code == 201

    def plus_semaine(uid: str, natures: list[str]):
        return client_de(uid).post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH,
                                   json={"natures": natures})

    r = plus_semaine(_COACH, ["training", "warmup"])
    assert r.status_code == 201, r.text[:300]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["SQUAT", "CURL"]
    assert plus_semaine(_COACH, ["rehab"]).status_code == 201
    assert _semaines(monde) == 2
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]

    _assigner(monde, _KINE)
    _refuse(plus_semaine(_KINE, ["training"]))
    assert _semaines(monde) == 2


def test_le_kine_qui_ne_prolonge_pas_arrete_ses_exercices(monde):
    """Le coach prolonge seul : la semaine 2 n'a que ses lignes, et le kiné garde
    sa semaine 1 — sa trame s'y reporte encore.

    MUTATION QUI ROUGIT : « suivie » comptée sur les lignes de tout le monde."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    assert _generer_par(monde, _KINE).status_code == 201
    assert client_de(_COACH).post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH).status_code == 201
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["SQUAT", "CURL"]

    assert _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1")), alignWeek=True).status_code == 200
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 1)["J1"])] == ["ROWING", "SQUAT", "CURL"]


# --------------------------------------------------------------------------- #
# LA VIE COMMUNE DE LA SEMAINE — ce que la génération par nature ne doit pas casser
# --------------------------------------------------------------------------- #

def _groupes_de(monde, seance: str) -> dict[str, str | None]:
    return {nom: groupe for nom, groupe in monde["pg"].execute(text(
        "SELECT name, group_id FROM training_exercises WHERE session_id = CAST(:s AS uuid)"), {"s": seance}).all()}


def _semaines(monde) -> int:
    return monde["pg"].execute(text(
        "SELECT count(*) FROM training_weeks WHERE block_id = CAST(:b AS uuid)"), {"b": monde["bloc"]}).scalar()


def test_le_coach_sans_kine_genere_comme_avant_meme_si_sa_trame_porte_une_ligne_kine(monde):
    """L'ATHLÈTE SANS KINÉ, et un appel SANS corps — celui d'un front resté en
    cache. Le coach génère ses lignes ; une ligne `rehab` héritée dans la trame
    n'est à personne : elle n'est pas générée, elle ne bloque rien, et l'aperçu
    du coach ne la réclame pas à chaque visite.

    MUTATION QUI ROUGIT : l'écart du coach calculé sur la trame entière."""
    base = _trame()
    assert _ecrire(monde, _COACH, base).status_code == 200
    monde["pg"].execute(text(
        "INSERT INTO training_base_accessories (block_id, position, day, name, kind) "
        "VALUES (CAST(:b AS uuid), 99, 'J1', 'LEG CURL', 'rehab')"), {"b": monde["bloc"]})

    assert _generer_par(monde, _COACH).status_code == 201
    j1 = _seances(monde)["J1"]
    assert [(n, k) for n, k, _ in _lignes_de(monde, j1)] == [("SQUAT", "training"), ("CURL", "training")]
    assert ("LEG CURL", "rehab") in _accessoires(monde)

    lue = client_de(_COACH).get("/programs/p1/training", headers=AUTH).json()
    trame_lue = next(b for m in lue["macros"] for b in m["blocks"] if b["id"] == monde["bloc"])["base"]
    apercu = _apercu(monde, _COACH, trame_lue)
    assert apercu["alignable"] is True
    assert apercu["diff"]["changed"] is False


def test_les_marques_du_coach_tombent_sur_SES_lignes_quand_le_kine_est_dans_la_trame(monde):
    """La ligne du kiné est EN TÊTE de la séance de l'aperçu. L'écran lit la marque
    d'une ligne par son rang : une liste réduite aux lignes du coach poserait
    « repos modifié » sur le SQUAT au lieu du CURL.

    MUTATION QUI ROUGIT : l'écart rendu sur les seules lignes de la portée."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    assert _generer_par(monde, _KINE).status_code == 201

    retouchee = _trame()
    retouchee["accessories"] = [_accessoire("LEG CURL", "J1", kind="rehab"), _accessoire("CURL", "J1", rest="90")]
    apercu = _apercu(monde, _COACH, retouchee)
    assert [l["name"] for l in apercu["week"]["sessions"][0]["exercises"]] == ["LEG CURL", "SQUAT", "CURL"]
    assert [l["fields"] for l in apercu["diff"]["sessions"][0]["lines"]] == [[], [], ["rest"]]


def test_l_ecart_entre_deux_trames_est_aligne_sur_l_apercu_lui_aussi(monde):
    """Sans semaine 1, l'aperçu compare la trame retouchée à celle d'avant
    (`reference`) : même forme, même alignement sur la semaine entière.

    MUTATION QUI ROUGIT : l'écart rendu sur les seules lignes de la portée."""
    _les_deux_trames(monde)
    avant = _trame()
    avant["accessories"] = [_accessoire("LEG CURL", "J1", kind="rehab"), _accessoire("CURL", "J1")]
    apres = _trame()
    apres["accessories"] = [_accessoire("LEG CURL", "J1", kind="rehab"), _accessoire("CURL", "J1", rest="90")]

    apercu = _apercu(monde, _COACH, apres, reference=avant)
    assert apercu["alignable"] is False
    assert [l["fields"] for l in apercu["diff"]["sessions"][0]["lines"]] == [[], [], ["rest"]]
    # Et la retouche que le kiné ferait à SA ligne n'est pas un écart pour le coach.
    apres["accessories"][0]["rest"] = "45"
    assert [l["fields"] for l in _apercu(monde, _COACH, apres, reference=avant)["diff"]["sessions"][0]["lines"]] == [
        [], [], ["rest"]]


def test_le_bloc_prevu_se_pose_dans_les_seances_que_le_coach_a_reparties(monde):
    """Le kiné a prévu son bloc avant que la semaine existe. Le coach la génère sur
    deux jours : chaque ligne du kiné rejoint SON jour, et le jour où il n'a rien
    ne reçoit que les lignes du coach.

    MUTATION QUI ROUGIT : la pose qui verse les lignes du kiné dans la première
    séance au lieu de les apparier par jour."""
    _assigner(monde, _KINE)
    assert _ecrire(monde, _COACH, _jours(1, 2)).status_code == 200
    assert _ecrire(monde, _KINE, _trame_du_kine(("LEG CURL", "J2"))).status_code == 200

    assert _generer_par(monde, _KINE).json() == {"plannedStart": "2026-09-07"}
    assert _generer_par(monde, _COACH).status_code == 201
    nees = _seances(monde)
    assert list(nees) == ["J1", "J2"]
    assert [n for n, _, _ in _lignes_de(monde, nees["J1"])] == ["SQUAT", "CURL"]
    assert [n for n, _, _ in _lignes_de(monde, nees["J2"])] == ["LEG CURL", "SQUAT"]


def test_un_bi_set_reste_lie_quand_ses_lignes_rejoignent_la_semaine_de_l_autre(monde):
    """Les deux lignes d'un bi-set posées par la SECONDE génération gardent leur
    lien, et n'en prêtent pas aux lignes de l'autre. Dans les deux ordres.

    MUTATION QUI ROUGIT : l'étiquette de groupe effacée des lignes créées par le report."""
    _assigner(monde, _KINE)
    du_coach = _trame()
    du_coach["accessories"] = [_accessoire("CURL", "J1", groupId="c"), _accessoire("ROWING", "J1", groupId="c")]
    du_kine = _base(accessories=[_accessoire("LEG CURL", "J1", kind="rehab", groupId="k"),
                                 _accessoire("STRAIGHT LEG RAISE", "J1", kind="rehab", groupId="k")])
    assert _ecrire(monde, _COACH, du_coach).status_code == 200
    assert _ecrire(monde, _KINE, du_kine).status_code == 200

    assert _generer_par(monde, _COACH).status_code == 201
    assert _generer_par(monde, _KINE).status_code == 201
    groupes = _groupes_de(monde, _seances(monde)["J1"])
    assert groupes["LEG CURL"] and groupes["LEG CURL"] == groupes["STRAIGHT LEG RAISE"]
    assert groupes["CURL"] and groupes["CURL"] == groupes["ROWING"]
    assert groupes["LEG CURL"] != groupes["CURL"]
    assert groupes["SQUAT"] is None


def test_sans_semaine_datee_le_kine_prevoit_au_lundi_suivant(monde):
    """Les dates sont au coach, et le kiné ne crée pas de semaine : sans aucune
    semaine datée, son bloc est prévu au lundi qui suit, et rien ne naît.

    MUTATION QUI ROUGIT : le kiné qui fait naître une semaine sans dates."""
    _assigner(monde, _KINE)
    assert _ecrire(monde, _COACH, _trame(s1StartDate="", s1EndDate="")).status_code == 200
    assert _ecrire(monde, _KINE, _trame_du_kine(("LEG CURL", "J1"))).status_code == 200
    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert r.json() == {"plannedStart": "2026-09-07"}
    assert _semaines(monde) == 0


def test_le_report_du_kine_laisse_sa_ligne_dans_une_seance_que_la_trame_ne_connait_pas(monde):
    """Son report ne porte que sur les séances que la trame et la semaine ont en
    commun. La ligne qu'il a posée à la main dans une séance ajoutée par le coach
    — hors de toute trame — n'est ni retirée, ni déplacée vers un jour de la trame.

    MUTATION QUI ROUGIT : toutes les séances de la semaine comparées à la trame."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _generer(monde).status_code == 201
    _assigner(monde, _KINE)
    _le_kine_demarre(monde)
    semaine = str(monde["pg"].execute(text(
        "SELECT id FROM training_weeks WHERE block_id = CAST(:b AS uuid)"), {"b": monde["bloc"]}).scalar())
    bonus = client_de(_COACH).post(f"/programs/p1/weeks/{semaine}/sessions", headers=AUTH,
                                   json={"name": "BONUS"}).json()["id"]
    _le_kine_pose(monde, bonus)

    r = _ecrire(monde, _KINE, _trame_du_kine(("LEG CURL", "J1")), alignWeek=True)
    assert r.status_code == 200, r.text[:300]
    assert [(n, k) for n, k, _ in _lignes_de(monde, bonus)] == [("LEG CURL", "rehab")]
    assert [n for n, _, _ in _lignes_de(monde, _seances(monde)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]


def test_seuls_le_coach_et_le_kine_de_l_athlete_generent(monde):
    """L'athlète lui-même, et le kiné d'un AUTRE athlète, ne génèrent rien.

    MUTATION QUI ROUGIT : `athlete` ajouté au mode `coach` (`authz._MODES`)."""
    _les_deux_trames(monde)
    pg = monde["pg"]
    pg.execute(text("INSERT INTO users (uid, email) VALUES ('ath-1','a1@x.fr'), ('kine-2','k2@x.fr')"))
    pg.execute(text("INSERT INTO kines (uid) VALUES ('kine-2')"))
    pg.execute(text("UPDATE athletes SET user_uid = 'ath-1'"))
    for uid in ("ath-1", "kine-2"):
        r = _generer_par(monde, uid)
        assert r.status_code == 403, (uid, r.text[:200])
    assert _semaines(monde) == 0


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


def test_le_kine_ne_redate_pas_les_semaines(monde):
    """Le calendrier du bloc suit la trame du COACH, dans la même requête : un
    corps du kiné qui porterait des dates ne décale rien.

    MUTATION QUI ROUGIT : `redater_les_semaines` appelé sans regarder la portée."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _generer(monde).status_code == 201
    _assigner(monde, _KINE)
    pg = monde["pg"]
    semaine, debut = pg.execute(text(
        "SELECT id::text, start_date::text FROM training_weeks WHERE block_id = CAST(:b AS uuid)"),
        {"b": monde["bloc"]}).one()
    r = _ecrire(monde, _KINE, _base(accessories=[_accessoire("LEG CURL", "J1", kind="rehab")]),
                weekDates=[{"weekId": semaine, "startDate": "2030-01-07", "endDate": "2030-01-13"}])
    assert r.status_code == 200, r.text[:300]
    assert pg.execute(text("SELECT start_date::text FROM training_weeks WHERE id = CAST(:w AS uuid)"),
                      {"w": semaine}).scalar() == debut


# --------------------------------------------------------------------------- #
# LA CHARPENTE — au coach ; le kiné crée une semaine, par la trame
# --------------------------------------------------------------------------- #

def _charpente(conn) -> dict:
    """Un objet de chaque niveau de p1, et le compte de chacun — le témoin."""
    un = lambda sql: str(conn.execute(text(sql)).scalar())
    return {
        "macro": un("SELECT id FROM training_macros WHERE program_id = 'p1' ORDER BY number LIMIT 1"),
        "bloc": un("SELECT b.id FROM training_blocks b JOIN training_macros m ON m.id = b.macro_id "
                   "WHERE m.program_id = 'p1' ORDER BY b.number LIMIT 1"),
        "semaine": un("SELECT w.id FROM training_weeks w JOIN training_blocks b ON b.id = w.block_id "
                      "JOIN training_macros m ON m.id = b.macro_id WHERE m.program_id = 'p1' "
                      "ORDER BY w.number LIMIT 1"),
        "seance": un("SELECT s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id "
                     "JOIN training_blocks b ON b.id = w.block_id JOIN training_macros m ON m.id = b.macro_id "
                     "WHERE m.program_id = 'p1' ORDER BY s.position LIMIT 1"),
    }


def _comptes(conn) -> tuple:
    return tuple(conn.execute(text(
        "SELECT (SELECT count(*) FROM training_macros), (SELECT count(*) FROM training_blocks), "
        "(SELECT count(*) FROM training_weeks), (SELECT count(*) FROM training_sessions), "
        "(SELECT count(*) FROM training_exercises), (SELECT count(*) FROM block_objectives)")).one())


# (geste, méthode, chemin, corps) — CHAQUE route de la charpente, une par une : une
# route oubliée sous l'ancienne porte ferait tomber SA case, pas les autres.
_CHARPENTE = [
    ("créer un macro", "post", "/macros", {"name": "M"}),
    ("renommer un macro", "patch", "/macros/{macro}", {"name": "VOLÉ"}),
    ("supprimer un macro", "delete", "/macros/{macro}", None),
    ("créer un bloc", "post", "/macros/{macro}/blocks", {"name": "B"}),
    ("renommer un bloc", "patch", "/blocks/{bloc}", {"name": "VOLÉ"}),
    ("supprimer un bloc", "delete", "/blocks/{bloc}", None),
    ("remplacer les objectifs", "put", "/blocks/{bloc}/objectives", {"objectives": []}),
    ("créer une semaine LIBRE", "post", "/blocks/{bloc}/weeks", {"weekNumber": 9, "sessions": []}),
    ("remplir une semaine", "put", "/weeks/{semaine}/content", {"sessions": []}),
    ("supprimer une semaine", "delete", "/weeks/{semaine}", None),
    ("créer une séance", "post", "/weeks/{semaine}/sessions", {"name": "J9"}),
    ("supprimer une séance", "delete", "/sessions/{seance}", None),
    ("réordonner les séances", "put", "/weeks/{semaine}/sessions/order", {"ids": []}),
    ("faire rédiger la trame", "post", "/blocks/{bloc}/base/proposal", {"text": "x", "base": {}}),
]


@pytest.mark.parametrize("geste", _CHARPENTE, ids=[g[0] for g in _CHARPENTE])
def test_la_charpente_du_programme_est_au_coach(arbre, geste):
    """Macros, blocs, séances, et tout ce qui supprime ou crée LIBREMENT : le
    kiné de l'athlète y lit tout et n'y écrit rien. Rien ne bouge.

    MUTATION QUI ROUGIT : `kine` remis dans le mode `coach_seul` (`authz._MODES`)."""
    _, methode, chemin, corps = geste
    ids = _charpente(arbre)
    avant = _comptes(arbre)
    r = getattr(client_de(_KINE), methode)(
        "/programs/p1" + chemin.format(**ids), headers=AUTH, **({"json": corps} if corps is not None else {}))
    assert r.status_code == 403, r.text[:300]
    assert r.json()["code"] == "programme_hors_perimetre"
    assert _comptes(arbre) == avant


def test_le_kine_cree_une_semaine_par_la_trame(monde):
    """Les DEUX gestes qui tirent ses lignes de la trame lui restent : démarrer son
    bloc, et ajouter la semaine suivante. Une semaine née ainsi suit la
    répartition des jours du coach — c'est ce qui la distingue d'une création libre.

    MUTATION QUI ROUGIT : `generate_week` ou `create_next_week` passée sous `coach_seul`."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    _assigner(monde, _KINE)
    kine = client_de(_KINE)
    assert _ecrire(monde, _KINE, _trame_du_kine(("LEG CURL", "J1"))).status_code == 200

    r = kine.post(f"/programs/p1/blocks/{monde['bloc']}/generate-week", headers=AUTH)
    assert r.status_code == 201, r.text[:300]
    assert _generer(monde).status_code == 201
    j1 = _seances(monde)["J1"]
    assert [(n, k) for n, k, _ in _lignes_de(monde, j1)] == [
        ("LEG CURL", "rehab"), ("SQUAT", "training"), ("CURL", "training")]

    r = kine.post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH)
    assert r.status_code == 201, r.text[:300]
    assert monde["pg"].execute(text(
        "SELECT count(*) FROM training_weeks WHERE block_id = CAST(:b AS uuid)"),
        {"b": monde["bloc"]}).scalar() == 2

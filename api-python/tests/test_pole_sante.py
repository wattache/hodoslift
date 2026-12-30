"""Le pôle santé : les patients du kiné, le rangement d'un suivi, et le kiné que
l'athlète se choisit.

LE MONDE. Deux structures. French Forge a un kiné (`kine-1`) ; l'autre
(`sans-kine`) n'en a aucun. Quatre fiches :
  · leg-1 — suivie par kine-1, une semaine COMMENCÉE avec trois séances kiné ;
  · leg-2 — suivie par kine-1, sans programme ;
  · leg-3 — French Forge, SANS kiné : c'est lui qui choisit ;
  · leg-4 — structure sans kiné, SANS kiné : la liste lui montre son coach.
`kine-2` est un kiné déclaré d'une AUTRE structure : celui qui prouve que la
liste proposée est bornée, et que le droit vient du lien.
"""

import pytest
from sqlalchemy import text

from tests.conftest import client_de

_SEANCES = ("lundi", "mercredi", "vendredi")


@pytest.fixture
def monde(pg):
    pg.execute(text("INSERT INTO structures (slug, nom) VALUES ('sans-kine', 'Sans kiné'), "
                    "('ailleurs', 'Ailleurs')"))
    pg.execute(text(
        "INSERT INTO users (uid, email, display_name) VALUES "
        "('coach-1','c1@x.fr','Coach Un'), ('coach-4','c4@x.fr','Coach Quatre'), "
        "('kine-1','k1@x.fr','Thomas Kiné'), ('kine-2','k2@x.fr','Kiné Ailleurs'), "
        "('ath-1','a1@x.fr',''), ('ath-2','a2@x.fr',''), ('ath-3','a3@x.fr',''), "
        "('ath-4','a4@x.fr','')"))
    pg.execute(text("INSERT INTO coaches (uid) VALUES ('coach-1')"))
    pg.execute(text("INSERT INTO coaches (uid, structure) VALUES ('coach-4', 'sans-kine')"))
    pg.execute(text("INSERT INTO kines (uid) VALUES ('kine-1')"))
    pg.execute(text("INSERT INTO kines (uid, structure) VALUES ('kine-2', 'ailleurs')"))
    pg.execute(text(
        "INSERT INTO athletes (legacy_id, coach_uid, kine_uid, first_name, last_name, user_uid, structure) "
        "VALUES ('leg-1','coach-1','kine-1','Léa','Martin','ath-1','french-forge'), "
        "       ('leg-2','coach-1','kine-1','Hugo','Bernard','ath-2','french-forge'), "
        "       ('leg-3','coach-1',NULL,'Inès','Moreau','ath-3','french-forge'), "
        "       ('leg-4','coach-4',NULL,'Maël','Roux','ath-4','sans-kine')"))
    pg.execute(text("INSERT INTO programs (id, coach_uid, athlete_id) "
                    "SELECT 'p1', 'coach-1', id FROM athletes WHERE legacy_id = 'leg-1'"))
    macro = pg.execute(text("INSERT INTO training_macros (program_id, legacy_id, number) "
                            "VALUES ('p1', 'm1', 1) RETURNING id")).scalar()
    bloc = pg.execute(text("INSERT INTO training_blocks (macro_id, legacy_id, number) "
                           "VALUES (:m, 'b1', 1) RETURNING id"), {"m": macro}).scalar()
    # Semaine 1 : celle que l'athlète a commencée. Semaine 2 : préparée d'avance,
    # avec ses exercices kiné, où rien n'est noté — elle ne doit PAS compter.
    for numero in (1, 2):
        semaine = pg.execute(text(
            "INSERT INTO training_weeks (block_id, legacy_id, number) VALUES (:b, :l, :n) RETURNING id"),
            {"b": bloc, "l": f"w{numero}", "n": numero}).scalar()
        for rang, nom in enumerate(_SEANCES):
            seance = pg.execute(text(
                "INSERT INTO training_sessions (week_id, legacy_id, position, name) "
                "VALUES (:w, :l, :p, :n) RETURNING id"),
                {"w": semaine, "l": f"w{numero}-{nom}", "p": rang, "n": nom}).scalar()
            pg.execute(text(
                "INSERT INTO training_exercises (session_id, position, name, kind, sets, reps) VALUES "
                "(:s, 0, 'SQUAT', NULL, '3', '5'), "
                "(:s, 1, 'LEG RAISE', 'rehab', '3', '10'), "
                "(:s, 2, 'STRAIGHT LEG RAISE', 'rehab', '3', '10'), "
                "(:s, 3, 'BACK EXTENSION', 'rehab', '3', '10')"), {"s": seance})
    return pg


def _noter(pg, seance: str, *, kine: int, semaine: int = 1, squat: bool = False) -> None:
    """L'athlète note un RPE sur les `kine` premiers exercices kiné de la séance."""
    pg.execute(text("""
        UPDATE training_exercises x SET felt_rpe = '6'
          FROM training_sessions s
         WHERE s.id = x.session_id AND s.legacy_id = :l
           AND ((x.kind = 'rehab' AND x.position <= :k) OR (:squat AND x.name = 'SQUAT'))"""),
        {"l": f"w{semaine}-{seance}", "k": kine, "squat": squat})


def _patients(uid: str = "kine-1", structure: str | None = None) -> dict[str, dict]:
    r = client_de(uid).get("/pole-sante/patients", params={"structure": structure} if structure else None)
    assert r.status_code == 200, r.text
    return {p["athleteId"]: p for p in r.json()}


# --------------------------------------------------------------------------- #
# 1. Les patients
# --------------------------------------------------------------------------- #

def test_le_patient_porte_TOUS_ses_champs(monde):
    assert set(_patients()["leg-1"]) == {
        "athleteId", "firstName", "lastName", "programId", "suiviTermineLe", "douleur", "seancesKine"}


def test_les_patients_sont_ceux_dont_il_est_LE_kine_pas_du_role(monde):
    """`kine-2` est un kiné déclaré, et ne suit personne ici ; le coach de Léa
    n'est pas son kiné."""
    assert set(_patients("kine-1")) == {"leg-1", "leg-2"}
    assert _patients("kine-2") == {}
    assert _patients("coach-1") == {}


def test_un_acces_support_ne_fait_pas_un_patient(monde):
    """L'admin qui s'ouvre un accès support sur la fiche de Léa la LIT comme son
    kiné — c'est le support. Elle reste la patiente de `kine-1`, pas la sienne."""
    monde.execute(text("INSERT INTO users (uid, email, display_name, is_admin) "
                       "VALUES ('admin-1', 'adm@x.fr', 'Admin', true)"))
    monde.execute(text("INSERT INTO acces_support (uid, athlete_id, fin) "
                       "SELECT 'admin-1', id, now() + interval '1 day' FROM athletes WHERE legacy_id = 'leg-1'"))
    assert client_de("admin-1").get("/athletes/leg-1/douleurs").status_code == 200
    assert _patients("admin-1") == {}
    assert set(_patients("kine-1")) == {"leg-1", "leg-2"}


def _hugo_passe_ailleurs(pg) -> None:
    """Hugo (`leg-2`) change de structure avec son coach ; `kine-1` reste son kiné."""
    pg.execute(text("INSERT INTO coachs_de_structure (uid, structure) VALUES ('coach-1', 'ailleurs')"))
    pg.execute(text("UPDATE athletes SET structure = 'ailleurs' WHERE legacy_id = 'leg-2'"))


def test_les_patients_se_bornent_a_la_structure_demandee(monde):
    _hugo_passe_ailleurs(monde)
    assert set(_patients(structure="french-forge")) == {"leg-1"}
    assert set(_patients(structure="ailleurs")) == {"leg-2"}
    assert set(_patients()) == {"leg-1", "leg-2"}


def test_les_signalements_se_bornent_a_la_structure_demandee(monde):
    _hugo_passe_ailleurs(monde)
    jour = monde.execute(text("SELECT current_date")).scalar().isoformat()
    for uid, fiche in (("ath-1", "leg-1"), ("ath-2", "leg-2")):
        d = client_de(uid).post(f"/athletes/{fiche}/douleurs",
                                json={"nom": "Mon épaule", "zones": ["deltoids:droite"]}).json()["id"]
        assert client_de(uid).put(f"/athletes/{fiche}/douleurs/{d}/logs/{jour}",
                                  json={"intensite": 5}).status_code == 200

    def lus(structure=None):
        r = client_de("kine-1").get("/athletes/signalements", params={"structure": structure} if structure else None)
        return sorted(s["athleteId"] for s in r.json())
    assert lus("french-forge") == ["leg-1"]
    assert lus("ailleurs") == ["leg-2"]
    assert lus() == ["leg-1", "leg-2"]


def test_une_seance_kine_compte_quand_TOUS_ses_exercices_sont_faits(monde):
    """Lundi : les trois. Mercredi : deux sur trois. Vendredi : aucun. → 1/3."""
    _noter(monde, "lundi", kine=3)
    _noter(monde, "mercredi", kine=2)
    assert _patients()["leg-1"]["seancesKine"] == {"faites": 1, "prevues": 3}


def test_le_squat_du_coach_ne_fait_pas_une_seance_kine(monde):
    """La semaine est commencée par l'entraînement seul : trois séances kiné
    prévues, aucune faite."""
    _noter(monde, "lundi", kine=0, squat=True)
    assert _patients()["leg-1"]["seancesKine"] == {"faites": 0, "prevues": 3}


def test_le_compte_est_celui_de_la_semaine_COMMENCEE_en_dernier(monde):
    """Semaine 1 finie, semaine 2 entamée : c'est la 2 qu'on lit."""
    for seance in _SEANCES:
        _noter(monde, seance, kine=3)
    assert _patients()["leg-1"]["seancesKine"] == {"faites": 3, "prevues": 3}
    _noter(monde, "lundi", kine=3, semaine=2)
    assert _patients()["leg-1"]["seancesKine"] == {"faites": 1, "prevues": 3}


def test_sans_semaine_commencee_ni_exercice_kine_il_n_y_a_pas_de_compte(monde):
    """`null`, pas « 0 sur 0 » : rien de noté pour Léa, pas de programme pour Hugo."""
    lus = _patients()
    assert lus["leg-1"]["seancesKine"] is None
    assert lus["leg-2"]["seancesKine"] is None


def test_la_douleur_du_patient_est_sa_derniere_note_OUVERTE(monde):
    ath = client_de("ath-1")
    close = ath.post("/athletes/leg-1/douleurs", json={"nom": "Vieux genou", "zones": ["quadriceps:gauche"]}).json()["id"]
    ath.put(f"/athletes/leg-1/douleurs/{close}/logs/2026-12-03", json={"intensite": 9})
    ath.patch(f"/athletes/leg-1/douleurs/{close}", json={"fin": "2026-12-03"})
    epaule = ath.post("/athletes/leg-1/douleurs", json={"nom": "Mon épaule", "zones": ["deltoids:droite"]}).json()["id"]
    ath.put(f"/athletes/leg-1/douleurs/{epaule}/logs/2026-12-01", json={"intensite": 4})
    ath.put(f"/athletes/leg-1/douleurs/{epaule}/logs/2026-12-02", json={"intensite": 7})

    lus = client_de("kine-1").get("/pole-sante/patients").json()
    assert lus[0]["athleteId"] == "leg-1"            # celui qui a mal passe devant Hugo
    assert lus[0]["douleur"] == {"nom": "Mon épaule", "intensite": 7, "date": "2026-12-02"}
    assert lus[1]["douleur"] is None


# --------------------------------------------------------------------------- #
# 2. Ranger un suivi
# --------------------------------------------------------------------------- #

def _kine_de(pg, legacy: str):
    return pg.execute(text("SELECT kine_uid FROM athletes WHERE legacy_id = :l"), {"l": legacy}).scalar()


def test_ranger_un_suivi_ne_retire_RIEN(monde):
    """Le patient change de liste ; son kiné reste son kiné, et lit toujours."""
    r = client_de("kine-1").patch("/athletes/leg-1/suivi-kine", json={"termine": True})
    assert r.status_code == 200, r.text
    assert r.json()["suiviTermineLe"] is not None

    assert _patients()["leg-1"]["suiviTermineLe"] == r.json()["suiviTermineLe"]
    assert _patients()["leg-2"]["suiviTermineLe"] is None
    assert _kine_de(monde, "leg-1") == "kine-1"
    assert client_de("kine-1").get("/athletes/leg-1/douleurs").status_code == 200


def test_ranger_deux_fois_garde_la_premiere_date_et_reprendre_l_efface(monde):
    def ranger(termine):
        return client_de("kine-1").patch("/athletes/leg-1/suivi-kine", json={"termine": termine}).json()["suiviTermineLe"]

    premiere = ranger(True)
    assert premiere is not None
    assert ranger(True) == premiere
    assert ranger(False) is None
    assert _patients()["leg-1"]["suiviTermineLe"] is None


@pytest.mark.parametrize("uid", ["coach-1", "ath-1", "kine-2"])
def test_seul_SON_kine_range_le_suivi(monde, uid):
    r = client_de(uid).patch("/athletes/leg-1/suivi-kine", json={"termine": True})
    assert r.status_code == 403
    assert _patients()["leg-1"]["suiviTermineLe"] is None


def test_le_signalement_dit_que_le_suivi_est_termine(monde):
    ath = client_de("ath-1")
    d = ath.post("/athletes/leg-1/douleurs", json={"nom": "Mon épaule", "zones": ["deltoids:droite"]}).json()["id"]
    jour = monde.execute(text("SELECT current_date")).scalar().isoformat()
    ath.put(f"/athletes/leg-1/douleurs/{d}/logs/{jour}", json={"intensite": 5})

    assert client_de("kine-1").get("/athletes/signalements").json()[0]["suiviKineTermine"] is False
    client_de("kine-1").patch("/athletes/leg-1/suivi-kine", json={"termine": True})
    # Rangé, il signale encore — et son kiné comme son coach le lisent encore.
    for lecteur in ("kine-1", "coach-1"):
        lus = client_de(lecteur).get("/athletes/signalements").json()
        assert [(s["athleteId"], s["suiviKineTermine"]) for s in lus] == [("leg-1", True)]


def test_changer_de_kine_remet_le_suivi_en_cours(monde):
    """Le rangement est celui d'UN kiné. Le coach confie Léa à un autre : elle
    arrive chez lui en suivi en cours ; la même affectation rejouée ne touche à rien."""
    client_de("kine-1").patch("/athletes/leg-1/suivi-kine", json={"termine": True})

    # ⚠️ `client_de` pose l'identité sur l'APPLICATION : un client gardé en
    # variable parlerait au nom du dernier appelant.
    def affecter(kine):
        return client_de("coach-1").patch("/athletes/leg-1/kine", json={"kineUid": kine}).status_code

    assert affecter("kine-1") == 200
    assert _patients("kine-1")["leg-1"]["suiviTermineLe"] is not None

    assert affecter("kine-2") == 200
    assert _patients("kine-2")["leg-1"]["suiviTermineLe"] is None

    client_de("kine-2").patch("/athletes/leg-1/suivi-kine", json={"termine": True})
    assert affecter(None) == 200
    assert monde.execute(text("SELECT suivi_kine_termine_le FROM athletes WHERE legacy_id = 'leg-1'")).scalar() is None


# --------------------------------------------------------------------------- #
# 3. L'athlète sans kiné choisit le sien
# --------------------------------------------------------------------------- #

def test_la_liste_propose_les_kines_de_SA_structure_et_eux_seuls(monde):
    """Une liste d'UN nom reste une liste. `kine-2` exerce ailleurs : il n'y est pas."""
    r = client_de("ath-3").get("/athletes/leg-3/kines-disponibles")
    assert r.status_code == 200, r.text
    assert r.json() == {"kineUid": None, "kines": [
        {"uid": "kine-1", "displayName": "Thomas Kiné", "estLeCoach": False}]}


def test_sans_kine_dans_la_structure_la_liste_montre_le_coach(monde):
    assert client_de("ath-4").get("/athletes/leg-4/kines-disponibles").json() == {
        "kineUid": None, "kines": [{"uid": "coach-4", "displayName": "Coach Quatre", "estLeCoach": True}]}


def test_la_liste_dit_le_kine_deja_attitre(monde):
    assert client_de("ath-1").get("/athletes/leg-1/kines-disponibles").json()["kineUid"] == "kine-1"


@pytest.mark.parametrize("uid", ["coach-1", "kine-1", "ath-1"])
def test_seul_l_athlete_lit_SA_liste_et_choisit(monde, uid):
    assert client_de(uid).get("/athletes/leg-3/kines-disponibles").status_code == 403
    assert client_de(uid).put("/athletes/leg-3/kine-choisi", json={"kineUid": "kine-1"}).status_code == 403
    assert _kine_de(monde, "leg-3") is None


def test_le_kine_choisi_devient_le_kine_attitre(monde):
    r = client_de("ath-3").put("/athletes/leg-3/kine-choisi", json={"kineUid": "kine-1"})
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True, "kineUid": "kine-1"}
    assert _kine_de(monde, "leg-3") == "kine-1"
    assert "leg-3" in _patients("kine-1")
    # Le lien ouvre ce qu'il ouvre à tout kiné attitré : ses douleurs.
    assert client_de("kine-1").get("/athletes/leg-3/douleurs").status_code == 200


def test_on_ne_choisit_que_dans_la_liste_proposee(monde):
    """`kine-2` est un vrai kiné — d'une autre structure. Le coach de la fiche
    n'est proposé que si la structure n'a aucun kiné."""
    for hors_liste in ("kine-2", "coach-1", "inconnu"):
        r = client_de("ath-3").put("/athletes/leg-3/kine-choisi", json={"kineUid": hors_liste})
        assert (r.status_code, r.json()["code"]) == (422, "pas_un_kine"), hors_liste
    assert _kine_de(monde, "leg-3") is None


def test_le_coach_choisi_devient_le_kine_de_CET_athlete_et_de_lui_seul(monde):
    """MUTATION QUI ROUGIT : le poser kiné de la structure (`metier_roles.poser`),
    ou ne plus exiger un kiné DÉCLARÉ dans `KINE_DECLARE_SQL`."""
    monde.execute(text("INSERT INTO users (uid, email) VALUES ('ath-5', 'a5@x.fr')"))
    monde.execute(text("INSERT INTO athletes (legacy_id, coach_uid, first_name, user_uid, structure) "
                       "VALUES ('leg-5', 'coach-4', 'Zoé', 'ath-5', 'sans-kine')"))
    r = client_de("ath-4").put("/athletes/leg-4/kine-choisi", json={"kineUid": "coach-4"})
    assert r.status_code == 200, r.text
    assert _kine_de(monde, "leg-4") == "coach-4"
    assert "leg-4" in _patients("coach-4")
    assert client_de("coach-4").get("/athletes/leg-4/bilans").status_code == 200

    # Il ne se nomme pas chez ses autres athlètes : c'est à eux de le choisir.
    coach = client_de("coach-4")
    r = coach.patch("/athletes/leg-5/kine", json={"kineUid": "coach-4"})
    assert (r.status_code, r.json()["code"]) == (422, "pas_un_kine")
    assert _kine_de(monde, "leg-5") is None
    assert coach.get("/kines", params={"athlete": "leg-5"}).json() == []
    assert client_de("ath-5").get("/athletes/leg-5/kines-disponibles").json() == {
        "kineUid": None, "kines": [{"uid": "coach-4", "displayName": "Coach Quatre", "estLeCoach": True}]}
    # Renvoyer le kiné déjà en place ne nomme personne.
    assert client_de("coach-4").patch("/athletes/leg-4/kine", json={"kineUid": "coach-4"}).status_code == 200


@pytest.mark.parametrize("structure", [None, "sans-kine"])
def test_l_admin_peut_ensuite_le_DECLARER_kine(monde, structure):
    """Alors il se nomme où il coache, comme tout kiné."""
    monde.execute(text("INSERT INTO users (uid, email, is_admin) VALUES ('admin', 'ad@x.fr', true)"))
    client_de("ath-4").put("/athletes/leg-4/kine-choisi", json={"kineUid": "coach-4"})
    r = client_de("admin").put("/users/coach-4/kine", json={"isKine": True, **({"structure": structure} if structure else {})})
    assert r.status_code == 200, r.text
    assert monde.execute(text("SELECT count(*) FROM kines_de_structure WHERE uid = 'coach-4'")).scalar() == 1
    monde.execute(text("UPDATE athletes SET kine_uid = NULL WHERE legacy_id = 'leg-4'"))
    assert client_de("coach-4").patch("/athletes/leg-4/kine", json={"kineUid": "coach-4"}).status_code == 200


def _retirer_le_role_de_coach_4(monde, **structure):
    monde.execute(text("INSERT INTO users (uid, email, is_admin) VALUES ('admin', 'ad@x.fr', true)"))
    return client_de("admin").put("/users/coach-4/coach", json={"isCoach": False, **structure})


def _roles_de_coach_4(monde) -> tuple[int, int]:
    return tuple(monde.execute(text(
        "SELECT (SELECT count(*) FROM coaches WHERE uid = 'coach-4'), "
        "       (SELECT count(*) FROM kines WHERE uid = 'coach-4')")).one())


@pytest.mark.parametrize("structure", [{}, {"structure": "sans-kine"}], ids=["partout", "sa_derniere"])
def test_le_coach_choisi_comme_kine_garde_son_role_tant_qu_il_suit(monde, structure):
    """L'athlète passe chez un autre coach et garde son kiné : sans le rôle de coach,
    ce kiné ne serait déclaré nulle part (`role_dans_au_moins_une_structure`).
    MUTATION QUI ROUGIT : ne plus compter ces suivis dans ce qui retient un coach."""
    assert client_de("ath-4").put("/athletes/leg-4/kine-choisi", json={"kineUid": "coach-4"}).status_code == 200
    monde.execute(text("UPDATE athletes SET coach_uid = 'coach-1', structure = 'french-forge' "
                       "WHERE legacy_id = 'leg-4'"))
    r = _retirer_le_role_de_coach_4(monde, **structure)
    assert (r.status_code, r.json().get("code")) == (409, "coach_encore_reference")
    assert "1 athlète dont il est le kiné" in r.json()["detail"]
    assert _roles_de_coach_4(monde) == (1, 1)
    assert monde.execute(text("SELECT count(*) FROM coachs_de_structure WHERE uid = 'coach-4'")).scalar() == 1


@pytest.mark.parametrize("structure", [{}, {"structure": "sans-kine"}], ids=["partout", "sa_derniere"])
def test_le_role_de_coach_emporte_le_kine_choisi_que_plus_personne_ne_garde(monde, structure):
    """MUTATION QUI ROUGIT : laisser la ligne `kines` derrière lui."""
    assert client_de("ath-4").put("/athletes/leg-4/kine-choisi", json={"kineUid": "coach-4"}).status_code == 200
    monde.execute(text("UPDATE athletes SET coach_uid = 'coach-1', structure = 'french-forge', kine_uid = NULL "
                       "WHERE legacy_id = 'leg-4'"))
    assert _retirer_le_role_de_coach_4(monde, **structure).status_code == 200
    assert _roles_de_coach_4(monde) == (0, 0)


def test_un_kine_DECLARE_le_reste_en_perdant_son_role_de_coach(monde):
    """Il a sa structure de kiné : ses suivis ne le retiennent pas comme coach.
    MUTATION QUI ROUGIT : compter ou retirer sans regarder `kines_de_structure`."""
    monde.execute(text("INSERT INTO kines (uid, structure) VALUES ('coach-4', 'sans-kine')"))
    monde.execute(text("UPDATE athletes SET coach_uid = 'coach-1', structure = 'french-forge', "
                       "kine_uid = 'coach-4' WHERE legacy_id = 'leg-4'"))
    assert _retirer_le_role_de_coach_4(monde).status_code == 200
    assert _roles_de_coach_4(monde) == (0, 1)


def test_l_athlete_choisit_il_ne_CHANGE_pas(monde):
    """Rechoisir le même ne dit rien de neuf ; en choisir un autre est refusé,
    et laisse le premier en place."""
    monde.execute(text("INSERT INTO kines_de_structure (uid, structure) VALUES ('kine-2', 'french-forge')"))
    ath = client_de("ath-3")
    assert ath.put("/athletes/leg-3/kine-choisi", json={"kineUid": "kine-1"}).status_code == 200
    assert ath.put("/athletes/leg-3/kine-choisi", json={"kineUid": "kine-1"}).status_code == 200

    r = ath.put("/athletes/leg-3/kine-choisi", json={"kineUid": "kine-2"})
    assert (r.status_code, r.json()["code"]) == (409, "kine_deja_attitre")
    assert _kine_de(monde, "leg-3") == "kine-1"


# --------------------------------------------------------------------------- #
# 4. Le sélecteur « Suivi kiné » du coach : les kinés de la structure DE LA FICHE
# --------------------------------------------------------------------------- #

def _kines(uid: str, fiche: str) -> list[str]:
    r = client_de(uid).get("/kines", params={"athlete": fiche})
    assert r.status_code == 200, r.text
    return sorted(k["uid"] for k in r.json())


def test_pour_une_fiche_on_propose_les_kines_de_SA_structure_meme_a_l_admin(monde):
    """Deux kinés sont déclarés ; pour la fiche de Léa (french-forge), seul celui
    de french-forge se propose — à l'admin de la plateforme comme aux autres."""
    monde.execute(text("UPDATE users SET is_admin = true WHERE uid = 'coach-1'"))
    assert monde.execute(text("SELECT count(*) FROM kines")).scalar() == 2
    assert _kines("coach-1", "leg-1") == ["kine-1"]


def test_sans_fiche_nommee_personne_ne_recoit_de_kines_pas_meme_l_admin(monde):
    """Une liste « par appelant » rendrait à l'admin les kinés de toutes les
    structures : la route n'en sert aucune tant que la fiche n'est pas nommée."""
    monde.execute(text("UPDATE users SET is_admin = true WHERE uid = 'coach-1'"))
    for uid in ("coach-1", "coach-4"):
        r = client_de(uid).get("/kines")
        assert r.status_code == 422, r.text
        assert r.json()["code"] == "corps_invalide"


def test_le_kine_deja_attitre_reste_propose_d_ou_qu_il_vienne(monde):
    monde.execute(text("UPDATE athletes SET kine_uid = 'kine-2' WHERE legacy_id = 'leg-1'"))
    assert _kines("coach-1", "leg-1") == ["kine-1", "kine-2"]


def test_qui_ne_coache_pas_la_fiche_ne_recoit_aucun_kine(monde):
    assert _kines("coach-4", "leg-1") == []

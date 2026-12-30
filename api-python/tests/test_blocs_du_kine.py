"""Le kiné a ses blocs, dans les semaines du coach.

Ce que ces specs gardent :

  1. SA SEMAINE 1 EST POSÉE UNE FOIS, PAR LES DATES : celle qui suit la semaine en
     cours, dans le bloc du coach qui la porte. Elle ne bouge plus, et une fois
     entamée sa trame ne s'y reporte plus.
  2. IL NE CRÉE PAS DE SEMAINE : absente, son bloc est prévu et se pose quand le
     coach la crée.
  3. IL DÉMARRE SON BLOC AVANT D'Y ÉCRIRE : par sa trame, même vide. Avant, aucune
     ligne `rehab` ne naît.
  4. SON NUMÉRO ENJAMBE LES BLOCS DU COACH, et « + Semaine » aussi. Générer à
     nouveau démarre un nouveau bloc, qui repart en semaine 1.
  5. Le début d'un bloc survit à la suppression de sa semaine.
  6. CE QUI ATTEND LE KINÉ SURVIT AUX SUPPRESSIONS DU COACH : ses lignes d'une
     semaine à venir attendent la prochaine semaine du coach à leur date.

Le partage des lignes par nature vit dans `test_natures_de_ligne.py`.
"""

import pytest
from sqlalchemy import text

from tests.conftest import AUTH, client_de
from tests.test_natures_de_ligne import (
    _COACH, _KINE, _accessoires, _apercu, _assigner, _ecrire, _entamer, _generer_par, _les_deux_trames,
    _lignes_de, _semaine_de, _semaines, _trame, _trame_du_kine,
)


def _numeros_kine(monde) -> list[int | None]:
    """Le numéro kiné de chaque semaine du programme, dans son ordre — lu dans la vue."""
    return [r[0] for r in monde["pg"].execute(text(
        "SELECT w.numero_kine FROM semaines_lues w "
        "JOIN training_blocks b ON b.id = w.block_id JOIN training_macros m ON m.id = b.macro_id "
        "WHERE m.program_id = 'p1' ORDER BY m.number, b.number, w.number")).all()]


def _plus_semaine(monde, uid: str):
    return client_de(uid).post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH)


@pytest.fixture(autouse=True)
def _pendant_la_semaine_1(monde, jour):
    """Aujourd'hui est le mercredi de S1 (07-13/09) : la semaine où le kiné démarre est S2."""
    jour("2026-09-09")


def _le_kine_arrive_en_semaine_2(monde) -> None:
    """Le coach a généré S1, l'athlète l'a entamée, le coach a ajouté S2 ; le kiné
    génère pendant S1 : sa semaine 1 est S2."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    _entamer(monde, _semaine_de(monde, 1)["J1"], "SQUAT")
    assert _plus_semaine(monde, _COACH).status_code == 201
    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["weekNumber"], r.json()["kineNumber"]) == (2, 1)


# --------------------------------------------------------------------------- #
# SA SEMAINE 1 NE BOUGE PLUS
# --------------------------------------------------------------------------- #

def test_la_semaine_1_du_kine_ne_bouge_plus_une_fois_entamee(monde):
    """L'athlète entame la semaine 1 du kiné : sa trame ne lui offre plus de
    générer ni de reporter — comme celle du coach sur la sienne. Elle ne glisse
    pas vers la semaine suivante.

    MUTATION QUI ROUGIT : `semaine_du_domaine` qui ne lit pas la marque (la cible
    redevient la première semaine non commencée, `targetWeek` vaut 3)."""
    _le_kine_arrive_en_semaine_2(monde)
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    sienne = _trame_du_kine(("ROWING", "J1"))

    apercu = _apercu(monde, _KINE, sienne)
    assert (apercu["targetWeek"], apercu["alignable"]) == (2, False)

    refus = _generer_par(monde, _KINE)
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "semaine_non_alignable"
    assert _semaines(monde) == 2
    assert monde["pg"].execute(text("SELECT count(*) FROM blocs_kine_prevus")).scalar() == 0

    refus = _ecrire(monde, _KINE, sienne, alignWeek=True)
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "semaine_non_alignable"
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]


def test_avant_d_etre_entamee_sa_semaine_1_se_reporte_et_reste_la_meme(monde):
    """Tant que l'athlète ne l'a pas commencée, la semaine 1 du kiné suit sa
    trame par le report — et c'est toujours elle, même quand le coach y pose ses
    lignes puis ajoute une semaine derrière.

    MUTATION QUI ROUGIT : la marque ignorée — la cible reste la semaine 2 ici,
    mais le report y est refusé faute de bloc démarré."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _semaines(monde) == 3
    sienne = _trame_du_kine(("ROWING", "J1"))

    apercu = _apercu(monde, _KINE, sienne)
    assert (apercu["targetWeek"], apercu["alignable"]) == (2, True)
    assert _ecrire(monde, _KINE, sienne, alignWeek=True).status_code == 200
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["ROWING", "SQUAT", "CURL"]


# --------------------------------------------------------------------------- #
# IL DÉMARRE SON BLOC AVANT D'Y ÉCRIRE
# --------------------------------------------------------------------------- #

def test_le_kine_demarre_son_bloc_avant_d_y_ecrire(monde, jour):
    """Pas de ligne `rehab` sans bloc du kiné. Il le démarre par sa trame — VIDE
    ici —, puis ajoute à la main.

    MUTATIONS QUI ROUGISSENT : `exiger_un_bloc_du_kine` retiré de la création (la
    première ligne passe) ; `generate-week` qui ne pose pas la marque sur une
    trame vide (la seconde est refusée)."""
    jour("2026-09-04")
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _generer_par(monde, _COACH).status_code == 201
    _assigner(monde, _KINE)
    j1 = _semaine_de(monde, 1)["J1"]
    kine = client_de(_KINE)
    corps = {"name": "LEG CURL", "kind": "rehab"}

    refus = kine.post(f"/programs/p1/sessions/{j1}/exercises", headers=AUTH, json=corps)
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "bloc_du_kine_non_demarre"
    assert _numeros_kine(monde) == [None]

    assert _generer_par(monde, _KINE).status_code == 201
    assert _numeros_kine(monde) == [1]
    assert kine.post(f"/programs/p1/sessions/{j1}/exercises", headers=AUTH, json=corps).status_code == 201
    assert [n for n, _, _ in _lignes_de(monde, j1)] == ["LEG CURL", "SQUAT", "CURL"]


def test_une_ligne_ne_devient_pas_kine_hors_d_un_bloc_du_kine(monde):
    """L'autre chemin par lequel une ligne `rehab` naît : le changement de nature,
    par qui porte les deux rôles.

    MUTATION QUI ROUGIT : `exiger_un_bloc_du_kine` retiré du PATCH."""
    assert _ecrire(monde, _COACH, _trame()).status_code == 200
    assert _generer_par(monde, _COACH).status_code == 201
    _assigner(monde, _COACH)
    curl = str(monde["pg"].execute(text("SELECT id FROM training_exercises WHERE name = 'CURL'")).scalar())

    refus = client_de(_COACH).patch(f"/programs/p1/exercises/{curl}", headers=AUTH, json={"kind": "rehab"})
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "bloc_du_kine_non_demarre"


def test_qui_porte_les_deux_roles_demarre_le_bloc_du_kine_en_generant_les_deux(monde):
    """Coach ET kiné de l'athlète, sans domaine annoncé : il génère les lignes des
    deux dans la semaine 1 du bloc. Elle porte des lignes du kiné, donc elle est
    dans un de ses blocs — sa semaine 1.

    MUTATION QUI ROUGIT : `couvrir_par_un_bloc_kine` retiré de la génération (la
    semaine porte une ligne `rehab` sans numéro kiné)."""
    _assigner(monde, _COACH)
    trame = _trame()
    trame["accessories"].append(_trame_du_kine(("LEG CURL", "J1"))["accessories"][0])
    assert _ecrire(monde, _COACH, trame).status_code == 200

    assert _generer_par(monde, _COACH).status_code == 201
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 1)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]
    assert _numeros_kine(monde) == [1]


# --------------------------------------------------------------------------- #
# GÉNÉRER À NOUVEAU DÉMARRE UN NOUVEAU BLOC
# --------------------------------------------------------------------------- #

def test_generer_a_nouveau_demarre_un_bloc_qui_repart_en_semaine_1(monde, jour):
    """Pendant sa semaine 2, le kiné génère : un NOUVEAU bloc, prévu à la semaine
    qui suit. Le « + Semaine » du coach la crée et l'y pose — semaine 1 du bloc 2.
    Son « + Semaine » prolonge ce bloc-là.

    MUTATIONS QUI ROUGISSENT : `next-week` sans `poser_le_bloc_kine_prevu` (S3 sans
    ROWING) ; `demarrer_un_bloc_kine` retiré de la pose (S3 numérotée 2)."""
    _le_kine_arrive_en_semaine_2(monde)
    jour("2026-09-16")
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    sienne = _trame_du_kine(("ROWING", "J1"))
    assert _ecrire(monde, _KINE, sienne).status_code == 200

    apercu = _apercu(monde, _KINE, sienne)
    assert (apercu["kineStart"], apercu["kineBlockRunning"], apercu["kinePlanned"]) == (
        {"startDate": "2026-09-21", "endDate": "2026-09-27", "weekExists": False}, True, None)
    assert _generer_par(monde, _KINE).json() == {"plannedStart": "2026-09-21"}
    assert _apercu(monde, _KINE, sienne)["kinePlanned"] == "2026-09-21"
    assert _numeros_kine(monde) == [None, 1]

    r = _plus_semaine(monde, _COACH)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["weekNumber"], r.json()["kineBlock"], r.json()["kineNumber"]) == (3, 2, 1)
    assert _numeros_kine(monde) == [None, 1, 1]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 3)["J1"])] == ["ROWING", "SQUAT", "CURL"]

    assert _plus_semaine(monde, _KINE).json() == {"plannedStart": "2026-09-28"}
    assert _numeros_kine(monde) == [None, 1, 1]
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _numeros_kine(monde) == [None, 1, 1, 2]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 4)["J1"])] == ["ROWING", "SQUAT", "CURL"]


def test_un_bloc_neuf_ne_prolonge_pas_les_exercices_de_l_ancien(monde, jour):
    """Le kiné démarre un nouveau bloc sur une trame VIDE, puis appuie sur
    « + Semaine » : les exercices du bloc d'avant ne reviennent pas.

    MUTATION QUI ROUGIT : « + Semaine » qui cherche ses lignes depuis le début du
    fil, et non depuis le début du bloc en cours."""
    _le_kine_arrive_en_semaine_2(monde)
    jour("2026-09-16")
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    assert _ecrire(monde, _KINE, _trame_du_kine()).status_code == 200
    assert _generer_par(monde, _KINE).status_code == 201
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _numeros_kine(monde) == [None, 1, 1]

    assert _plus_semaine(monde, _KINE).status_code == 201
    assert monde["pg"].execute(text(
        "SELECT count(*) FROM training_exercises e JOIN training_sessions s ON s.id = e.session_id "
        "JOIN training_weeks w ON w.id = s.week_id WHERE w.number >= 3 AND e.kind = 'rehab'")).scalar() == 0


# --------------------------------------------------------------------------- #
# SON BLOC ENJAMBE CEUX DU COACH
# --------------------------------------------------------------------------- #

def _bloc_suivant(monde) -> dict:
    """Un second bloc du coach, dans le même macro — le même décor, sur ce bloc-là."""
    bloc = monde["pg"].execute(text(
        "INSERT INTO training_blocks (macro_id, legacy_id, number, name) "
        "SELECT macro_id, 'b2', 2, 'B2' FROM training_blocks WHERE id = CAST(:b AS uuid) "
        "RETURNING id"), {"b": monde["bloc"]}).scalar()
    return {**monde, "bloc": str(bloc)}


def test_plus_semaine_du_kine_enjambe_les_blocs_du_coach(monde):
    """Le coach ouvre un nouveau bloc et y génère sa semaine 1. Le kiné prolonge :
    ses lignes, restées dans le bloc d'avant, se posent dans cette semaine-là —
    sa semaine 2, pas une semaine de plus.

    MUTATION QUI ROUGIT : « + Semaine » qui ne regarde que le bloc de l'URL (il
    n'y trouve aucune ligne du kiné, et crée une semaine vide au bout)."""
    _le_kine_arrive_en_semaine_2(monde)
    suivant = _bloc_suivant(monde)
    assert _ecrire(suivant, _COACH, _trame(s1StartDate="2026-09-21", s1EndDate="2026-09-27")).status_code == 200
    assert _generer_par(suivant, _COACH).status_code == 201

    r = _plus_semaine(suivant, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["weekNumber"], r.json()["kineNumber"]) == (1, 2)
    assert _semaines(suivant) == 1
    assert [n for n, _, _ in _lignes_de(suivant, _semaine_de(suivant, 1)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]
    assert _numeros_kine(monde) == [None, 1, 2]


def test_le_bloc_du_kine_se_pose_dans_le_bloc_du_coach_qui_porte_sa_semaine(monde, jour):
    """LE CAS DE SOFIANE. Le kiné réécrit la trame rangée avec sa semaine 1, dans
    le bloc 1 ; le coach a ouvert le bloc 2. Il génère depuis le bloc 1 : la
    semaine visée est la semaine 1 du bloc 2, et c'est là que la trame se copie
    et que ses lignes se posent. Le bloc 1 ne grandit pas.

    MUTATIONS QUI ROUGISSENT : la semaine visée cherchée dans le bloc de l'URL
    seulement (prévu, ou une semaine 3 au bout du bloc 1) ; la trame laissée dans
    le bloc de l'URL (le report du bloc 2 n'y trouve rien)."""
    _le_kine_arrive_en_semaine_2(monde)
    jour("2026-09-16")
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    suivant = _bloc_suivant(monde)
    assert _ecrire(suivant, _COACH, _trame(s1StartDate="2026-09-21", s1EndDate="2026-09-27")).status_code == 200
    assert _generer_par(suivant, _COACH).status_code == 201
    sienne = _trame_du_kine(("ROWING", "J1"))
    assert _ecrire(monde, _KINE, sienne).status_code == 200

    r = _generer_par(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["weekNumber"], r.json()["kineBlock"], r.json()["kineNumber"]) == (1, 2, 1)
    assert _semaines(monde) == 2
    assert [n for n, _, _ in _lignes_de(suivant, _semaine_de(suivant, 1)["J1"])] == ["ROWING", "SQUAT", "CURL"]
    assert ("ROWING", "rehab") in _accessoires(suivant)
    assert _numeros_kine(monde) == [None, 1, 1]


def test_le_kine_ne_cree_pas_de_semaine_au_bout_du_bloc_son_bloc_attend(monde, jour):
    """Au bout du bloc 1, la semaine visée n'existe nulle part : le bloc du kiné est
    prévu, le bloc 1 ne grandit pas. Le coach ouvre le bloc 2 et génère sa semaine
    1 au 21/09 : le bloc du kiné s'y pose.

    MUTATIONS QUI ROUGISSENT : le kiné qui crée la semaine (une semaine 3 au bout
    du bloc 1) ; `generate-week` du coach sans `poser_le_bloc_kine_prevu`."""
    _le_kine_arrive_en_semaine_2(monde)
    jour("2026-09-16")
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    assert _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1"))).status_code == 200
    assert _generer_par(monde, _KINE).json() == {"plannedStart": "2026-09-21"}
    assert _semaines(monde) == 2

    suivant = _bloc_suivant(monde)
    assert _ecrire(suivant, _COACH, _trame(s1StartDate="2026-09-21", s1EndDate="2026-09-27")).status_code == 200
    r = _generer_par(suivant, _COACH)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["kineBlock"], r.json()["kineNumber"]) == (2, 1)
    assert [n for n, _, _ in _lignes_de(suivant, _semaine_de(suivant, 1)["J1"])] == ["ROWING", "SQUAT", "CURL"]
    assert monde["pg"].execute(text("SELECT count(*) FROM blocs_kine_prevus")).scalar() == 0


# --------------------------------------------------------------------------- #
# SON APERÇU — la semaine qui reçoit ses lignes, telle qu'elle sera
# --------------------------------------------------------------------------- #

def _charges_du_squat(apercu: dict) -> list[str | None]:
    return [l["weight"] for s in apercu["week"]["sessions"] for l in s["exercises"] if l["name"] == "SQUAT"]


def _trame_qui_progresse() -> dict:
    """La trame du coach, dont le squat prend 5 kg par semaine : 100, puis 105."""
    trame = _trame()
    trame["principles"][0] |= {"increment": "5", "incrementUnit": "kg"}
    return trame


def test_l_apercu_du_kine_montre_la_prog_du_coach_de_SA_semaine_pas_celle_de_la_semaine_1(monde):
    """Le kiné commence en semaine 2 du bloc. Son aperçu y montre le squat du
    coach tel qu'il sera cette semaine-là : 105 kg, pas les 100 kg que la trame
    génère en semaine 1.

    Le coach n'a pas encore prolongé : la charge est celle que son « + Semaine »
    y poserait. Quand il l'a fait, c'est celle de la vraie semaine — qu'il a pu
    retoucher.

    MUTATIONS QUI ROUGISSENT : l'aperçu tiré de la trame (100) ; la projection
    retirée de `semaine_d_accueil` (aucun squat tant que le coach n'a pas
    prolongé) ; la vraie semaine ignorée au profit de la projection (105 au lieu
    de 110)."""
    _assigner(monde, _KINE)
    assert _ecrire(monde, _COACH, _trame_qui_progresse()).status_code == 200
    assert _generer_par(monde, _COACH).status_code == 201
    _entamer(monde, _semaine_de(monde, 1)["J1"], "SQUAT")
    sienne = {**_trame_qui_progresse(), "accessories": [
        *_trame_qui_progresse()["accessories"], *_trame_du_kine(("LEG CURL", "J1"))["accessories"]]}

    # La semaine 2 n'existe pas encore : ce que le « + Semaine » du coach y poserait.
    apercu = _apercu(monde, _KINE, sienne)
    assert apercu["targetWeek"] == 2
    assert [[l["name"] for l in s["exercises"]] for s in apercu["week"]["sessions"]] == [
        ["LEG CURL", "SQUAT", "CURL"]]
    assert _charges_du_squat(apercu) == ["105"]

    # Le coach prolonge, puis retouche sa semaine 2 : l'aperçu lit la VRAIE semaine.
    assert _plus_semaine(monde, _COACH).status_code == 201
    monde["pg"].execute(text(
        "UPDATE training_exercises SET weight = '110' WHERE name = 'SQUAT' AND session_id = CAST(:s AS uuid)"),
        {"s": _semaine_de(monde, 2)["J1"]})
    assert _charges_du_squat(_apercu(monde, _KINE, sienne)) == ["110"]


def test_l_apercu_du_kine_marque_SES_lignes_dans_la_vraie_semaine(monde):
    """Sa semaine 1 générée, il retouche sa trame : l'aperçu annonce ce que le
    report changera, sur SES lignes, et celles du coach restent sans marque.

    MUTATION QUI ROUGIT : les marques posées au rang de la trame plutôt qu'à
    celui de la semaine (la marque tombe sur la ligne du coach)."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _plus_semaine(monde, _COACH).status_code == 201
    # Le corps de l'éditeur : la trame ENTIÈRE, dont ses lignes — les jours sont au coach.
    sienne = {**_trame(), "accessories": [
        *_trame()["accessories"], *_trame_du_kine(("LEG CURL", "J1"), ("ROWING", "J1"))["accessories"]]}

    apercu = _apercu(monde, _KINE, sienne)
    assert [[l["name"] for l in s["exercises"]] for s in apercu["week"]["sessions"]] == [
        ["LEG CURL", "ROWING", "SQUAT", "CURL"]]
    assert [[l["added"] for l in s["lines"]] for s in apercu["diff"]["sessions"]] == [
        [False, True, False, False]]
    assert apercu["diff"]["changed"] is True


# --------------------------------------------------------------------------- #
# LA CHARPENTE
# --------------------------------------------------------------------------- #

def _places_du_kine(monde) -> list[tuple]:
    """(semaine du coach, bloc du kiné, semaine du kiné), lus dans la charpente."""
    r = client_de(_KINE).get("/programs/p1/structure", headers=AUTH)
    assert r.status_code == 200, r.text[:300]
    return [(w["weekNumber"], w["kineBlock"], w["kineNumber"])
            for w in r.json()["macros"][0]["blocks"][0]["weeks"]]


def test_la_charpente_sert_la_place_de_chaque_semaine_chez_le_kine(monde, jour):
    """Ce que l'écran du kiné lit : sur chaque semaine, le rang de SON bloc et son
    numéro dans ce bloc — absents avant son premier bloc. Un nouveau bloc du kiné
    est le bloc 2, qui repart en semaine 1 dans le même bloc du coach.

    MUTATIONS QUI ROUGISSENT : `_sortie_semaine` qui ne rend pas `numero_kine` ;
    `kineBlock` servi constant (le bloc 2 se lit bloc 1)."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _places_du_kine(monde) == [(1, None, None), (2, 1, 1)]

    jour("2026-09-16")
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    assert _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1"))).status_code == 200
    assert _generer_par(monde, _KINE).status_code == 201
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _places_du_kine(monde) == [(1, None, None), (2, 1, 1), (3, 2, 1)]


def test_supprimer_la_semaine_1_du_kine_passe_le_debut_a_la_suivante(monde):
    """Le coach supprime la semaine où le bloc du kiné commençait : la suivante
    devient sa semaine 1. Sans cela, elle n'aurait plus de numéro pour lui.

    MUTATION QUI ROUGIT : `supprimer_l_objet` sans la transmission."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _plus_semaine(monde, _KINE).status_code == 201
    assert _numeros_kine(monde) == [None, 1, 2]
    semaine_2 = str(monde["pg"].execute(text(
        "SELECT id FROM training_weeks WHERE block_id = CAST(:b AS uuid) AND number = 2"),
        {"b": monde["bloc"]}).scalar())

    assert client_de(_COACH).delete(f"/programs/p1/weeks/{semaine_2}", headers=AUTH).status_code == 200
    assert _numeros_kine(monde) == [None, 1]


# --------------------------------------------------------------------------- #
# IL NE CRÉE PAS DE SEMAINE, MÊME EN PROLONGEANT
# --------------------------------------------------------------------------- #

def _attente(monde) -> list[str]:
    return [r[0].isoformat() for r in monde["pg"].execute(text(
        "SELECT debut FROM semaines_kine_en_attente WHERE program_id = 'p1' ORDER BY debut")).all()]


def _prevu(monde, uid: str = _KINE):
    return client_de(uid).get("/programs/p1/kine/planned-block", headers=AUTH).json()


def test_le_kine_prolonge_au_dela_du_coach_et_ses_semaines_attendent(monde):
    """Le kiné appuie deux fois sur « + Semaine » devant le coach : aucune semaine
    ne naît, les deux attendent avec leur date. Chaque « + Semaine » du coach en
    pose une, dans l'ordre.

    MUTATIONS QUI ROUGISSENT : la création rendue au kiné (une semaine 3 de trop) ;
    la seconde qui ne part pas de la première (même date, refusée en 409) ;
    `continues` à faux (l'écran annonce un bloc qui commence, il tourne déjà)."""
    _le_kine_arrive_en_semaine_2(monde)

    assert _plus_semaine(monde, _KINE).json() == {"plannedStart": "2026-09-21"}
    assert _plus_semaine(monde, _KINE).json() == {"plannedStart": "2026-09-28"}
    assert _semaines(monde) == 2
    assert _attente(monde) == ["2026-09-21", "2026-09-28"]
    assert _prevu(monde)["startDate"] == "2026-09-21"
    assert _prevu(monde)["continues"] is True

    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _attente(monde) == ["2026-09-28"]
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _attente(monde) == []
    assert _prevu(monde) is None
    assert _numeros_kine(monde) == [None, 1, 2, 3]
    for numero in (3, 4):
        assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, numero)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]


def test_le_coach_supprime_puis_recree_la_semaine_et_les_lignes_du_kine_reviennent(monde):
    """Le coach supprime une semaine à venir qui porte les lignes du kiné, puis la
    recrée : elles y reviennent, et le bloc du kiné qu'elles ouvraient avec.

    MUTATION QUI ROUGIT : `garder_les_lignes_du_kine` retiré de la suppression
    (S2 recréée sans LEG CURL)."""
    _le_kine_arrive_en_semaine_2(monde)
    semaine_2 = _semaine_de(monde, 2)["J1"]
    semaine_2 = str(monde["pg"].execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"), {"s": semaine_2}).scalar())

    assert client_de(_COACH).delete(f"/programs/p1/weeks/{semaine_2}", headers=AUTH).status_code == 200
    assert _semaines(monde) == 1
    assert _attente(monde) == ["2026-09-14"]
    # La semaine supprimée OUVRAIT le bloc du kiné : il commence, il ne continue pas.
    assert _prevu(monde)["continues"] is False

    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _attente(monde) == []
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]
    assert _numeros_kine(monde) == [None, 1]


def test_annuler_la_suppression_rend_la_semaine_sans_rien_laisser_en_attente(monde):
    """Le coach supprime puis annule : la semaine revient avec les lignes du kiné,
    et rien n'attend plus — sa semaine suivante ne les recopie pas.

    MUTATION QUI ROUGIT : `oublier_le_geste` retiré de l'annulation (S3 reçoit
    LEG CURL que le kiné n'a jamais prolongé)."""
    _le_kine_arrive_en_semaine_2(monde)
    semaine_2 = str(monde["pg"].execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"),
        {"s": _semaine_de(monde, 2)["J1"]}).scalar())
    coach = client_de(_COACH)
    geste = coach.delete(f"/programs/p1/weeks/{semaine_2}", headers=AUTH).json()["annulation"]
    assert coach.post(f"/programs/p1/suppressions/{geste}/annulation", headers=AUTH).status_code == 200
    assert _attente(monde) == []
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["LEG CURL", "SQUAT", "CURL"]

    assert _plus_semaine(monde, _COACH).status_code == 201
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 3)["J1"])] == ["SQUAT", "CURL"]


def test_une_semaine_finie_part_avec_ses_lignes_du_kine(monde, jour):
    """Une semaine passée est de l'histoire : supprimée, ses lignes du kiné partent
    avec elle (la corbeille les garde), elles n'attendent rien.

    MUTATION QUI ROUGIT : la borne `end_date >= jour` retirée (la ligne d'une
    semaine finie attend, et se poserait dans l'avenir)."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _plus_semaine(monde, _KINE).status_code == 201
    jour("2026-09-22")
    semaine_2 = str(monde["pg"].execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"),
        {"s": _semaine_de(monde, 2)["J1"]}).scalar())

    assert client_de(_COACH).delete(f"/programs/p1/weeks/{semaine_2}", headers=AUTH).status_code == 200
    assert _attente(monde) == []


def test_supprimer_le_bloc_garde_les_lignes_du_kine_a_venir(monde):
    """Même règle quand la semaine part avec son bloc.

    MUTATION QUI ROUGIT : `garder_les_lignes_du_kine` retiré de `delete_block`."""
    _le_kine_arrive_en_semaine_2(monde)
    coach = client_de(_COACH)
    macro = str(monde["pg"].execute(text(
        "SELECT macro_id FROM training_blocks WHERE id = CAST(:b AS uuid)"), {"b": monde["bloc"]}).scalar())
    r = coach.post(f"/programs/p1/macros/{macro}/blocks", headers=AUTH, json={})
    assert r.status_code == 201, r.text[:300]

    assert coach.delete(f"/programs/p1/blocks/{monde['bloc']}", headers=AUTH).status_code == 200
    assert _attente(monde) == ["2026-09-14"]
    assert [l["name"] for s in _prevu(monde, _COACH)["week"]["sessions"] for l in s["exercises"]] == ["LEG CURL"]


def test_recreer_la_semaine_qui_ouvrait_un_bloc_du_kine_le_rouvre(monde, jour):
    """La semaine supprimée ouvrait le bloc 2 du kiné : recréée, elle le rouvre,
    au lieu de devenir la semaine 2 du bloc 1.

    MUTATION QUI ROUGIT : la pose qui ne rend pas le début de bloc (`couvrir` à la
    place de `demarrer` : S3 numérotée 2)."""
    _le_kine_arrive_en_semaine_2(monde)
    jour("2026-09-16")
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    assert _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1"))).status_code == 200
    assert _generer_par(monde, _KINE).json() == {"plannedStart": "2026-09-21"}
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _numeros_kine(monde) == [None, 1, 1]
    semaine_3 = str(monde["pg"].execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"),
        {"s": _semaine_de(monde, 3)["J1"]}).scalar())

    assert client_de(_COACH).delete(f"/programs/p1/weeks/{semaine_3}", headers=AUTH).status_code == 200
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _numeros_kine(monde) == [None, 1, 1]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 3)["J1"])] == ["ROWING", "SQUAT", "CURL"]


def _seances(monde, numero: int) -> list[tuple[str, list[str]]]:
    """Les séances de la semaine, dans l'ordre, avec les noms de leurs lignes."""
    return [(r.name, r.lignes) for r in monde["pg"].execute(text(
        "SELECT s.name, array_remove(array_agg(e.name ORDER BY e.position), NULL) AS lignes "
        "  FROM training_sessions s LEFT JOIN training_exercises e ON e.session_id = s.id "
        " WHERE s.week_id = (SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)) "
        " GROUP BY s.id ORDER BY s.position"), {"s": _semaine_de(monde, numero)["J1"]})]


def test_supprimer_une_seance_garde_les_lignes_du_kine_dans_la_semaine(monde):
    """Le coach retire un jour d'une semaine à venir : ce que le kiné y avait
    prescrit passe à la séance voisine. Annuler le remet où il était.

    MUTATION QUI ROUGIT : `garder_les_lignes_de_la_seance` retiré de
    `delete_session` (LEG CURL disparaît)."""
    _le_kine_arrive_en_semaine_2(monde)
    coach, j1 = client_de(_COACH), _semaine_de(monde, 2)["J1"]
    semaine = str(monde["pg"].execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"), {"s": j1}).scalar())
    r = coach.post(f"/programs/p1/weeks/{semaine}/sessions", headers=AUTH, json={"name": "J9"})
    assert r.status_code == 201, r.text[:300]
    avant = _seances(monde, 2)

    r = coach.delete(f"/programs/p1/sessions/{j1}", headers=AUTH)
    assert r.status_code == 200, r.text[:300]
    restantes = [r[0] for r in monde["pg"].execute(text(
        "SELECT e.name FROM training_exercises e JOIN training_sessions s ON s.id = e.session_id "
        "WHERE s.week_id = CAST(:w AS uuid) AND e.kind = 'rehab'"), {"w": semaine})]
    assert restantes == ["LEG CURL"]
    assert _attente(monde) == []

    r = coach.post(f"/programs/p1/suppressions/{r.json()['annulation']}/annulation", headers=AUTH)
    assert r.status_code == 200, r.text[:300]
    assert _seances(monde, 2) == avant


def test_supprimer_la_derniere_seance_fait_attendre_les_lignes_du_kine(monde):
    """Sans séance voisine, elles attendent — et reviennent dans la première que
    le coach repose dans la semaine."""
    _le_kine_arrive_en_semaine_2(monde)
    coach, seances = client_de(_COACH), _semaine_de(monde, 2)
    semaine = str(monde["pg"].execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"), {"s": seances["J1"]}).scalar())
    for identifiant in seances.values():
        assert coach.delete(f"/programs/p1/sessions/{identifiant}", headers=AUTH).status_code == 200
    assert _attente(monde) == ["2026-09-14"]

    r = coach.post(f"/programs/p1/weeks/{semaine}/sessions", headers=AUTH, json={"name": "J1"})
    assert r.status_code == 201, r.text[:300]
    assert _attente(monde) == []
    assert "LEG CURL" in dict(_seances(monde, 2))["J1"]


def test_annuler_apres_la_pose_ailleurs_ne_double_pas_les_lignes_du_kine(monde):
    """La semaine supprimée est revenue autrement : ses lignes du kiné sont déjà
    posées dans une autre semaine. L'annulation est refusée, rien n'est doublé.

    MUTATION QUI ROUGIT : `exiger_l_attente_entiere` retiré de l'annulation."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _plus_semaine(monde, _COACH).status_code == 201
    coach = client_de(_COACH)
    semaine = {n: str(monde["pg"].execute(text(
        "SELECT week_id FROM training_sessions WHERE id = CAST(:s AS uuid)"),
        {"s": _semaine_de(monde, n)["J1"]}).scalar()) for n in (2, 3)}
    geste = coach.delete(f"/programs/p1/weeks/{semaine[2]}", headers=AUTH).json()["annulation"]
    assert _attente(monde) == ["2026-09-14"]
    # Toute écriture de date pose ce qui attend : ici, dans l'ancienne semaine 3.
    r = coach.patch(f"/programs/p1/weeks/{semaine[3]}", headers=AUTH, json={"endDate": "2026-09-28"})
    assert r.status_code == 200, r.text[:300]
    assert _attente(monde) == []

    r = coach.post(f"/programs/p1/suppressions/{geste}/annulation", headers=AUTH)
    assert (r.status_code, r.json().get("code")) == (409, "annulation_impossible")
    assert monde["pg"].execute(text(
        "SELECT count(*) FROM training_exercises WHERE name = 'LEG CURL'")).scalar() == 1


def test_le_kine_prolonge_meme_si_le_coach_a_ajoute_une_semaine_entre_temps(monde):
    """`apresSemaine` garde contre une semaine EN DOUBLE, et le kiné n'en crée
    jamais : la semaine neuve du coach est justement celle qui l'attend."""
    _le_kine_arrive_en_semaine_2(monde)
    derniere_lue = str(monde["pg"].execute(text(
        "SELECT id FROM training_weeks WHERE block_id = CAST(:b AS uuid) ORDER BY number DESC LIMIT 1"),
        {"b": monde["bloc"]}).scalar())
    assert _plus_semaine(monde, _COACH).status_code == 201
    r = client_de(_KINE).post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=AUTH,
                              json={"natures": ["rehab"], "apresSemaine": derniere_lue})
    assert r.status_code == 201, r.text[:300]
    assert r.json()["weekNumber"] == 3

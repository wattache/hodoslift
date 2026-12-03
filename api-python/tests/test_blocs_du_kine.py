"""Le kiné a ses blocs, dans les semaines du coach.

Ce que ces specs gardent :

  1. SA SEMAINE 1 EST POSÉE UNE FOIS : la semaine qui suit celle que l'athlète a
     commencée, au moment où il génère depuis sa trame. Elle ne bouge plus, et
     une fois entamée sa trame ne génère ni ne reporte plus rien.
  2. IL DÉMARRE SON BLOC AVANT D'Y ÉCRIRE : par sa trame, même vide. Avant, aucune
     ligne `rehab` ne naît.
  3. SON NUMÉRO ENJAMBE LES BLOCS DU COACH, et « + Semaine » aussi.
  4. UN NOUVEAU BLOC SE DEMANDE (`newBlock`) et repart en semaine 1.
  5. Le début d'un bloc survit à la suppression de sa semaine.

Le partage des lignes par nature vit dans `test_natures_de_ligne.py`.
"""

from sqlalchemy import text

from tests.conftest import AUTH, client_de
from tests.test_natures_de_ligne import (
    _COACH, _KINE, _apercu, _assigner, _ecrire, _entamer, _generer_par, _les_deux_trames,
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


def _le_kine_arrive_en_semaine_2(monde) -> None:
    """Le coach a généré, l'athlète a entamé la semaine 1, le kiné génère : sa
    semaine 1 est la semaine 2 du bloc."""
    _les_deux_trames(monde)
    assert _generer_par(monde, _COACH).status_code == 201
    _entamer(monde, _semaine_de(monde, 1)["J1"], "SQUAT")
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
    assert (apercu["targetWeek"], apercu["generable"], apercu["alignable"]) == (2, False, False)

    refus = _generer_par(monde, _KINE)
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "semaine_deja_remplie"
    assert _semaines(monde) == 2

    refus = _ecrire(monde, _KINE, sienne, alignWeek=True)
    assert refus.status_code == 409, refus.text[:300]
    assert refus.json()["code"] == "semaine_non_alignable"
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["LEG CURL"]


def test_avant_d_etre_entamee_sa_semaine_1_se_reporte_et_reste_la_meme(monde):
    """Tant que l'athlète ne l'a pas commencée, la semaine 1 du kiné suit sa
    trame par le report — et c'est toujours elle, même quand le coach y pose ses
    lignes puis ajoute une semaine derrière.

    MUTATION QUI ROUGIT : la marque ignorée — la cible reste la semaine 2 ici,
    mais le report y est refusé faute de bloc démarré."""
    _le_kine_arrive_en_semaine_2(monde)
    # Le premier appui pose les lignes du coach dans la semaine du kiné, le second en crée une.
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _plus_semaine(monde, _COACH).status_code == 201
    assert _semaines(monde) == 3
    sienne = _trame_du_kine(("ROWING", "J1"))

    apercu = _apercu(monde, _KINE, sienne)
    assert (apercu["targetWeek"], apercu["generable"], apercu["alignable"]) == (2, False, True)
    assert _ecrire(monde, _KINE, sienne, alignWeek=True).status_code == 200
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 2)["J1"])] == ["ROWING", "SQUAT", "CURL"]


# --------------------------------------------------------------------------- #
# IL DÉMARRE SON BLOC AVANT D'Y ÉCRIRE
# --------------------------------------------------------------------------- #

def test_le_kine_demarre_son_bloc_avant_d_y_ecrire(monde):
    """Pas de ligne `rehab` sans bloc du kiné. Il le démarre par sa trame — VIDE
    ici —, puis ajoute à la main.

    MUTATIONS QUI ROUGISSENT : `exiger_un_bloc_du_kine` retiré de la création (la
    première ligne passe) ; `generate-week` qui ne pose pas la marque sur une
    trame vide (la seconde est refusée)."""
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
# UN NOUVEAU BLOC SE DEMANDE
# --------------------------------------------------------------------------- #

def test_un_nouveau_bloc_du_kine_se_demande_et_repart_en_semaine_1(monde):
    """Sa semaine 1 entamée, le kiné démarre un NOUVEAU bloc : sa trame se pose
    dans la semaine qui suit, qui devient sa semaine 1. « + Semaine » prolonge
    ce bloc-là.

    MUTATION QUI ROUGIT : `newBlock` ignoré par `generate-week` (409)."""
    _le_kine_arrive_en_semaine_2(monde)
    sienne = _trame_du_kine(("ROWING", "J1"))
    # Tant que sa semaine 1 se reporte, rien d'autre ne lui est offert.
    assert _apercu(monde, _KINE, sienne)["newBlock"] is False

    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    assert _apercu(monde, _KINE, sienne)["newBlock"] is True
    assert _ecrire(monde, _KINE, sienne).status_code == 200
    r = _generer_par(monde, _KINE, newBlock=True)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["weekNumber"], r.json()["kineNumber"]) == (3, 1)
    assert _numeros_kine(monde) == [None, 1, 1]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 3)["J1"])] == ["ROWING"]

    r = _plus_semaine(monde, _KINE)
    assert r.status_code == 201, r.text[:300]
    assert _numeros_kine(monde) == [None, 1, 1, 2]
    assert [n for n, _, _ in _lignes_de(monde, _semaine_de(monde, 4)["J1"])] == ["ROWING"]


def test_un_bloc_neuf_ne_prolonge_pas_les_exercices_de_l_ancien(monde):
    """Le kiné démarre un nouveau bloc sur une trame VIDE, puis appuie sur
    « + Semaine » : les exercices du bloc d'avant ne reviennent pas.

    MUTATION QUI ROUGIT : « + Semaine » qui cherche ses lignes depuis le début du
    fil, et non depuis le début du bloc en cours."""
    _le_kine_arrive_en_semaine_2(monde)
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    assert _ecrire(monde, _KINE, _trame_du_kine()).status_code == 200
    assert _generer_par(monde, _KINE, newBlock=True).status_code == 201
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


def test_la_trame_d_un_bloc_suivant_ne_demarre_pas_un_bloc_du_kine_sans_qu_il_le_demande(monde):
    """Dans le nouveau bloc du coach, le kiné a un bloc qui COURT : sa trame n'y
    génère rien d'elle-même, il prolonge ou il en demande un nouveau.

    MUTATION QUI ROUGIT : `un_bloc_kine_court` qui répond toujours non (la
    génération pose une seconde semaine 1)."""
    _le_kine_arrive_en_semaine_2(monde)
    suivant = _bloc_suivant(monde)
    assert _ecrire(suivant, _COACH, _trame(s1StartDate="2026-09-21", s1EndDate="2026-09-27")).status_code == 200
    assert _generer_par(suivant, _COACH).status_code == 201
    sienne = _trame_du_kine(("ROWING", "J1"))

    apercu = _apercu(suivant, _KINE, sienne)
    assert (apercu["generable"], apercu["alignable"], apercu["newBlock"]) == (False, False, True)
    refus = _generer_par(suivant, _KINE)
    assert refus.status_code == 409, refus.text[:300]
    assert _numeros_kine(monde) == [None, 1, 2]


def test_un_bloc_du_kine_ne_demarre_pas_au_bout_d_un_bloc_que_le_coach_a_quitte(monde):
    """Le coach a ouvert le bloc suivant. Dans la trame du bloc d'AVANT, dont
    toutes les semaines sont commencées, le kiné ne se voit plus offrir de
    nouveau bloc : il naîtrait dans une semaine de plus, au bout d'un bloc que
    l'athlète a quitté. C'est dans le bloc suivant qu'il le démarre.

    MUTATION QUI ROUGIT : `un_bloc_suit` qui répond toujours non (une semaine 3
    naît au bout du premier bloc)."""
    _le_kine_arrive_en_semaine_2(monde)
    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    sienne = _trame_du_kine(("ROWING", "J1"))
    # Tant que le coach n'a pas ouvert la suite, son nouveau bloc démarre ici.
    assert _apercu(monde, _KINE, sienne)["newBlock"] is True

    suivant = _bloc_suivant(monde)
    assert _ecrire(suivant, _COACH, _trame(s1StartDate="2026-09-21", s1EndDate="2026-09-27")).status_code == 200
    assert _generer_par(suivant, _COACH).status_code == 201
    assert _apercu(monde, _KINE, sienne)["newBlock"] is False
    refus = _generer_par(monde, _KINE, newBlock=True)
    assert (refus.status_code, refus.json()["code"]) == (409, "semaine_non_alignable"), refus.text[:300]
    assert _semaines(monde) == 2

    assert _ecrire(suivant, _KINE, sienne).status_code == 200
    assert _apercu(suivant, _KINE, sienne)["newBlock"] is True
    r = _generer_par(suivant, _KINE, newBlock=True)
    assert r.status_code == 201, r.text[:300]
    assert (r.json()["weekNumber"], r.json()["kineBlock"], r.json()["kineNumber"]) == (1, 2, 1)
    assert _numeros_kine(monde) == [None, 1, 1]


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


def test_la_charpente_sert_la_place_de_chaque_semaine_chez_le_kine(monde):
    """Ce que l'écran du kiné lit : sur chaque semaine, le rang de SON bloc et son
    numéro dans ce bloc — absents avant son premier bloc. Un nouveau bloc du kiné
    est le bloc 2, qui repart en semaine 1 dans le même bloc du coach.

    MUTATIONS QUI ROUGISSENT : `_sortie_semaine` qui ne rend pas `numero_kine` ;
    `kineBlock` servi constant (le bloc 2 se lit bloc 1)."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _places_du_kine(monde) == [(1, None, None), (2, 1, 1)]

    _entamer(monde, _semaine_de(monde, 2)["J1"], "LEG CURL")
    assert _ecrire(monde, _KINE, _trame_du_kine(("ROWING", "J1"))).status_code == 200
    assert _generer_par(monde, _KINE, newBlock=True).status_code == 201
    assert _places_du_kine(monde) == [(1, None, None), (2, 1, 1), (3, 2, 1)]


def test_supprimer_la_semaine_1_du_kine_passe_le_debut_a_la_suivante(monde):
    """Le coach supprime la semaine où le bloc du kiné commençait : la suivante
    devient sa semaine 1. Sans cela, elle n'aurait plus de numéro pour lui.

    MUTATION QUI ROUGIT : `supprimer_l_objet` sans la transmission."""
    _le_kine_arrive_en_semaine_2(monde)
    assert _plus_semaine(monde, _KINE).status_code == 201
    assert _numeros_kine(monde) == [None, 1, 2]
    semaine_2 = str(monde["pg"].execute(text(
        "SELECT id FROM training_weeks WHERE block_id = CAST(:b AS uuid) AND number = 2"),
        {"b": monde["bloc"]}).scalar())

    assert client_de(_COACH).delete(f"/programs/p1/weeks/{semaine_2}", headers=AUTH).status_code == 200
    assert _numeros_kine(monde) == [None, 1]

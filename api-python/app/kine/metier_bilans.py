"""Les bilans en base : la copie du modèle, les comptes, la recherche, la mise en forme.

⚠️ L'appartenance à l'athlète fait partie de la RECHERCHE (`_UN_SQL`,
`bilan_ou_404`) : le bilan d'un autre athlète n'existe pas — 404, pas 403.
⚠️ « Renseigné » n'est pas « a une ligne » : toutes les lignes naissent avec le
bilan, c'est `_PORTE_QUELQUE_CHOSE` qui compte.
⚠️ Un résultat montre SES médias (`bilan_resultat_medias`, un instantané), jamais
ceux du test courant.
"""

from fastapi import status
from sqlalchemy import text

from app.kine import mediatheque
from app.kine import metier_bilan_videos
from app.socle.erreurs import ErreurMetier

MEDIAS_DU_RESULTAT = mediatheque.sql_medias(
    "bilan_resultat_medias", "resultat_id", "r.id")

RESULTATS_SQL = text(
    f"""
    SELECT r.id, r.test_id, r.test_libelle, r.rubrique_libelle, r.protocole,
           r.recherche, r.vues, r.cible, r.mesure, r.bilateral, r.ordre,
           r.ressenti, r.cote, r.detail, r.mesure_gauche, r.mesure_droite,
           r.charge_kg, r.materiel, r.commentaire_kine,
           {metier_bilan_videos.SQL_VIDEOS_DU_RESULTAT} AS videos,
           -- ⚠️ LES IMAGES DU RÉSULTAT, PAS CELLES DU TEST. C'est toute la
           -- différence entre montrer la consigne d'alors et celle
           -- d'aujourd'hui : `bilan_resultat_medias` est un instantané.
           {MEDIAS_DU_RESULTAT} AS medias
    FROM bilan_resultats r
    WHERE r.bilan_id = CAST(:bid AS uuid)
    ORDER BY r.ordre NULLS LAST, r.test_libelle
    """
)

# Ce dont un bilan de CET athlète peut partir : les modèles de son club, et ceux
# des clubs où son kiné exerce.
#
# ⚠️ LES DEUX, parce que le lien kiné est libre entre clubs : sans la seconde
# branche, qui suit un athlète d'ailleurs ne lui ferait pas passer son propre
# bilan. ⚠️ La même règle borne la liste ET la création.
_POUR_CET_ATHLETE = """
    (m.structure = (SELECT a.structure FROM athletes a WHERE a.id = CAST(:aid AS uuid))
     OR m.structure IN (SELECT k.structure FROM kines_de_structure k
                          JOIN athletes a ON a.kine_uid = k.uid
                         WHERE a.id = CAST(:aid AS uuid)))
"""

# Les modèles proposables à la création : ni archivés, ni vides.
MODELES_DISPO_SQL = text(
    f"""
    SELECT m.id, m.nom, m.description, m.archive,
           (SELECT count(*) FROM bilan_tests t
            JOIN bilan_rubriques r ON r.id = t.rubrique_id
            WHERE r.modele_id = m.id AND NOT t.retire) AS nb_tests
    FROM bilan_modeles m
    WHERE NOT m.archive AND {_POUR_CET_ATHLETE}
    ORDER BY m.nom
    """
)

# Le dernier bilan de l'athlète, pour pré-remplir les antécédents (§3.7).
DERNIERS_ANTECEDENTS_SQL = text(
    "SELECT antecedents FROM bilans WHERE athlete_id = :aid AND antecedents IS NOT NULL "
    "ORDER BY bilan_date DESC, cree_le DESC LIMIT 1"
)

# ⚠️ La copie du modèle, en UN SEUL ordre. `INSERT … SELECT` plutôt qu'une boucle
# Python : un aller-retour, et surtout une copie ATOMIQUE — un bilan à moitié
# constitué n'existe jamais.
COPIER_TESTS_SQL = text(
    """
    INSERT INTO bilan_resultats
        (bilan_id, test_id, test_libelle, rubrique_libelle, protocole, recherche,
         vues, cible, mesure, bilateral, ordre, charge_kg, materiel)
    SELECT CAST(:bid AS uuid), t.id, t.libelle, r.libelle, t.protocole, t.recherche,
           t.vues,
           t.cible, t.mesure, t.bilateral,
           row_number() OVER (ORDER BY r.ordre, t.ordre), t.charge_kg, t.materiel
    FROM bilan_tests t JOIN bilan_rubriques r ON r.id = t.rubrique_id
    WHERE r.modele_id = CAST(:mid AS uuid) AND NOT t.retire
    """
)


# ⚠️ Un SECOND ordre plutôt qu'une CTE, et c'est `test_id` qui le permet : chaque
# résultat garde l'identité du test dont il vient, la correspondance
# source → copie est déjà dans la table. Une CTE `RETURNING` volerait le
# `rowcount` de `COPIER_TESTS_SQL` — celui qui détecte un modèle vide. Deux ordres
# dans la MÊME transaction sont tout aussi atomiques.
COPIER_MEDIAS_SQL = text(
    """
    INSERT INTO bilan_resultat_medias (resultat_id, media_id, ordre)
    SELECT r.id, tm.media_id, tm.ordre
    FROM bilan_resultats r JOIN bilan_test_medias tm ON tm.test_id = r.test_id
    WHERE r.bilan_id = CAST(:bid AS uuid)
    """
)

_ATHLETE_SQL = text("SELECT id FROM athletes WHERE legacy_id = :legacy")

# ⚠️ « RENSEIGNÉ » n'est pas « a une ligne ». Toutes les lignes existent dès la
# création (la copie du modèle) : compter les lignes donnerait un bilan vierge
# complet. Ce qui compte, c'est qu'un champ PORTE quelque chose — c'est sur ce
# compte qu'on décide de reprendre ou de finaliser.
#
# ⚠️ `commentaire_kine` N'Y EST PAS : le compteur est lu par l'athlète, qui ne
# reçoit pas ce commentaire. « 1 sur 32 » sans rien de visible trahirait sa
# présence — et l'écran, qui compte par test sur ce qu'il reçoit, divergerait.
_PORTE_QUELQUE_CHOSE = """
    (r.ressenti IS NOT NULL OR r.detail IS NOT NULL
     OR r.mesure_gauche IS NOT NULL OR r.mesure_droite IS NOT NULL)
"""

COMPTES = f"""
    (SELECT count(*) FROM bilan_resultats r WHERE r.bilan_id = b.id) AS total,
    (SELECT count(*) FROM bilan_resultats r WHERE r.bilan_id = b.id
     AND {_PORTE_QUELQUE_CHOSE}) AS renseignes
"""


LISTE_SQL = text(
    f"""
    SELECT b.id, b.bilan_date, b.statut, b.kine_uid, b.modele_nom, {COMPTES}
    FROM bilans b
    WHERE b.athlete_id = :aid
    ORDER BY b.bilan_date DESC, b.cree_le DESC
    """
)

_UN_SQL = text(
    f"""
    SELECT b.id, b.bilan_date, b.statut, b.kine_uid, b.modele_nom,
           b.antecedents, b.notes, b.cree_le, b.modifie_le,
           b.objectif_kine, b.objectif_echeance, {COMPTES}
    FROM bilans b
    WHERE b.id = CAST(:bid AS uuid) AND b.athlete_id = :aid
    """
)


def uuid_athlete(session, legacy: str) -> str:
    uuid = session.execute(_ATHLETE_SQL, {"legacy": legacy}).scalar()
    if uuid is None:
        raise ErreurMetier("athlete_introuvable", status.HTTP_404_NOT_FOUND,
                           "athlète introuvable")
    return uuid


def bilan_a_ecrire(session, bilan_id: str, aid: str):
    """Le bilan, TENU jusqu'à la fin de la transaction.

    ⚠️ TOUTE ÉCRITURE PASSE PAR ICI : un bilan finalisé ne change plus, et cette
    règle se lit avant d'écrire. Sans le verrou, une mesure enregistrée au même
    instant que la finalisation entre dans un bilan déjà clos.

    Raises:
        ErreurMetier: `bilan_introuvable` (404)."""
    session.execute(text("SELECT 1 FROM bilans WHERE id = CAST(:bid AS uuid) AND athlete_id = :aid "
                         "FOR UPDATE"), {"bid": bilan_id, "aid": aid})
    return bilan_ou_404(session, bilan_id, aid)


def bilan_ou_404(session, bilan_id: str, aid: str):
    ligne = session.execute(_UN_SQL, {"bid": bilan_id, "aid": aid}).mappings().first()
    if ligne is None:
        raise ErreurMetier("bilan_introuvable", status.HTTP_404_NOT_FOUND,
                           "bilan introuvable")
    return ligne


def _num(v) -> float | None:
    """Le nombre en `float`, `None` restant `None`.

    ⚠️ Pas de `or 0` : il replierait un test NON RÉALISÉ sur un échec complet,
    ce que la base distingue.
    """
    return None if v is None else float(v)


def resume(ligne) -> dict:
    return {
        "id": str(ligne["id"]),
        "date": ligne["bilan_date"],
        "statut": ligne["statut"],
        "kineUid": ligne["kine_uid"],
        "modeleNom": ligne["modele_nom"],
        "testsRenseignes": ligne["renseignes"],
        "testsTotal": ligne["total"],
    }


def resultat_lu(r, *, part_du_kine: bool) -> dict:
    """Un résultat tel qu'il sort — avec le commentaire du kiné seulement pour lui."""
    lu = {
        "id": str(r["id"]),
        "testId": str(r["test_id"]) if r["test_id"] else None,
        "testLibelle": r["test_libelle"],
        "rubriqueLibelle": r["rubrique_libelle"],
        "protocole": r["protocole"],
        "recherche": r["recherche"],
        "vues": list(r["vues"] or []),
        "cible": r["cible"],
        "mesure": r["mesure"],
        "bilateral": r["bilateral"],
        "ordre": r["ordre"],
        "ressenti": r["ressenti"],
        "cote": r["cote"],
        "detail": r["detail"],
        "mesureGauche": _num(r["mesure_gauche"]),
        "mesureDroite": _num(r["mesure_droite"]),
        "chargeKg": _num(r["charge_kg"]),
        "materiel": r["materiel"],
        # ⚠️ Des URL SIGNÉES, jamais des chemins. Signer est un calcul local : le
        # faire par image ne coûte ni appel réseau ni quota.
        "medias": mediatheque.liste_lue(r["medias"]),
        "videos": metier_bilan_videos.liste_lue(r["videos"]),
    }
    if part_du_kine:
        lu["commentaireKine"] = r["commentaire_kine"]
    return lu


def bilan_lu(ligne, resultats, *, part_du_kine: bool) -> dict:
    """Le bilan entier tel qu'il sort.

    ⚠️ `part_du_kine` décide de la PRÉSENCE des clés du praticien (objectif,
    échéance, commentaire par test), pas de leur valeur : absentes pour
    l'athlète, présentes — fût-ce à `None` — pour son kiné.
    """
    lu = {
        **resume(ligne),
        "antecedents": ligne["antecedents"],
        "notes": ligne["notes"],
        "creeLe": ligne["cree_le"],
        "modifieLe": ligne["modifie_le"],
        "resultats": [resultat_lu(r, part_du_kine=part_du_kine) for r in resultats],
    }
    if part_du_kine:
        lu["objectifKine"] = ligne["objectif_kine"]
        lu["objectifEcheance"] = ligne["objectif_echeance"]
    return lu


# --------------------------------------------------------------------------- #
# Lectures et écritures — ce que les gestionnaires appellent
# --------------------------------------------------------------------------- #

#: camelCase du contrat → colonne, pour la méta d'un bilan et pour un résultat.
_COLONNES_META = {"date": "bilan_date", "antecedents": "antecedents",
                  "notes": "notes", "statut": "statut",
                  "objectifKine": "objectif_kine", "objectifEcheance": "objectif_echeance"}
_COLONNES_RESULTAT = {"ressenti": "ressenti", "cote": "cote", "detail": "detail",
                      "mesureGauche": "mesure_gauche", "mesureDroite": "mesure_droite",
                      "chargeKg": "charge_kg", "commentaireKine": "commentaire_kine"}


def modeles_disponibles(session, aid: str) -> list:
    return session.execute(MODELES_DISPO_SQL, {"aid": aid}).mappings().all()


def bilans_de(session, aid: str) -> list:
    return session.execute(LISTE_SQL, {"aid": aid}).mappings().all()


def resultats_de(session, bilan_id: str) -> list:
    return session.execute(RESULTATS_SQL, {"bid": bilan_id}).mappings().all()


def modele_a_copier_ou_404(session, modele_id: str, aid: str):
    """Le modèle dont un bilan de cet athlète va copier les tests.

    Raises:
        ErreurMetier: `modele_introuvable` (404).
    """
    modele = session.execute(text(
        f"SELECT m.id, m.nom FROM bilan_modeles m WHERE m.id = CAST(:mid AS uuid) AND {_POUR_CET_ATHLETE}"),
        {"mid": modele_id, "aid": aid}).mappings().first()
    if modele is None:
        raise ErreurMetier("modele_introuvable", status.HTTP_404_NOT_FOUND,
                           "modèle de bilan introuvable")
    return modele


def kine_de_l_athlete(session, aid: str) -> str | None:
    return session.execute(
        text("SELECT kine_uid FROM athletes WHERE id = :a"), {"a": aid}).scalar()


def derniers_antecedents(session, aid: str):
    return session.execute(DERNIERS_ANTECEDENTS_SQL, {"aid": aid}).scalar()


# ⚠️ « VIERGE » est plus strict que « zéro renseigné » : le compteur ignore les
# notes, la part du kiné et les vidéos, qui sont pourtant une trace humaine. Un
# bilan qui en porte une est un travail en cours, jamais réutilisé.
_VIERGE_SQL = text(
    f"""
    SELECT b.id FROM bilans b
    WHERE b.athlete_id = :aid AND b.modele_id = CAST(:mid AS uuid)
      AND b.statut = 'en_cours'
      AND b.notes IS NULL AND b.objectif_kine IS NULL AND b.objectif_echeance IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM bilan_resultats r
        WHERE r.bilan_id = b.id
          AND ({_PORTE_QUELQUE_CHOSE} OR r.commentaire_kine IS NOT NULL
               OR EXISTS (SELECT 1 FROM bilan_resultat_videos v
                          WHERE v.resultat_id = r.id)))
    ORDER BY b.cree_le DESC
    LIMIT 1
    """
)


def tenir_l_athlete(session, aid: str) -> None:
    """Une ouverture de bilan à la fois : deux clics rapprochés ne liraient ni l'un
    ni l'autre le bilan vierge que l'autre est en train de créer."""
    session.execute(text("SELECT 1 FROM athletes WHERE id = :aid FOR NO KEY UPDATE"), {"aid": aid})


def bilan_vierge(session, aid: str, modele_id: str) -> str | None:
    """Le bilan `en_cours` de ce modèle sur lequel personne n'a rien laissé, TENU.

    ⚠️ RELU UNE FOIS TENU : une mesure en train de s'y écrire ne se voit qu'après
    l'avoir attendue. Le rouvrir alors redaterait un bilan en cours."""
    vu = None
    while True:
        bid = session.execute(_VIERGE_SQL, {"aid": aid, "mid": modele_id}).scalar()
        if bid is None or bid == vu:
            return None if bid is None else str(bid)
        session.execute(text("SELECT 1 FROM bilans WHERE id = :bid "
                             "FOR UPDATE"), {"bid": bid})
        vu = bid


def rouvrir_un_bilan(session, bilan_id: str, *, date, kine_uid: str | None,
                     antecedents) -> None:
    """Remet un bilan vierge à la date demandée, comme s'il venait d'être ouvert.

    Le kiné qui rouvre devient celui qui conduit ; l'athlète qui rouvre ne retire
    pas le kiné déjà nommé. Des antécédents absents gardent ceux du report.
    """
    session.execute(text(
        "UPDATE bilans SET bilan_date = :d, kine_uid = COALESCE(:kine, kine_uid), "
        "antecedents = COALESCE(:ant, antecedents), modifie_le = now() "
        "WHERE id = CAST(:bid AS uuid)"),
        {"bid": bilan_id, "d": date, "kine": kine_uid, "ant": antecedents})


def ouvrir_un_bilan(session, *, aid: str, modele_id: str, modele_nom: str, date,
                    kine_uid: str | None, antecedents):
    """Insère le bilan, SANS ses résultats : `copier_les_tests` les fait naître."""
    return session.execute(text(
        "INSERT INTO bilans (athlete_id, modele_id, modele_nom, bilan_date, "
        "kine_uid, antecedents) "
        "VALUES (:aid, CAST(:mid AS uuid), :nom, :d, :kine, :ant) RETURNING id"),
        {"aid": aid, "mid": modele_id, "nom": modele_nom,
         "d": date, "kine": kine_uid, "ant": antecedents}).scalar()


def copier_les_tests(session, bilan_id: str, modele_id: str) -> int:
    """Le nombre de tests copiés — zéro dit que le modèle est VIDE."""
    return session.execute(COPIER_TESTS_SQL, {"bid": bilan_id, "mid": modele_id}).rowcount


def copier_les_medias(session, bilan_id: str) -> None:
    session.execute(COPIER_MEDIAS_SQL, {"bid": bilan_id})


def ecrire_la_meta(session, bilan_id: str, champs: dict) -> None:
    sets = ", ".join(f"{_COLONNES_META[k]} = :{k}" for k in champs)
    session.execute(text(
        f"UPDATE bilans SET {sets}, modifie_le = now() WHERE id = CAST(:bid AS uuid)"),
        {**champs, "bid": bilan_id})


def resultat_ou_404(session, resultat_id: str, bilan_id: str):
    """⚠️ L'appartenance au bilan fait partie de la RECHERCHE.

    Raises:
        ErreurMetier: `resultat_introuvable` (404).
    """
    resultat = session.execute(text(
        "SELECT mesure, bilateral, ressenti, vues FROM bilan_resultats "
        "WHERE id = CAST(:rid AS uuid) AND bilan_id = CAST(:bid AS uuid)"),
        {"rid": resultat_id, "bid": bilan_id}).mappings().first()
    if resultat is None:
        raise ErreurMetier("resultat_introuvable", status.HTTP_404_NOT_FOUND,
                           "résultat introuvable dans ce bilan")
    return resultat


def ecrire_un_resultat(session, bilan_id: str, resultat_id: str, champs: dict) -> None:
    """Écrit le résultat ET horodate le bilan qui le porte."""
    sets = ", ".join(f"{_COLONNES_RESULTAT[k]} = :{k}" for k in champs)
    session.execute(text(
        f"UPDATE bilan_resultats SET {sets}, modifie_le = now() "
        "WHERE id = CAST(:rid AS uuid)"), {**champs, "rid": resultat_id})
    session.execute(text(
        "UPDATE bilans SET modifie_le = now() WHERE id = CAST(:bid AS uuid)"),
        {"bid": bilan_id})


def supprimer_le_bilan(session, bilan_id: str) -> None:
    session.execute(text("DELETE FROM bilans WHERE id = CAST(:bid AS uuid)"),
                    {"bid": bilan_id})

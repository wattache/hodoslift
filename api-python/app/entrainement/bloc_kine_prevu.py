"""Le bloc du kiné démarre par les dates — et attend sa semaine quand elle n'existe pas.

Le kiné génère : son bloc démarre la semaine qui suit la semaine en cours. Si le
coach l'a déjà créée, les lignes y sont posées tout de suite. Sinon, la trame
attend dans `blocs_kine_prevus`, et chaque chemin qui crée ou redate une semaine
appelle `poser_le_bloc_kine_prevu`, qui la pose dès que la semaine existe.

Ses SEMAINES attendent de la même façon (`semaines_kine_en_attente`) : celle
qu'il prolonge au-delà de la dernière semaine du coach, et celles qu'emporte une
suppression du coach. La même pose les rend.

⚠️ LE KINÉ NE CRÉE JAMAIS DE SEMAINE : la structure est au coach.
⚠️ UNE SUPPRESSION DU COACH N'EMPORTE PAS CE QUI ATTEND LE KINÉ : les lignes du
kiné d'une semaine à venir attendent la suivante (`garder_les_lignes_du_kine`),
celles d'une séance passent à sa voisine (`garder_les_lignes_de_la_seance`).
⚠️ UN CHEMIN DE CRÉATION QUI OUBLIE D'APPELER LA POSE laisse un bloc prévu dont
la semaine existe : `make invariants` le refuse (`bloc_kine_prevu_sans_semaine`).
"""

from __future__ import annotations

import json
from datetime import date, timedelta
from typing import Any, NamedTuple

from fastapi import status
from sqlalchemy import text

from app.entrainement import metier_training_lines as metier_lignes
from app.entrainement import metier_training_structure as metier
from app.entrainement.arbre_creation import repositionner
from app.entrainement.alignement_semaine import aligner_la_semaine_1, dans_la_portee, poser_ses_lignes
from app.entrainement.generation_semaine import generer_semaine
from app.entrainement.schemas_training_structure import BaseContent
from app.socle.erreurs import ErreurMetier

#: Ce que le kiné écrit, et seulement cela.
_REHAB = frozenset({"rehab"})


class Periode(NamedTuple):
    debut: date
    fin: date


def aujourd_hui(conn) -> date:
    """La date du jour, dans le fuseau de la session (Europe/Paris, `db.py`)."""
    return conn.execute(text("SELECT current_date")).scalar()


_SEMAINES_DATEES = text("""
    SELECT w.start_date, w.end_date
      FROM training_weeks w
      JOIN training_blocks b ON b.id = w.block_id
      JOIN training_macros m ON m.id = b.macro_id
     WHERE m.program_id = :pid AND w.start_date IS NOT NULL AND w.end_date IS NOT NULL
""")


def semaine_visee(conn, program_id: str) -> Periode:
    """La semaine où démarre le prochain bloc du kiné : celle qui suit la semaine en cours.

    ⚠️ SUR LE DÉCOUPAGE DE L'ATHLÈTE, PAS SUR LE CALENDRIER : ses semaines ne
    commencent pas toutes un lundi et ne durent pas toutes 7 jours. La semaine en
    cours est celle du programme qui couvre aujourd'hui ; sans elle, le découpage
    se prolonge depuis sa dernière semaine. Sans aucune semaine datée, c'est le
    lundi qui suit."""
    jour = aujourd_hui(conn)
    semaines = [(d, f) for d, f in conn.execute(_SEMAINES_DATEES, {"pid": program_id}).all()]
    couvrantes = [(d, f) for d, f in semaines if d <= jour <= f]
    if couvrantes:
        # Deux semaines peuvent se chevaucher, au passage d'un bloc à l'autre :
        # la semaine en cours finit avec la plus tardive.
        d, f = max(couvrantes, key=lambda s: s[1])
        return Periode(f + timedelta(days=1), f + timedelta(days=(f - d).days + 1))
    a_venir = [(d, f) for d, f in semaines if d > jour]
    if a_venir:
        return Periode(*min(a_venir))
    if semaines:
        d, f = max(semaines, key=lambda s: s[1])
        longueur = (f - d).days + 1
        debut = f + timedelta(days=1)
        while debut <= jour:
            debut += timedelta(days=longueur)
        return Periode(debut, debut + timedelta(days=longueur - 1))
    lundi = jour + timedelta(days=7 - jour.weekday())
    return Periode(lundi, lundi + timedelta(days=6))


_SEMAINE_D_ACCUEIL = text("""
    SELECT w.id::text AS week_id, w.block_id::text AS block_id,
           EXISTS (SELECT 1 FROM training_sessions s WHERE s.week_id = w.id) AS a_ses_seances,
           jsonb_array_length(coalesce(b.day_split, '[]'::jsonb)) > 0 AS a_ses_jours
      FROM training_weeks w
      JOIN training_blocks b ON b.id = w.block_id
      JOIN training_macros m ON m.id = b.macro_id
     WHERE m.program_id = :pid AND w.start_date >= :debut
     ORDER BY w.start_date, m.number, b.number, w.number
     LIMIT 1
""")


def semaine_qui_recoit(conn, program_id: str, debut: date) -> dict[str, str] | None:
    """La première semaine du programme qui commence à `debut` ou après : celle où
    le bloc se pose, quand elle est prête à le recevoir ; `None` sinon.

    ⚠️ ELLE ATTEND LES SÉANCES ET LES JOURS DU COACH : les lignes du kiné se rangent
    dans ses séances, par jour de la grille (`daySplit`) du bloc qui la porte.
    Sans eux, la pose démarrerait un bloc sans aucune ligne ; le bloc reste prévu
    jusqu'au geste du coach qui les apporte. On ne passe pas pour autant à une
    semaine plus loin : le coach ne saute pas de semaine."""
    row = conn.execute(_SEMAINE_D_ACCUEIL, {"pid": program_id, "debut": debut}).mappings().first()
    if row is None or not (row["a_ses_seances"] and row["a_ses_jours"]):
        return None
    return {"week_id": row["week_id"], "block_id": row["block_id"]}


def lire(conn, program_id: str) -> dict[str, Any] | None:
    """Le bloc prévu du programme, ou `None`."""
    row = conn.execute(text(
        "SELECT debut, trame, kine_uid FROM blocs_kine_prevus WHERE program_id = :pid"),
        {"pid": program_id}).mappings().first()
    return dict(row) if row else None


def prevoir(conn, program_id: str, debut: date, base: dict[str, Any], kine_uid: str) -> None:
    """Pose le bloc prévu — en remplaçant celui qui attendait déjà, et les
    semaines du kiné qui attendaient à sa date ou après : un bloc neuf ne
    prolonge pas l'ancien."""
    conn.execute(text("DELETE FROM semaines_kine_en_attente WHERE program_id = :pid AND debut >= :debut"),
                 {"pid": program_id, "debut": debut})
    trame = {k: v for k, v in base.items() if k in BaseContent.model_fields}
    conn.execute(text("""
        INSERT INTO blocs_kine_prevus (program_id, debut, trame, kine_uid)
        VALUES (:pid, :debut, CAST(:trame AS jsonb), :uid)
        ON CONFLICT (program_id) DO UPDATE
           SET debut = EXCLUDED.debut, trame = EXCLUDED.trame,
               kine_uid = EXCLUDED.kine_uid, cree_le = now()
    """), {"pid": program_id, "debut": debut, "trame": json.dumps(trame, default=str),
           "uid": kine_uid})


def poser_le_bloc_kine_prevu(conn, program_id: str, *, strict: bool = False) -> str | None:
    """Pose le bloc prévu dans sa semaine, si elle existe ; rend son id, ou `None`.

    La première semaine du programme qui commence à `debut` ou après, et qui a des
    séances, devient la semaine 1 d'un bloc du kiné : sa trame est copiée dans la
    BASE du bloc du coach qui la porte, puis reportée sur elle — ses lignes `rehab`
    seules, dans les séances du coach.

    `strict` : le refus du report remonte (le kiné qui génère l'apprend). Sinon
    — le coach qui crée une semaine —, le bloc reste prévu et le geste du coach
    passe : l'invariant le signale.

    Raises:
        ErreurMetier: `semaine_non_alignable` (409), sous `strict` seulement."""
    # Les semaines qui attendent passent d'abord : elles précèdent le bloc prévu.
    poser_les_semaines_en_attente(conn, program_id)
    prevu = lire(conn, program_id)
    if prevu is None:
        return None
    accueil = semaine_qui_recoit(conn, program_id, prevu["debut"])
    if accueil is None:
        return None
    point = conn.begin_nested()
    try:
        metier.ecrire_la_base(conn, accueil["block_id"], BaseContent.model_validate(prevu["trame"]), _REHAB)
        metier.demarrer_un_bloc_kine(conn, accueil["week_id"])
        aligner_la_semaine_1(conn, program_id, accueil["block_id"], prevu["kine_uid"], _REHAB)
        conn.execute(text("DELETE FROM blocs_kine_prevus WHERE program_id = :pid"), {"pid": program_id})
    except ErreurMetier:
        point.rollback()
        if strict:
            raise
        return None
    point.commit()
    return accueil["week_id"]


def apercu(conn, program_id: str) -> dict[str, Any] | None:
    """Ce qui se posera en premier : sa date, et ses lignes du kiné seules.

    Une semaine en attente précède toujours le bloc prévu (`prevoir`).

    ⚠️ ELLE N'EST PAS UN BLOC QUI COMMENCE : `continues` le dit, sinon l'écran
    annonce « à partir du » un bloc que l'athlète fait déjà."""
    attente = semaines_en_attente(conn, program_id)
    if attente:
        premiere = attente[0]
        semaine = {"weekNumber": 1, "name": None, "hidden": False,
                   "startDate": premiere["debut"].isoformat(), "endDate": premiere["fin"].isoformat(),
                   "sessions": [{"name": s.get("name"), "sessionDate": None, "exercises": s["exercises"]}
                                for s in premiere["seances"] if s.get("exercises")]}
        return {"startDate": premiere["debut"].isoformat(), "continues": not premiere["debut_de_bloc"],
                "week": metier.en_semaine_lue(semaine, identifiant="attente-kine")}
    prevu = lire(conn, program_id)
    if prevu is None:
        return None
    semaine = generer_semaine(BaseContent.model_validate(prevu["trame"]).model_dump(), graine_id="apercu-kine")
    seances = [s for s in dans_la_portee(semaine["sessions"], _REHAB) if s["exercises"]]
    return {"startDate": prevu["debut"].isoformat(), "continues": False,
            "week": metier.en_semaine_lue({**semaine, "sessions": seances}, identifiant="apercu-kine")}


# --------------------------------------------------------------------------- #
# Les semaines du kiné qui attendent celle du coach
# --------------------------------------------------------------------------- #

def semaines_en_attente(conn, program_id: str) -> list[dict[str, Any]]:
    """Les semaines du kiné qui attendent, dans l'ordre des dates."""
    return [dict(r) for r in conn.execute(text(
        "SELECT debut, fin, seances, uid, debut_de_bloc FROM semaines_kine_en_attente "
        "WHERE program_id = :pid ORDER BY debut"), {"pid": program_id}).mappings().all()]


def mettre_en_attente(conn, program_id: str, debut: date, fin: date,
                      seances: list[dict[str, Any]], uid: str, geste: str | None = None,
                      debut_de_bloc: bool = False) -> None:
    """Range une semaine du kiné en attente de celle du coach.

    Raises:
        ErreurMetier: `semaine_non_alignable` (409), si une semaine du kiné
            attend déjà à cette date."""
    gardees = [{"name": s.get("name"), "exercises": s["exercises"]} for s in seances if s.get("exercises")]
    inseree = conn.execute(text("""
        INSERT INTO semaines_kine_en_attente (program_id, debut, fin, seances, uid, geste, debut_de_bloc)
        VALUES (:pid, :debut, :fin, CAST(:seances AS jsonb), :uid, CAST(:geste AS uuid), :ouvre)
        ON CONFLICT (program_id, debut) DO NOTHING
        RETURNING 1
    """), {"pid": program_id, "debut": debut, "fin": fin, "uid": uid, "geste": geste, "ouvre": debut_de_bloc,
           "seances": json.dumps(gardees, default=str)}).first()
    if inseree is None:
        raise ErreurMetier("semaine_non_alignable", status.HTTP_409_CONFLICT,
                           f"une semaine du kiné attend déjà au {debut.isoformat()}")


# La semaine qui reçoit : la première qui commence à `debut` ou après, a des
# séances, et ne porte aucune ligne du kiné. Celle qui en porte déjà est à lui :
# la suivante attend son tour, elle ne s'y mélange pas.
_SEMAINE_LIBRE = text("""
    SELECT w.id::text AS week_id, w.start_date
      FROM training_weeks w
      JOIN training_blocks b ON b.id = w.block_id
      JOIN training_macros m ON m.id = b.macro_id
     WHERE m.program_id = :pid AND w.start_date >= :debut
       AND EXISTS (SELECT 1 FROM training_sessions s WHERE s.week_id = w.id)
       AND NOT EXISTS (SELECT 1 FROM training_sessions s
                         JOIN training_exercises e ON e.session_id = s.id
                        WHERE s.week_id = w.id AND e.kind = 'rehab')
     ORDER BY w.start_date, m.number, b.number, w.number
     LIMIT 1
""")


def poser_les_semaines_en_attente(conn, program_id: str) -> dict[date, str]:
    """Pose chaque semaine en attente dans la semaine qui la reçoit, dans l'ordre
    des dates ; rend, par date d'attente, la semaine qui l'a reçue.

    ⚠️ DANS L'ORDRE, ET SANS SAUT : la première qui ne trouve pas de semaine
    retient les suivantes. Le kiné ne voit pas sa semaine 3 posée avant sa 2."""
    posees: dict[date, str] = {}
    apres: date | None = None
    for attente in semaines_en_attente(conn, program_id):
        debut = attente["debut"] if apres is None else max(attente["debut"], apres + timedelta(days=1))
        libre = conn.execute(_SEMAINE_LIBRE, {"pid": program_id, "debut": debut}).mappings().first()
        if libre is None:
            break
        _poser_dans(conn, program_id, libre["week_id"], attente["seances"], attente["uid"])
        # La semaine qui reçoit est dans un bloc du kiné : celui que ses lignes
        # ouvraient, sinon celui qu'elles prolongent — à défaut, un neuf.
        if attente["debut_de_bloc"]:
            metier.demarrer_un_bloc_kine(conn, libre["week_id"])
        else:
            metier.couvrir_par_un_bloc_kine(conn, libre["week_id"])
        conn.execute(text("DELETE FROM semaines_kine_en_attente WHERE program_id = :pid AND debut = :debut"),
                     {"pid": program_id, "debut": attente["debut"]})
        posees[attente["debut"]] = libre["week_id"]
        apres = libre["start_date"]
    return posees


def _poser_dans(conn, program_id: str, week_id: str, seances: list[dict[str, Any]], uid: str) -> None:
    """Ajoute les lignes du kiné aux séances du coach : la séance du même nom,
    sinon celle du même rang, sinon la dernière.

    ⚠️ AUCUNE LIGNE NE SE PERD : le coach a pu renommer ou retirer un jour entre
    la mise en attente et la pose. `poser_ses_lignes` écarte une séance qu'il ne
    retrouve pas ; on la lui donne donc toujours sous un nom qui existe."""
    semaine = metier.relire_semaine(conn, program_id, week_id)
    noms = [s["name"] for s in semaine["sessions"]]
    par_seance: dict[str, list[dict[str, Any]]] = {}
    for rang, seance in enumerate(seances):
        cible = seance.get("name") if seance.get("name") in noms else noms[min(rang, len(noms) - 1)]
        par_seance.setdefault(cible, []).extend(seance["exercises"])
    poser_ses_lignes(conn, semaine, [{"name": nom, "exercises": lignes} for nom, lignes in par_seance.items()],
                     _REHAB, uid)


# Les semaines qu'emporte une suppression du coach et qui portent des lignes du
# kiné, encore à venir — une semaine finie est de l'histoire, elle part avec.
_SEMAINES_DU_KINE_EMPORTEES = {
    niveau: text(f"""
        SELECT w.id::text AS week_id, w.start_date, w.end_date, w.debut_de_bloc_kine
          FROM training_weeks w
          JOIN training_blocks b ON b.id = w.block_id
          JOIN training_macros m ON m.id = b.macro_id
         WHERE {colonne} = CAST(:id AS uuid)
           AND w.start_date IS NOT NULL AND w.end_date >= :jour
           AND EXISTS (SELECT 1 FROM training_sessions s
                         JOIN training_exercises e ON e.session_id = s.id
                        WHERE s.week_id = w.id AND e.kind = 'rehab')
         ORDER BY m.number, b.number, w.number
    """)
    for niveau, colonne in {"macro": "m.id", "bloc": "b.id", "semaine": "w.id"}.items()
}


def garder_les_lignes_du_kine(conn, program_id: str, niveau: str, objet_id: str,
                              uid: str, geste: str) -> None:
    """Met en attente les lignes du kiné des semaines à venir que la suppression
    du coach emporte. À appeler AVANT de supprimer, dans le geste annulable.

    Elles se posent dans la prochaine semaine du coach à leur date ou après —
    celle qu'il recrée, typiquement. Annuler la suppression les retire de
    l'attente (`oublier_le_geste`) : la semaine revient avec elles."""
    for semaine in conn.execute(_SEMAINES_DU_KINE_EMPORTEES[niveau],
                                {"id": objet_id, "jour": aujourd_hui(conn)}).mappings().all():
        lue = metier.relire_semaine(conn, program_id, semaine["week_id"])
        mettre_en_attente(conn, program_id, semaine["start_date"], semaine["end_date"],
                          dans_la_portee(lue["sessions"], _REHAB), uid, geste,
                          debut_de_bloc=semaine["debut_de_bloc_kine"])


def garder_les_lignes_de_la_seance(conn, program_id: str, seance, uid: str, geste: str) -> None:
    """Passe à la séance voisine les lignes du kiné de celle que le coach supprime.
    À appeler AVANT de supprimer, dans le geste annulable.

    La voisine est celle qui prend son rang, sinon la dernière — la règle de
    `_poser_dans`. Sans voisine, elles attendent la prochaine séance du coach. Une
    semaine finie est de l'histoire : ses lignes partent avec la séance.

    Raises:
        ErreurMetier: `semaine_non_alignable` (409), quand il ne reste pas de
            séance et qu'une semaine du kiné attend déjà à cette date."""
    session_id, week_id = str(seance["id"]), str(seance["week_id"])
    semaine = conn.execute(text(
        "SELECT start_date, end_date FROM training_weeks WHERE id = CAST(:w AS uuid) "
        "   AND (end_date IS NULL OR end_date >= :jour) "
        "   AND EXISTS (SELECT 1 FROM training_exercises WHERE session_id = CAST(:s AS uuid) AND kind = 'rehab')"),
        {"w": week_id, "s": session_id, "jour": aujourd_hui(conn)}).mappings().first()
    if semaine is None:
        return
    voisine = conn.execute(text(
        "SELECT v.id::text FROM training_sessions v JOIN training_sessions s ON s.week_id = v.week_id "
        " WHERE s.id = CAST(:s AS uuid) AND v.id <> s.id "
        " ORDER BY v.position > s.position DESC, abs(v.position - s.position) LIMIT 1"), {"s": session_id}).scalar()
    if voisine is not None:
        conn.execute(text(
            "UPDATE training_exercises e SET session_id = CAST(:v AS uuid), position = t.rang "
            "  FROM (SELECT id, row_number() OVER (ORDER BY position) - 1 "
            "             + (SELECT count(*) FROM training_exercises WHERE session_id = CAST(:v AS uuid)) AS rang "
            "          FROM training_exercises WHERE session_id = CAST(:s AS uuid) AND kind = 'rehab') t "
            " WHERE e.id = t.id"), {"v": voisine, "s": session_id})
        repositionner(conn, "training_exercises", "session_id", voisine)
        metier_lignes.ranger_les_natures(conn, voisine)
        metier_lignes.ranger_les_liens(conn, voisine)
    elif semaine["start_date"] is not None and semaine["end_date"] is not None:
        lue = metier.relire_semaine(conn, program_id, week_id)
        mettre_en_attente(conn, program_id, semaine["start_date"], semaine["end_date"],
                          dans_la_portee(lue["sessions"], _REHAB), uid, geste)


# Les semaines à venir dont le geste a supprimé des lignes du kiné : chacune a mis
# une semaine en attente. Une semaine vidée de ses séances
# est toujours en place, une semaine supprimée n'est plus que dans la corbeille.
_SEMAINES_MISES_EN_ATTENTE = text("""
    SELECT count(DISTINCT s.ligne ->> 'week_id')
      FROM corbeille s
      JOIN corbeille e ON e.geste = s.geste AND e.table_origine = 'training_exercises'
                      AND e.effet = 'supprimee' AND e.ligne ->> 'session_id' = s.cle ->> 'id'
                      AND e.ligne ->> 'kind' = 'rehab'
      LEFT JOIN corbeille g ON g.geste = s.geste AND g.table_origine = 'training_weeks'
                           AND g.effet = 'supprimee' AND g.cle ->> 'id' = s.ligne ->> 'week_id'
      LEFT JOIN training_weeks w ON w.id = (s.ligne ->> 'week_id')::uuid
     WHERE s.geste = CAST(:geste AS uuid) AND s.program_id = :pid AND s.uid = :uid
       AND s.table_origine = 'training_sessions' AND s.effet = 'supprimee'
       AND COALESCE((g.ligne ->> 'start_date')::date, w.start_date) IS NOT NULL
       AND COALESCE((g.ligne ->> 'end_date')::date, w.end_date) >= :jour
""")


def exiger_l_attente_entiere(conn, program_id: str, uid: str, geste: str) -> None:
    """Refuse d'annuler une suppression dont les lignes du kiné sont déjà reposées.

    ⚠️ La semaine reviendrait AVEC ses lignes, et l'athlète les ferait deux fois.
    À appeler AVANT d'annuler : la corbeille dit ce que le geste a mis en attente.

    Raises:
        ErreurMetier: `annulation_impossible` (409)."""
    mises = conn.execute(_SEMAINES_MISES_EN_ATTENTE, {"geste": geste, "pid": program_id, "uid": uid,
                                                      "jour": aujourd_hui(conn)}).scalar()
    attendent = conn.execute(text(
        "SELECT count(*) FROM semaines_kine_en_attente WHERE program_id = :pid AND geste = CAST(:g AS uuid)"),
        {"pid": program_id, "g": geste}).scalar()
    if attendent < mises:
        raise ErreurMetier("annulation_impossible", status.HTTP_409_CONFLICT,
                           detail="les lignes du kiné sont déjà posées dans une autre semaine")


def oublier_le_geste(conn, program_id: str, geste: str) -> None:
    """Retire de l'attente ce qu'une suppression annulée y avait mis."""
    conn.execute(text("DELETE FROM semaines_kine_en_attente WHERE program_id = :pid AND geste = CAST(:g AS uuid)"),
                 {"pid": program_id, "g": geste})

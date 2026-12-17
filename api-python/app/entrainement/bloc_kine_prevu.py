"""Le bloc du kiné démarre par les dates — et attend sa semaine quand elle n'existe pas.

Le kiné génère : son bloc démarre la semaine qui suit la semaine en cours. Si le
coach l'a déjà créée, les lignes y sont posées tout de suite. Sinon, la trame
attend dans `blocs_kine_prevus`, et chaque chemin qui crée ou redate une semaine
appelle `poser_le_bloc_kine_prevu`, qui la pose dès que la semaine existe.

⚠️ LE KINÉ NE CRÉE JAMAIS DE SEMAINE ICI : la structure est au coach.
⚠️ UN CHEMIN DE CRÉATION QUI OUBLIE D'APPELER LA POSE laisse un bloc prévu dont
la semaine existe : `make invariants` le refuse (`bloc_kine_prevu_sans_semaine`).
"""

from __future__ import annotations

import json
from datetime import date, timedelta
from typing import Any, NamedTuple

from sqlalchemy import text

from app.entrainement import metier_training_structure as metier
from app.entrainement.alignement_semaine import aligner_la_semaine_1, dans_la_portee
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
    """Pose le bloc prévu — en remplaçant celui qui attendait déjà."""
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
    """Ce que le bloc prévu posera : sa date, et la semaine que sa trame génère, lignes du kiné seules."""
    prevu = lire(conn, program_id)
    if prevu is None:
        return None
    semaine = generer_semaine(BaseContent.model_validate(prevu["trame"]).model_dump(), graine_id="apercu-kine")
    seances = [s for s in dans_la_portee(semaine["sessions"], _REHAB) if s["exercises"]]
    return {"startDate": prevu["debut"].isoformat(),
            "week": metier.en_semaine_lue({**semaine, "sessions": seances}, identifiant="apercu-kine")}

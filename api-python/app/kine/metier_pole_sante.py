"""Le pôle santé : les patients d'un kiné, et le kiné que l'athlète se choisit.

⚠️ « SUIVI TERMINÉ » EST UN RANGEMENT, PAS UN DÉTACHEMENT. `kine_uid` reste : le
kiné garde ses accès, l'athlète peut encore lui signaler. Seule la liste où la
fiche paraît change.

⚠️ SES PATIENTS SONT CEUX DONT IL EST LE KINÉ ATTITRÉ (`kine_uid`), et rien
d'autre. Un accès support ouvre le lien `kine` sur une fiche sans faire de son
porteur le kiné : la fiche d'un autre praticien paraîtrait dans sa liste. Qui
n'est le kiné de personne reçoit une liste vide.
"""

from fastapi import status
from sqlalchemy import text

from app.entrainement.records import TRACE_ARBRE, travail_note_sans_ressenti
from app.personnes import metier_roles
from app.socle.erreurs import ErreurMetier

# LES PATIENTS — une requête, quel que soit leur nombre.
#
# `dl` : la dernière note d'une douleur que l'athlète n'a pas close.
#
# `sem` : SA SEMAINE EN COURS, la dernière du programme où il a noté quelque
# chose. Un FAIT, pas une date : les semaines ne sont pas toutes datées, et on
# n'attend pas lundi pour faire la séance de lundi.
#
# `k` : dans cette semaine, les séances qui portent un exercice kiné, et celles
# où ils sont TOUS faits. ⚠️ « Fait » est `TRACE_ARBRE`, la seule définition de
# « réalisé » — ne pas en écrire une seconde ici. Une ligne sans mouvement n'est
# pas un exercice : elle ne compte ni d'un côté ni de l'autre.
#
# ⚠️ L'ORDRE SE DÉCIDE ICI, pas à l'écran : ceux qui ont mal d'abord, la note la
# plus fraîche en tête, puis l'alphabet.
_PATIENTS_SQL = text(f"""
    SELECT a.legacy_id, a.first_name, a.last_name, a.suivi_kine_termine_le,
           (SELECT p.id FROM programs p WHERE p.athlete_id = a.id LIMIT 1) AS program_id,
           dl.nom, dl.intensite, dl.log_date,
           k.prevues, k.faites
      FROM athletes a
      LEFT JOIN LATERAL (
          SELECT d.nom, l.intensite, l.log_date
            FROM douleurs d
            JOIN douleur_logs l ON l.douleur_id = d.id
           WHERE d.athlete_id = a.id AND d.fin IS NULL
           ORDER BY l.log_date DESC, l.intensite DESC, d.nom
           LIMIT 1
      ) dl ON true
      LEFT JOIN LATERAL (
          SELECT w.id
            FROM training_weeks  w
            JOIN training_blocks b ON b.id = w.block_id
            JOIN training_macros m ON m.id = b.macro_id
            JOIN programs        p ON p.id = m.program_id
           WHERE p.athlete_id = a.id
             AND EXISTS (SELECT 1 FROM training_exercises x
                           JOIN training_sessions s ON s.id = x.session_id
                          WHERE s.week_id = w.id
                            AND ({TRACE_ARBRE} OR {travail_note_sans_ressenti("x")}))
           ORDER BY m.number DESC, b.number DESC, w.number DESC
           LIMIT 1
      ) sem ON true
      LEFT JOIN LATERAL (
          SELECT count(*) AS prevues, count(*) FILTER (WHERE q.toutes_faites) AS faites
            FROM (SELECT bool_and({TRACE_ARBRE}) AS toutes_faites
                    FROM training_sessions s
                    JOIN training_exercises x ON x.session_id = s.id
                   WHERE s.week_id = sem.id AND x.kind = 'rehab' AND x.name IS NOT NULL
                   GROUP BY s.id) q
      ) k ON true
     WHERE a.kine_uid = :uid
       -- `:structure` NULL = toutes. Un FILTRE de vue, comme `/athletes/suivis`.
       AND (CAST(:structure AS text) IS NULL OR a.structure = :structure)
       AND a.archive_le IS NULL
     ORDER BY dl.log_date DESC NULLS LAST, dl.intensite DESC NULLS LAST,
              a.first_name, a.last_name, a.legacy_id
""")


def patients(session, *, uid: str, structure: str | None) -> list[dict]:
    """Les patients de l'appelant, au contrat `Patient`."""
    return [{
        "athleteId": r["legacy_id"],
        "firstName": r["first_name"] or "",
        "lastName": r["last_name"] or "",
        "programId": r["program_id"],
        "suiviTermineLe": r["suivi_kine_termine_le"].isoformat() if r["suivi_kine_termine_le"] else None,
        "douleur": None if r["log_date"] is None else {
            "nom": r["nom"], "intensite": r["intensite"], "date": r["log_date"].isoformat(),
        },
        # ⚠️ ZÉRO SÉANCE PRÉVUE N'EST PAS « 0 sur 0 » : c'est l'absence.
        "seancesKine": {"faites": r["faites"], "prevues": r["prevues"]} if r["prevues"] else None,
    } for r in session.execute(_PATIENTS_SQL, {"uid": uid, "structure": structure}).mappings().all()]


# ⚠️ `coalesce(…, clock_timestamp())` : ranger deux fois garde la PREMIÈRE date —
# « terminé le » dit quand le suivi s'est arrêté, pas quand on a recliqué.
# `clock_timestamp()` et non `now()`, qui rend l'heure de début de transaction.
# ⚠️ `kine_uid IS NOT NULL` dans le WHERE : sans kiné il n'y a rien à ranger, et
# la contrainte de la table le refuserait en 500.
_RANGER_SQL = text("""
    UPDATE athletes
       SET suivi_kine_termine_le = CASE WHEN :termine
                                        THEN coalesce(suivi_kine_termine_le, clock_timestamp()) END
     WHERE legacy_id = :legacy AND kine_uid IS NOT NULL
 RETURNING suivi_kine_termine_le
""")


def ranger(session, *, legacy: str, termine: bool):
    """Range la fiche en « suivi terminé », ou la reprend. Rend la date posée.

    Raises:
        ErreurMetier: `athlete_introuvable` (404) — la fiche n'a pas de kiné,
            donc aucun suivi : un accès support peut mener ici.
    """
    ecrit = session.execute(_RANGER_SQL, {"legacy": legacy, "termine": termine}).first()
    if ecrit is None:
        raise ErreurMetier("athlete_introuvable", status.HTTP_404_NOT_FOUND,
                           "cet athlète n'a pas de kiné : aucun suivi à ranger")
    return ecrit[0]


# À QUI L'ATHLÈTE PEUT SIGNALER : les kinés de la structure de SA FICHE ; si elle
# n'en a aucun, son coach. ⚠️ UNE SEULE DÉFINITION, lue par la liste ET par le
# choix : ce qu'on propose est ce qu'on accepte.
# Ni email ni rien du compte : l'athlète choisit sur un nom.
_DISPONIBLES_SQL = text("""
    WITH fiche AS (
        SELECT a.structure, a.coach_uid, a.kine_uid FROM athletes a WHERE a.legacy_id = :legacy
    ), kines_d_ici AS (
        SELECT u.uid, u.display_name, false AS est_le_coach
          FROM fiche f
          JOIN kines_de_structure d ON d.structure = f.structure
          JOIN users u ON u.uid = d.uid
    )
    SELECT k.uid, k.display_name, k.est_le_coach FROM kines_d_ici k
    UNION ALL
    SELECT u.uid, u.display_name, true
      FROM fiche f JOIN users u ON u.uid = f.coach_uid
     WHERE NOT EXISTS (SELECT 1 FROM kines_d_ici)
     ORDER BY display_name, uid
""")
_FICHE_SQL = text("SELECT kine_uid, structure FROM athletes WHERE legacy_id = :legacy")


def disponibles(session, *, legacy: str) -> dict:
    """Le kiné attitré de l'athlète et ceux qu'il peut choisir, au contrat
    `KinesDisponibles`."""
    fiche = session.execute(_FICHE_SQL, {"legacy": legacy}).mappings().one()
    return {
        "kineUid": fiche["kine_uid"],
        "kines": [{"uid": r["uid"], "displayName": r["display_name"], "estLeCoach": r["est_le_coach"]}
                  for r in session.execute(_DISPONIBLES_SQL, {"legacy": legacy}).mappings().all()],
    }


# ⚠️ `kine_uid IS NULL` DANS LE WHERE, et nulle part ailleurs : c'est LA garde de
# « il choisit, il ne change pas », et deux choix simultanés n'en écrivent qu'un.
_CHOISIR_SQL = text("""
    UPDATE athletes SET kine_uid = :kine
     WHERE legacy_id = :legacy AND kine_uid IS NULL
 RETURNING 1
""")


def choisir(session, *, legacy: str, kine: str) -> None:
    """L'athlète SANS kiné attitré s'en donne un, pris dans la liste proposée.

    ⚠️ IL CHOISIT, IL NE CHANGE PAS : une fois un kiné attitré, c'est son coach
    qui le remplace (`PATCH /athletes/{id}/kine`). Rechoisir le même est un
    succès — le geste rejoué ne dit rien de neuf.

    ⚠️ LE COACH CHOISI DEVIENT KINÉ de la structure de la fiche : `kine_uid`
    vise `kines`, et c'est ce lien qui lui ouvre les bilans.

    Raises:
        ErreurMetier: `pas_un_kine` (422) — hors de la liste proposée ;
            `kine_deja_attitre` (409) — un autre kiné le suit déjà.
    """
    fiche = session.execute(_FICHE_SQL, {"legacy": legacy}).mappings().one()
    if fiche["kine_uid"] == kine:
        return
    choisi = next((k for k in disponibles(session, legacy=legacy)["kines"] if k["uid"] == kine), None)
    if choisi is None:
        raise ErreurMetier("pas_un_kine", status.HTTP_422_UNPROCESSABLE_CONTENT,
                           "ce n'est pas un kiné proposé à cet athlète")
    if choisi["estLeCoach"]:
        metier_roles.poser(session, metier_roles.KINE, kine, fiche["structure"])
    if session.execute(_CHOISIR_SQL, {"legacy": legacy, "kine": kine}).first() is None:
        raise ErreurMetier("kine_deja_attitre", status.HTTP_409_CONFLICT,
                           "cet athlète a déjà un kiné attitré : c'est son coach qui le change")

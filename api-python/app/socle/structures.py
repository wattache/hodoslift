"""Où est chacun, et à quel titre — les STRUCTURES (FRE-13).

Une structure se lit sur `coachs_de_structure`, `kines_de_structure` et la fiche
athlète liée au compte. Un même compte peut être COACH ou KINÉ dans plusieurs
structures et ATHLÈTE dans une autre ; c'est ICI que se calcule ce qu'il est
dans chacune — le front choisit une entrée, il ne recompose rien.

⚠️ La structure choisit ce qu'on REGARDE, elle n'OUVRE rien. L'accès à un athlète
ou à un programme reste le lien nominatif d'`app/socle/authz.py`. Elle ne borne
que les LISTES sans lien nominatif : les compétitions et les kinés.

⚠️ L'ADMIN est de la plateforme : il voit toutes les structures, avec les rôles
qu'il y a réellement — là où il n'en a aucun, il voit, il ne coache pas.
"""

from fastapi import status
from sqlalchemy import text

from app.socle.authz import compte
from app.socle.db import get_session
from app.socle.erreurs import ErreurMetier

#: La structure de l'existant. Sert à ORDONNER (elle vient d'abord), jamais de
#: valeur par défaut d'une écriture : chaque chemin nomme la sienne.
PREMIERE = "french-forge"

_MES_STRUCTURES_SQL = text(
    """
    WITH r AS (
        SELECT s.slug, s.nom,
               EXISTS(SELECT 1 FROM coachs_de_structure c
                       WHERE c.uid = :uid AND c.structure = s.slug)                   AS est_coach,
               -- ⚠️ Y EXERCER, OU Y SUIVRE UN ATHLÈTE. Le lien kiné est libre
               -- entre structures (`PATCH /athletes/{id}/kine`) : sans cette
               -- seconde branche, un kiné qui suit un athlète d'une AUTRE
               -- structure ne l'a dans aucun menu, et « mes suivis » ne le montre
               -- dans aucune vue — une écriture permise, lisible
               -- nulle part.
               (EXISTS(SELECT 1 FROM kines_de_structure k WHERE k.uid = :uid AND k.structure = s.slug)
                OR EXISTS(SELECT 1 FROM athletes a WHERE a.kine_uid = :uid AND a.structure = s.slug)) AS est_kine,
               -- ⚠️ Y exercer, SEUL : ce qui ouvre les modèles de bilan du club.
               EXISTS(SELECT 1 FROM kines_de_structure k WHERE k.uid = :uid AND k.structure = s.slug) AS compose,
               (SELECT a.legacy_id FROM athletes a
                 WHERE a.user_uid = :uid AND a.structure = s.slug LIMIT 1)            AS athlete_id,
               EXISTS(SELECT 1 FROM admins_de_structure d
                       WHERE d.uid = :uid AND d.structure = s.slug)                   AS est_admin
        FROM structures s
    )
    SELECT slug, nom, est_coach, est_kine, compose, athlete_id, est_admin
    FROM r
    -- En être : y coacher, y exercer, y avoir sa fiche, l'administrer — ou
    -- être admin de la plateforme.
    WHERE est_coach OR est_kine OR athlete_id IS NOT NULL OR est_admin
       OR EXISTS(SELECT 1 FROM comptes k WHERE k.uid = :uid AND k.is_admin)
    ORDER BY slug <> :premiere, nom
    """
)


def structures_de(uid: str) -> list[dict]:
    """Les structures de ce compte, chacune avec ce qu'il y EST.

    Une structure en fait partie s'il y coache, y exerce, y a sa fiche — ou s'il
    est admin. ⚠️ « Kiné » vaut aussi pour qui y SUIT un athlète sans y exercer :
    le lien kiné est libre entre structures (`PATCH /athletes/{id}/kine`), et
    sans cela un suivi permis ne serait lisible nulle part.
    Ordre : `PREMIERE` d'abord, puis par nom."""
    with get_session() as session:
        rows = session.execute(_MES_STRUCTURES_SQL, {"uid": uid, "premiere": PREMIERE}).mappings().all()
    return [
        {"slug": r["slug"], "nom": r["nom"], "isCoach": bool(r["est_coach"]),
         "isKine": bool(r["est_kine"]), "composeLesBilans": bool(r["compose"]), "athleteId": r["athlete_id"],
         "isAdmin": bool(r["est_admin"])}
        for r in rows
    ]


def slugs_de(uid: str) -> set[str]:
    """Les slugs des structures de ce compte — pour borner une liste."""
    return {s["slug"] for s in structures_de(uid)}


def premiere_de(slugs) -> str | None:
    """La première de ces structures — `PREMIERE` d'abord, puis par slug ; `None`
    s'il n'y en a aucune. Le repli d'une écriture qui ne nomme pas la sienne."""
    return min(slugs, key=lambda s: (s != PREMIERE, s), default=None)


def structure_ecrite(session, uid: str, demandee: str | None, kine_admis: bool = False) -> str:
    """Où une ÉCRITURE de coach se range — bibliothèque, compétition.

    `kine_admis` : les structures où l'on est KINÉ valent aussi (la bibliothèque,
    que tout le staff entretient) ; une compétition reste au coach.

    Une structure où l'on COACHE — la première, si l'appelant n'en nomme
    aucune. Sauf l'admin, qui écrit dans celle qu'il nomme : il administre la
    structure qu'il regarde, et n'y coache pas forcément. Sans ce cas, ce qu'il
    crée se range dans SA structure de coach — invisible de la vue où il vient
    de le créer, et fermé aux coachs de la structure regardée.

    Raises:
        ErreurMetier: `reserve_aux_coachs` (403) si un coach nomme une
            structure où il ne coache pas."""
    qui = compte(uid, session)
    if demandee is None:
        return premiere_de(qui.coach_structures) or (premiere_de(qui.kine_structures) if kine_admis else None)
    if demandee in (qui.structures_du_staff if kine_admis else qui.coach_structures) or qui.admin:
        return demandee
    raise ErreurMetier("reserve_aux_coachs", status.HTTP_403_FORBIDDEN,
                       "on n'écrit que dans une structure où l'on coache")


def structure_du_kine(session, uid: str, demandee: str | None) -> str:
    """Où un KINÉ range ce qu'il compose — un modèle de bilan, une photo : un club
    où il exerce, le premier s'il n'en nomme aucun. L'admin n'y fait pas exception.

    Raises:
        ErreurMetier: `reserve_aux_kines` (403) s'il n'exerce pas dans ce club."""
    siennes = compte(uid, session).kine_structures
    ou = demandee or premiere_de(siennes)
    if ou not in siennes:
        raise ErreurMetier("reserve_aux_kines", status.HTTP_403_FORBIDDEN,
                           "on ne compose que dans un club où l'on est kiné")
    return ou

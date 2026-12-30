"""Coach ou kiné DANS une structure : poser, retirer, relire.

Être coach, c'est une ligne dans `coaches`, que les clés étrangères visent ; OÙ
il coache, c'est une ligne par structure dans `coachs_de_structure`. Même forme
pour les kinés (`kines`, `kines_de_structure`). La ligne du rôle naît avec la
première structure et part avec la dernière — sauf pour le coach qu'un athlète
choisit comme kiné (`poser_kine_sans_structure`).

⚠️ UNE STRUCTURE S'AJOUTE, ELLE N'EN REMPLACE AUCUNE : French Forge prête son
kiné à ElGustoLift, il reste kiné de French Forge.
"""

from typing import NamedTuple

from fastapi import status
from sqlalchemy import text

from app.socle.erreurs import ErreurMetier
from app.socle.structures import PREMIERE


class Role(NamedTuple):
    table: str          # la ligne du rôle
    appartenances: str  # une ligne par structure


COACH = Role("coaches", "coachs_de_structure")
KINE = Role("kines", "kines_de_structure")

_STRUCTURE_EXISTE_SQL = text("SELECT 1 FROM structures WHERE slug = :slug")


def exiger_la_structure(session, slug: str | None) -> None:
    """Refuse une structure inconnue AVANT d'écrire.

    Laissée à la clé étrangère, la faute remonterait en `IntegrityError` — que
    les routes de rôle lisent comme « encore référencé » : un 409 qui mentirait
    sur la cause.

    Raises:
        ErreurMetier: `structure_inconnue` (404).
    """
    if slug is not None and session.execute(_STRUCTURE_EXISTE_SQL, {"slug": slug}).first() is None:
        raise ErreurMetier("structure_inconnue", status.HTTP_404_NOT_FOUND, f"structure inconnue : {slug}")


def poser(session, role: Role, uid: str, structure: str | None) -> None:
    """Fait de `uid` un coach (ou un kiné) de `structure`, EN PLUS de celles qu'il a.

    Sans structure, il garde les siennes ; un rôle neuf naît alors dans celle
    que la colonne pose par défaut."""
    if structure is None:
        session.execute(text(f"INSERT INTO {role.table} (uid) VALUES (:uid) ON CONFLICT DO NOTHING"),
                        {"uid": uid})
        # Un kiné que seul un athlète avait choisi n'en a encore aucune.
        session.execute(text(f"INSERT INTO {role.appartenances} (uid, structure) SELECT :uid, :s "
                             f"WHERE NOT EXISTS (SELECT 1 FROM {role.appartenances} WHERE uid = :uid)"),
                        {"uid": uid, "s": PREMIERE})
        return
    # Un rôle neuf naît dans cette structure, et `ff_premiere_structure` en fait
    # sa première appartenance ; pour qui a déjà le rôle, seule la seconde
    # instruction écrit.
    for table in (role.table, role.appartenances):
        session.execute(text(f"INSERT INTO {table} (uid, structure) VALUES (:uid, :s) ON CONFLICT DO NOTHING"),
                        {"uid": uid, "s": structure})


def poser_kine_sans_structure(session, uid: str) -> None:
    """Rend `uid` choisissable par `athletes.kine_uid`, sans le déclarer kiné nulle part.

    ⚠️ C'EST L'ADMIN QUI DÉCLARE UN KINÉ. Un athlète qui choisit son coach lui ouvre
    SES bilans : avec une structure, ce coach serait proposé à tous et pourrait se
    nommer chez ses autres athlètes."""
    session.execute(text("INSERT INTO kines (uid, structure) VALUES (:uid, NULL) ON CONFLICT DO NOTHING"),
                    {"uid": uid})


def _quitter(session, role: Role, uid: str, structure: str) -> bool:
    """Retire l'appartenance, et dit s'il lui en reste une."""
    session.execute(text(f"DELETE FROM {role.appartenances} WHERE uid = :uid AND structure = :s"),
                    {"uid": uid, "s": structure})
    return session.execute(text(f"SELECT 1 FROM {role.appartenances} WHERE uid = :uid LIMIT 1"),
                           {"uid": uid}).first() is not None


# ⚠️ LES TROIS RÉFÉRENCES QUI RETIENNENT UN COACH (FRE-24). Parmi les tables qui
# référencent `coaches(uid)`, celles-ci RETIENNENT (RESTRICT) ; les autres lâchent
# le lien (CASCADE ou SET NULL). Chacune se compte DANS une structure (`:s`), ou
# partout (`:s` NULL).
#
# ⚠️ ET CEUX QUI L'ONT CHOISI COMME KINÉ, qu'aucune clé ne protège : sans club de
# kiné, seul son rôle de coach le rattache à une équipe. Ils ne retiennent que le
# rôle entier, pas le départ d'une structure parmi d'autres.
#
# ⚠️ `library_entries.created_by` N'EN FAIT PAS PARTIE : il référence `users`
# (l'auteur peut être un kiné), en SET NULL — une trace d'auteur, jamais lue pour
# autoriser.
#
# ⚠️ UN PRÉ-CONTRÔLE PLUTÔT QUE LA LECTURE DE L'`IntegrityError` : Postgres
# n'annonce que la PREMIÈRE contrainte rencontrée, alors qu'un compte peut être
# retenu par plusieurs. Compter permet de tout dire d'un coup.
_ICI = "(CAST(:s AS text) IS NULL OR {colonne} = :s)"
_CE_QUI_RETIENT_LE_COACH = (
    ("athlète", "athlètes",
     f"SELECT count(*) FROM athletes a WHERE a.coach_uid = :uid AND {_ICI.format(colonne='a.structure')}"),
    ("programme", "programmes",
     "SELECT count(*) FROM programs p LEFT JOIN athletes a ON a.id = p.athlete_id "
     f"WHERE p.coach_uid = :uid AND {_ICI.format(colonne='a.structure')}"),
    ("compétition", "compétitions",
     f"SELECT count(*) FROM competitions k WHERE k.created_by = :uid AND {_ICI.format(colonne='k.structure')}"),
    ("athlète dont il est le kiné", "athlètes dont il est le kiné",
     "SELECT count(*) FROM athletes a WHERE a.kine_uid = :uid AND CAST(:s AS text) IS NULL "
     "AND NOT EXISTS (SELECT 1 FROM kines_de_structure d WHERE d.uid = a.kine_uid)"),
)

# Le kiné que seul un athlète avait choisi : sa ligne part avec son rôle de coach.
_RETIRER_LE_KINE_SANS_STRUCTURE_SQL = text(
    "DELETE FROM kines k WHERE k.uid = :uid "
    "AND NOT EXISTS (SELECT 1 FROM kines_de_structure d WHERE d.uid = k.uid)")


def ce_qui_retient_le_coach(session, uid: str, structure: str | None = None) -> list[str]:
    """Ce qui retient ce coach dans `structure` (partout si absente), énuméré et compté.

    Les libellés sont accordés : ce message est montré à un humain, et
    « 1 athlètes » se lit comme une machine."""
    retenu = []
    for singulier, pluriel, sql in _CE_QUI_RETIENT_LE_COACH:
        n = session.execute(text(sql), {"uid": uid, "s": structure}).scalar_one()
        if n:
            retenu.append(f"{n} {singulier if n == 1 else pluriel}")
    return retenu


def _refuser_si_retenu(session, uid: str) -> None:
    retenu = ce_qui_retient_le_coach(session, uid)
    if retenu:
        seul = len(retenu) == 1 and retenu[0].startswith("1 ")
        raise ErreurMetier(
            "coach_encore_reference", status.HTTP_409_CONFLICT,
            "impossible : " + " et ".join(retenu) + (" dépend" if seul else " dépendent") + " encore de ce coach")


def retirer_le_coach(session, uid: str, structure: str | None) -> None:
    """Retire ce coach de `structure` — du rôle entier si elle est absente.

    ⚠️ QUITTER UNE STRUCTURE, C'EST Y LAISSER CE QU'ON Y SUIT : ce qui l'y
    retient refuse le départ, sinon ses fiches resteraient derrière lui, hors de
    toute liste. Sa dernière structure quittée, la ligne `coaches` part aussi, et
    avec elle celle du kiné qu'il n'était que par le choix d'un athlète.

    Raises:
        ErreurMetier: `coach_encore_reference` (409), qui nomme ce qui retient.
    """
    if structure is not None:
        retenu = ce_qui_retient_le_coach(session, uid, structure)
        if retenu:
            raise ErreurMetier("coach_encore_reference", status.HTTP_409_CONFLICT,
                               "impossible : " + " et ".join(retenu) + " le retiennent chez " + structure)
        if _quitter(session, COACH, uid, structure):
            return
    _refuser_si_retenu(session, uid)
    session.execute(text("DELETE FROM coaches WHERE uid = :uid"), {"uid": uid})
    session.execute(_RETIRER_LE_KINE_SANS_STRUCTURE_SQL, {"uid": uid})


_SUIVIS_ICI_SQL = text("SELECT count(*) FROM athletes WHERE kine_uid = :uid AND structure = :s")


def retirer_le_kine(session, uid: str, structure: str | None) -> None:
    """Retire ce kiné de `structure` — du rôle entier si elle est absente.

    ⚠️ « DÉTACHE D'ABORD, RETIRE ENSUITE » : tant qu'il suit un athlète de la
    structure, il y reste — le retirer le laisserait lire ces suivis depuis une
    équipe où il ne figure plus. Sa dernière structure quittée, la ligne `kines`
    part, et la clé RESTRICT d'`athletes.kine_uid` refuse si un suivi lui reste
    ailleurs (`IntegrityError`, que la route traduit).

    Raises:
        ErreurMetier: `kine_a_des_athletes` (409).
    """
    if structure is not None:
        n = session.execute(_SUIVIS_ICI_SQL, {"uid": uid, "s": structure}).scalar_one()
        if n:
            raise ErreurMetier(
                "kine_a_des_athletes", status.HTTP_409_CONFLICT,
                f"ce kiné suit encore {n} athlète{'' if n == 1 else 's'} de {structure} — détache-les d'abord")
        if _quitter(session, KINE, uid, structure):
            return
    session.execute(text("DELETE FROM kines WHERE uid = :uid"), {"uid": uid})


# --- Relire ---------------------------------------------------------------------
# ⚠️ BORNÉE À UNE STRUCTURE (`:s`), elle ne rend que ceux qui y ONT quelque chose :
# un rôle, l'administration, une fiche. C'est ce que lit l'admin d'une structure ;
# un compte sans aucun lien avec elle ne lui apparaît pas.
_COMPTES_SQL = text(
    """
    SELECT c.uid, c.email, c.display_name, c.is_admin, c.est_coach, c.est_kine,
           c.coach_structures, c.kine_structures, c.athlete_structures, ad.admin_structures
    FROM comptes c
    CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(d.structure ORDER BY d.structure), '{}') AS admin_structures
          FROM admins_de_structure d WHERE d.uid = c.uid) ad
    WHERE (CAST(:uid AS text) IS NULL OR c.uid = :uid)
      AND (CAST(:s AS text) IS NULL
           OR :s = ANY(c.coach_structures) OR :s = ANY(c.kine_structures)
           OR :s = ANY(c.athlete_structures) OR :s = ANY(ad.admin_structures))
    ORDER BY c.display_name, c.email
    """
)


def comptes_lus(session, *, structure: str | None = None, uid: str | None = None) -> list[dict]:
    """Les comptes et leurs rôles, au contrat `UtilisateurLu` — ceux d'une
    structure, ou un seul."""
    return [
        {
            "uid": r["uid"],
            "email": r["email"],
            "displayName": r["display_name"],
            "isCoach": bool(r["est_coach"]),
            "isKine": bool(r["est_kine"]),
            "isAdmin": bool(r["is_admin"]),
            "coachStructures": list(r["coach_structures"]),
            "kineStructures": list(r["kine_structures"]),
            "athleteStructures": list(r["athlete_structures"] or []),
            "adminStructures": list(r["admin_structures"]),
        }
        for r in session.execute(_COMPTES_SQL, {"s": structure, "uid": uid}).mappings().all()
    ]


_COMPTES_A_CETTE_ADRESSE_SQL = text("SELECT uid FROM users WHERE lower(btrim(email)) = :email")


def compte_a_cette_adresse(session, email: str) -> str:
    """L'uid du compte qui porte cet email.

    ⚠️ UN COMPTE EXISTANT, OU RIEN : on n'invite pas une adresse. Deux comptes à
    la même adresse ne désignent personne.

    Raises:
        ErreurMetier: `utilisateur_introuvable` (404).
    """
    uids = session.execute(_COMPTES_A_CETTE_ADRESSE_SQL, {"email": email.strip().lower()}).scalars().all()
    if len(uids) != 1:
        raise ErreurMetier("utilisateur_introuvable", status.HTTP_404_NOT_FOUND,
                           "pas de compte HodosLift à cette adresse")
    return uids[0]

"""Les dépendances d'autorisation : qui accède à quel athlète, à quel programme.

⚠️ LA RÉSOLUTION uid → RÔLES VIT ICI, ET NULLE PART AILLEURS (FRE-64). Ce module
seul sait quelles colonnes portent les rôles ; les routes ne consomment que
`ProgramAccess.roles`. Une comparaison d'uid dans un routeur casse la promesse :
le jour où une ADHÉSION porte les rôles, seule la requête d'ici change.

⚠️ C'est le LIEN qui ouvre l'accès, pas le rôle : « kiné DE cet athlète »
(`athletes.kine_uid`), pas « est kiné ». `compte(uid).kine` répond à une autre
question — « est-ce un kiné déclaré ? » — pour les modèles de bilan, où il n'y a
pas d'athlète.
"""

from dataclasses import dataclass
from typing import Literal, NamedTuple

from fastapi import Depends, status
from sqlalchemy import text

from app.socle.auth import verify_token
from app.socle.db import get_session
from app.socle.erreurs import ErreurMetier


# LE LIEN vit dans la vue `liens_athlete` : coach (de la fiche ou du programme),
# kiné, athlète, et l'accès support en cours, qui y vaut coach ET kiné (FRE-202).
# Les deux dépendances en tirent les rôles ; les listes bornent leurs lignes par
# `porte_un_lien(...)` — un fragment, pas un second aller-retour.
LIENS = ("coach", "kine", "athlete")


def porte_un_lien(*liens: str, athlete: str = "a.id") -> str:
    """Fragment SQL : l'appelant (`:uid`) porte l'un de ces liens sur l'athlète `athlete`."""
    assert liens and set(liens) <= set(LIENS), liens
    valeurs = ", ".join(f"'{lien}'" for lien in liens)
    return (f"EXISTS (SELECT 1 FROM liens_athlete l WHERE l.athlete_id = {athlete} "
            f"AND l.uid = :uid AND l.lien IN ({valeurs}))")


# Mode d'une route sur un ATHLÈTE → les liens qui l'ouvrent.
#
# ⚠️ C'est le LIEN qui ouvre l'accès (`coach_uid`, `kine_uid`), pas le rôle : un
# kiné déclaré n'a rien sur un athlète qu'il ne suit pas. Le rôle dit QUELS
# athlètes, pas QUOI : sur l'athlète qu'il suit, le kiné a les droits du coach —
# d'où `staff`, dont le nom dit QUI il laisse entrer. Un mode qui ment sur son
# contenu se fait élargir par mégarde.
#
# ⚠️ `owner_or_kine` EXCLUT LE COACH : un bilan porte des antécédents et des
# pathologies, pas de la donnée d'entraînement (bilan-kine.md §7). « Ouvrir large
# entre gens du staff » ne décide pas du secret médical. Le coach ne voit que le
# signal dérivé, par le tableau des signalements.
#
# ⚠️ `kine` — le plus étroit, fermé à l'athlète LUI-MÊME (FRE-102). Pour les
# NOTES DE SUIVI : l'observation du praticien, une hypothèse et non un constat.
# La montrer censurerait ce que le kiné y écrit. Élargir plus tard est trivial ;
# resserrer ne l'est pas.
#
# ⚠️ `coach` — le pendant de `kine`, fermé à l'athlète (FRE-122). Pour les
# OBJECTIFS TECHNIQUES : l'athlète les lit (`owner_or_staff`), le coach les
# écrit. Il exclut aussi le KINÉ, contrairement à `staff` : c'est de la
# PROGRAMMATION. « Ouvrir large » vaut pour ce qu'on regarde, pas pour ce qu'on
# prescrit.
_MODES_ATHLETE: dict[str, frozenset[str]] = {
    "owner": frozenset({"athlete"}),
    "staff": frozenset({"coach", "kine"}),
    "owner_or_staff": frozenset({"athlete", "coach", "kine"}),
    "owner_or_kine": frozenset({"athlete", "kine"}),
    "kine": frozenset({"kine"}),
    "coach": frozenset({"coach"}),
}

# Les liens de l'appelant sur une fiche — `{}` s'il n'en a aucun, NULL si la fiche
# n'existe pas (le LEFT JOIN garde le 404 distinct du 403).
_LIENS_SUR_L_ATHLETE = text(
    "SELECT array_remove(array_agg(l.lien), NULL) AS liens "
    "FROM athletes a LEFT JOIN liens_athlete l ON l.athlete_id = a.id AND l.uid = :uid "
    "WHERE a.legacy_id = :legacy GROUP BY a.id"
)
_LIENS_SUR_LE_PROGRAMME = text(
    "SELECT array_remove(array_agg(l.lien), NULL) AS liens "
    "FROM programs p LEFT JOIN liens_athlete l ON l.athlete_id = p.athlete_id AND l.uid = :uid "
    "WHERE p.id = :program_id GROUP BY p.id"
)


@dataclass
class AthleteAccess:
    """Résultat d'une vérification d'accès réussie."""

    athlete_id: str
    claims: dict    # claims du token Firebase
    # Ce que l'appelant EST pour cet athlète — le pendant de `ProgramAccess.roles`,
    # et le seul canal par lequel un lien sort d'ici. Un ENSEMBLE : on peut être
    # l'athlète ET son kiné, et une règle par champ se lit alors sur leur UNION.
    liens: frozenset[str] = frozenset()


class _AthleteAccessDep:
    """Dépendance paramétrable : vérifie l'accès au document athlète."""

    # ⚠️ La liste COMPLÈTE des modes. Un `Literal` incomplet n'interdit rien à
    # l'exécution, mais fait mentir la seule déclaration qu'on lit pour savoir ce
    # qui existe : un mode ajouté plus bas entre ici, et dans `require_athlete_access`.
    def __init__(self, mode: Literal["owner", "staff", "owner_or_staff",
                                     "owner_or_kine", "kine", "coach"]) -> None:
        self.mode = mode

    def __call__(
        self,
        athlete_id: str,
        claims: dict = Depends(verify_token),
    ) -> AthleteAccess:
        # Le segment de chemin est `athletes.legacy_id`, pas `id`.
        with get_session() as session:
            row = session.execute(
                _LIENS_SUR_L_ATHLETE, {"legacy": athlete_id, "uid": claims["uid"]},
            ).mappings().first()
        if row is None:
            raise ErreurMetier("athlete_introuvable",
                status_code=status.HTTP_404_NOT_FOUND,
                detail="athlète introuvable",
            )

        # Les liens viennent de la vue, le mode dit lesquels ouvrent : rien
        # d'autre à décider ici.
        liens = frozenset(row["liens"])
        if not (liens & _MODES_ATHLETE[self.mode]):
            raise ErreurMetier("athlete_hors_perimetre", 
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Accès non autorisé à cet athlète",
            )

        # ⚠️ Pas de `.athlete` dans le résultat, comme pas de `.program` plus bas
        # (FRE-143) : rendre les uids, c'est offrir de quoi les recomparer hors d'ici.
        # Ce qui concerne les liens passe par `liens`.
        return AthleteAccess(athlete_id=athlete_id, claims=claims, liens=liens)


def require_athlete_access(
    mode: Literal["owner", "staff", "owner_or_staff", "owner_or_kine", "kine",
                  "coach"] = "owner",
) -> _AthleteAccessDep:
    """Rend la dépendance FastAPI qui garde l'accès à une fiche athlète.

    mode="owner"           → seul l'athlète lié (`user_uid`).
    mode="staff"           → son coach (`coach_uid`) OU son kiné (`kine_uid`).
    mode="owner_or_staff"  → l'athlète lié, ou l'un des deux.
    mode="owner_or_kine"   → l'athlète lié, ou son KINÉ — le coach est exclu.
                             Réservé au médical (bilan-kine.md §7).
    mode="coach"           → SON COACH SEUL, ni le kiné ni l'athlète : les
                             objectifs techniques (FRE-122).
    mode="kine"            → SON KINÉ SEUL, ni le coach ni l'athlète : les notes
                             de suivi (FRE-102).

    La dépendance lève 404 `athlete_introuvable` si la fiche n'existe pas, puis
    403 `athlete_hors_perimetre` si le lien manque.
    """
    return _AthleteAccessDep(mode)


# Mode d'une route → les rôles qui l'ouvrent. Les rôles SUR UN PROGRAMME —
# `coach`, `athlete`, `kine` — sont un vocabulaire CLOS, et la seule chose que les
# routes consomment (`ProgramAccess.roles`). Pas un moteur RBAC.
#
# Les noms énumèrent QUI, et restent longs à dessein : `coach_or_athlete_or_kine`
# se lit et se grep, là où `lecture` nommerait un USAGE.
#
# ⚠️ LE KINÉ ENTRE PAR LES MÊMES PORTES QUE LE COACH — sauf une. Le mode est la
# PORTE ; ce que chacun écrit une fois entré — ses lignes, pas celles de l'autre
# — se lit dans `perimetre.NATURES_PAR_ROLE`.
#
# ⚠️ `coach_seul` EST LA PORTE DE LA CHARPENTE : macros, blocs, séances, et tout
# ce qui supprime ou crée librement. Elle suit la répartition des jours, qui est
# au coach. Le kiné crée une semaine par les deux gestes qui la tirent de la
# trame (`generate-week`, `next-week`), restés sous `coach`.
_MODES: dict[str, frozenset[str]] = {
    "coach_seul": frozenset({"coach"}),
    "coach": frozenset({"coach", "kine"}),
    "coach_or_athlete": frozenset({"coach", "athlete", "kine"}),
    "coach_or_athlete_or_kine": frozenset({"coach", "athlete", "kine"}),
}


@dataclass
class ProgramAccess:
    """Résultat d'une vérification d'accès réussie à un programme."""

    program_id: str
    claims: dict    # claims du token Firebase
    # Ce que l'appelant EST sur ce programme — l'unique canal par lequel un rôle
    # sort d'ici. Un ENSEMBLE, pas un scalaire : rien n'interdit d'en porter deux
    # sur un même programme, et le périmètre par champ est alors leur UNION.
    roles: frozenset[str] = frozenset()


class _ProgramAccessDep:
    """Dépendance paramétrable : vérifie l'accès au document programme."""

    def __init__(
        self,
        mode: Literal["coach_seul", "coach", "coach_or_athlete", "coach_or_athlete_or_kine"],
    ) -> None:
        self.mode = mode

    def __call__(
        self,
        program_id: str,
        claims: dict = Depends(verify_token),
    ) -> ProgramAccess:
        # UNE requête pour les trois rôles : les liens de l'appelant sur l'athlète
        # du programme, par la vue — le coach du PROGRAMME y figure (`programs`).
        with get_session() as session:
            row = session.execute(
                _LIENS_SUR_LE_PROGRAMME, {"program_id": program_id, "uid": claims["uid"]},
            ).mappings().first()
        if row is None:
            raise ErreurMetier("programme_introuvable",
                status_code=status.HTTP_404_NOT_FOUND,
                detail="programme introuvable",
            )

        # LA résolution uid → rôles : la vue la porte, rien d'autre ne la refait.
        roles = frozenset(row["liens"])

        if not (roles & _MODES[self.mode]):
            raise ErreurMetier("programme_hors_perimetre", 
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Accès non autorisé à ce programme",
            )

        # ⚠️ Pas de `.program` dans le résultat (FRE-143) : un `coach_uid` rendu se
        # recompare à `claims["uid"]` dans un routeur, et la logique de rôle
        # s'échappe d'ici. Ce qui concerne les rôles passe par `roles`.
        return ProgramAccess(program_id=program_id, claims=claims, roles=roles)


def require_program_access(
    mode: Literal["coach_seul", "coach", "coach_or_athlete", "coach_or_athlete_or_kine"] = "coach",
) -> _ProgramAccessDep:
    """Rend la dépendance FastAPI qui garde l'accès à un programme.

    mode="coach_seul"               → le coach, sans le kiné : la CHARPENTE du programme.
    mode="coach"                    → ceux qui PROGRAMMENT : le coach propriétaire
        (`programs.coach_uid`) et le kiné qui suit l'athlète (`athletes.kine_uid`).
    mode="coach_or_athlete"         → les mêmes, plus l'athlète lié (`athletes.user_uid`).
    mode="coach_or_athlete_or_kine" → le MÊME ensemble que le précédent (voir `_MODES`).
        Lecture du programme et PATCH d'une ligne : les trois entrent, et c'est
        le périmètre par champ (`perimetre.py`) qui dit QUOI chacun écrit.

    ⚠️ Le kiné est dans les TROIS derniers modes : il programme, lui aussi — ses
    lignes (`perimetre.NATURES_PAR_ROLE`). Les deux derniers noms restent distincts
    parce qu'ils disent QUI on a voulu laisser entrer, pas parce qu'ils diffèrent.

    La dépendance lève 404 `programme_introuvable` si le programme n'existe pas,
    puis 403 `programme_hors_perimetre` si l'appelant n'y porte aucun rôle admis.
    """
    return _ProgramAccessDep(mode)


class Compte(NamedTuple):
    """Ce qu'un compte EST : une ligne de la vue `comptes`, ou rien.

    Être coach ou kiné, c'est avoir une ligne dans `coaches` ou `kines` ; être
    athlète, c'est une fiche liée par `athletes.user_uid`. Aucun booléen n'est
    stocké sur `users` : un drapeau recopié finit par diverger du lien réel.
    """

    coach: bool
    kine: bool
    admin: bool
    athlete_id: str | None
    # OÙ il coache, où il est kiné — plusieurs structures possibles
    # (`coachs_de_structure`, `kines_de_structure`).
    coach_structures: frozenset[str] = frozenset()
    kine_structures: frozenset[str] = frozenset()

    @property
    def structures_du_staff(self) -> frozenset[str]:
        """Les structures où ce compte est du STAFF — il y coache, ou y est kiné."""
        return self.coach_structures | self.kine_structures

    @property
    def membre(self) -> bool:
        """Un lien RÉEL avec l'application : un rôle, ou une fiche athlète.

        ⚠️ « AUTHENTIFIÉ » N'EST PAS « MEMBRE » (FRE-78). Firebase accepte tout
        compte Google, sans restriction de domaine : `verify_token` prouve qu'une
        personne existe chez Google, pas qu'elle a un rapport avec le club. C'est
        la condition que `AuthGate` applique à l'écran.
        """
        return self.coach or self.kine or self.admin or self.athlete_id is not None


PERSONNE = Compte(coach=False, kine=False, admin=False, athlete_id=None)

_COMPTE_SQL = text(
    "SELECT est_coach, est_kine, is_admin, athlete_id, coach_structures, kine_structures "
    "FROM comptes WHERE uid = :uid"
)


def compte(uid: str, session=None) -> Compte:
    """Les rôles de ce compte, en UNE requête — `PERSONNE` s'il n'a pas de ligne.

    `session` : pour lire dans la transaction d'une écriture en cours ; sinon
    une session de lecture propre.
    """
    def lire(s) -> Compte:
        r = s.execute(_COMPTE_SQL, {"uid": uid}).first()
        if r is None:
            return PERSONNE
        return Compte(coach=bool(r[0]), kine=bool(r[1]), admin=bool(r[2]),
                      athlete_id=r[3], coach_structures=frozenset(r[4]), kine_structures=frozenset(r[5]))

    if session is not None:
        return lire(session)
    with get_session() as s:
        return lire(s)


def est_membre(uid: str) -> bool:
    """Voir `Compte.membre`. UNE requête : cette garde s'exécute sur des routes de liste."""
    return compte(uid).membre


def require_membre(claims: dict = Depends(verify_token)) -> dict:
    """Dépendance FastAPI : n'autorise que les comptes liés à l'application.

    Raises:
        ErreurMetier: 403 `reserve_aux_membres`.
    """
    if not est_membre(claims["uid"]):
        raise ErreurMetier("reserve_aux_membres",
            status_code=status.HTTP_403_FORBIDDEN,
            detail="compte sans lien avec l'application",
        )
    return claims


def require_kine(claims: dict = Depends(verify_token)) -> dict:
    """Dépendance FastAPI : n'autorise que les kinés déclarés dans un club.

    ⚠️ SANS PORTE DÉROBÉE POUR LE COACH. Cette garde protège la COMPOSITION des
    modèles de bilan : décider quels tests cliniques existent, et sous quel
    protocole, est un acte de praticien (bilan-kine.md §6). Le coach qu'un athlète
    a CHOISI comme kiné a une ligne dans `kines` et aucun club : il ne passe pas.
    ⚠️ Elle dit « est kiné », pas « de ce club-ci » : le modèle se cherche ensuite
    dans SES clubs (`metier_bilan_modeles.modele_ou_404`).

    L'admin n'y est pas non plus : administrer les comptes n'est pas exercer.
    Pour dépanner, on donne le rôle ; on n'élargit pas la garde.

    Raises:
        ErreurMetier: 403 `reserve_aux_kines`.
    """
    if not compte(claims["uid"]).kine_structures:
        raise ErreurMetier("reserve_aux_kines",
            status_code=status.HTTP_403_FORBIDDEN,
            detail="réservé aux kinés",
        )
    return claims


def require_staff(claims: dict = Depends(verify_token)) -> dict:
    """Dépendance FastAPI : coachs et kinés — le staff d'une structure.

    Pour ce que le staff entretient ENSEMBLE, comme la bibliothèque : le kiné de
    la structure y écrit au même titre que ses coachs (on n'arbitre pas entre
    gens du staff).

    Raises:
        ErreurMetier: 403 `reserve_au_staff`.
    """
    qui = compte(claims["uid"])
    if not (qui.coach or qui.kine):
        raise ErreurMetier("reserve_au_staff",
            status_code=status.HTTP_403_FORBIDDEN,
            detail="réservé aux coachs et aux kinés",
        )
    return claims


def require_coach(claims: dict = Depends(verify_token)) -> dict:
    """Dépendance FastAPI : n'autorise que les coachs (une ligne dans `coaches`)."""
    if not compte(claims["uid"]).coach:
        raise ErreurMetier("reserve_aux_coachs",
            status_code=status.HTTP_403_FORBIDDEN,
            detail="réservé aux coachs",
        )
    return claims


def require_admin(claims: dict = Depends(verify_token)) -> dict:
    """Dépendance FastAPI : n'autorise que les admins (`users.is_admin`)."""
    if not compte(claims["uid"]).admin:
        raise ErreurMetier("reserve_aux_admins",
            status_code=status.HTTP_403_FORBIDDEN,
            detail="réservé aux admins",
        )
    return claims


_ADMIN_DE_STRUCTURE_SQL = text(
    "SELECT 1 FROM admins_de_structure WHERE uid = :uid AND structure = :s")


def exiger_admin_de_structure(uid: str, slug: str | None, session) -> None:
    """Admin de la plateforme, ou admin de CETTE structure (FRE-265).

    `slug` absent : le geste porte sur TOUTES les structures, et seul l'admin de
    la plateforme passe.

    Raises:
        ErreurMetier: `reserve_aux_admins` (403).
    """
    if compte(uid, session).admin:
        return
    if session.execute(_ADMIN_DE_STRUCTURE_SQL, {"uid": uid, "s": slug}).first() is None:
        raise ErreurMetier("reserve_aux_admins",
            status_code=status.HTTP_403_FORBIDDEN,
            detail="réservé aux admins de la structure",
        )


def derive_participant_uids(participants: list[dict]) -> list[str]:
    """Uids uniques non vides des participants, ordre stable (1re occurrence gardée)."""
    seen: dict[str, None] = {}
    for p in participants:
        uid = p.get("uid")
        if uid:
            seen.setdefault(uid, None)
    return list(seen.keys())
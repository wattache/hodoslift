"""Qui écrit QUOI : le périmètre d'écriture de chaque rôle, en un seul endroit.

Trois structures, trois questions :

  * `CHAMPS_PAR_ROLE` — quels CHAMPS, à quel NIVEAU de structure ;
  * `CHAMPS_REALISE` — quels champs d'une LIGNE sont du réalisé, le complément
    étant de la prescription ;
  * `NATURES_PAR_ROLE` — quelles LIGNES : celles du coach, celles du kiné.

⚠️ La NATURE d'une ligne dit à qui elle appartient : `rehab` au kiné ASSIGNÉ à
l'athlète (`athletes.kine_uid`), le reste à son coach. Chacun lit les lignes de
l'autre et n'y écrit rien.

⚠️ La règle vient TOUJOURS de `access.roles`, jamais d'une comparaison d'uid.
`require_program_access` (`app/socle/authz.py`) est le seul endroit qui sache
d'où viennent les rôles (FRE-64) : ce module en consomme, il n'en fabrique pas.
"""

from fastapi import status

from app.socle.authz import ProgramAccess
from app.socle.erreurs import ErreurMetier

# --------------------------------------------------------------------------- #
# GRAIN 1 — les CHAMPS, par niveau de structure
# --------------------------------------------------------------------------- #

# QUI PROGRAMME : le coach de l'athlète et son kiné. Nommé une fois ici plutôt que
# répété à chaque garde : l'ensemble s'élargit d'un seul endroit. Ce que chacun
# programme se lit plus bas, dans `NATURES_PAR_ROLE`.
PROGRAMMEURS = frozenset({"coach", "kine"})

# Ce que chaque rôle écrit de la STRUCTURE, par niveau. Le coach n'y figure pas :
# il écrit tout. Le kiné non plus, pour la raison inverse : il n'y écrit rien —
# le nom d'une semaine, ses dates, le nom d'une séance sont de la charpente.
#
# ⚠️ L'athlète décrit SON ÉTAT — ce qu'il pèse, comment il se sent — jamais la
# programmation. La méta d'une semaine (nom, dates, `hidden`) lui reste fermée,
# même là où la route lui est ouverte (`coach_or_athlete`).
CHAMPS_PAR_ROLE: dict[str, dict[str, set[str]]] = {
    "athlete": {
        "semaine": {"athleteWeightKg", "athleteHeightCm"},
        "seance": {"formOfTheDay"},
    },
}


def refuser_hors_perimetre(access: ProgramAccess, niveau: str, fourni: dict) -> None:
    """403 sur les champs de STRUCTURE que le rôle de l'appelant ne couvre pas.

    La structure — une semaine, une séance — est au COACH. L'athlète y décrit son
    état (`CHAMPS_PAR_ROLE`) ; le kiné n'y écrit rien.

    ⚠️ Le rôle vient de `access.roles`, JAMAIS d'une comparaison d'uid faite ici :
    un deuxième endroit qui sait d'où viennent les rôles serait oublié le jour où
    leur source change (FRE-64), et ouvrirait un accès sans que rien le signale.

    Raises:
        ErreurMetier: `champs_reserves_au_staff` (403).
    """
    if "coach" in access.roles:
        return                          # le coach écrit tout
    # UNION des rôles portés : on peut être l'athlète ET le kiné d'un programme,
    # et le périmètre est alors la somme des deux, pas le premier rencontré.
    permis: set[str] = set()
    for role in access.roles:
        permis |= CHAMPS_PAR_ROLE.get(role, {}).get(niveau, set())
    interdits = sorted(set(fourni) - permis)
    if interdits:
        # 403 et non 404 : l'objet existe et le porteur y a bien accès — c'est le
        # CHAMP qui lui est refusé. Le masquer n'aurait aucun sens, il le lit.
        raise ErreurMetier("champs_reserves_au_staff", status.HTTP_403_FORBIDDEN,
                            detail=f"champs réservés au staff : {', '.join(interdits)}")


# --------------------------------------------------------------------------- #
# GRAIN 2 — les CHAMPS d'une LIGNE : prescription contre réalisé
# --------------------------------------------------------------------------- #

# Les champs du RÉALISÉ : ce que l'ATHLÈTE saisit après sa séance. Le complément
# (tout le reste d'une ligne) est la PRESCRIPTION, et n'appartient qu'à ceux qui
# programment.
#
# On définit le PETIT ensemble et on déduit le grand : un champ neuf tombe alors
# du côté prescription, c'est-à-dire du côté fermé. L'inverse aurait ouvert par
# défaut, et un oubli d'écriture est plus coûteux qu'un refus de trop.
CHAMPS_REALISE = frozenset({
    "repsDone", "weightDone", "restActual", "feltRPE", "feltRPEBySet",
    "repsDoneBySet", "weightDoneBySet", "toursRealises", "seriesFaites",
    "athleteFeedback",
})


def refuser_prescription(access: ProgramAccess, fourni: dict) -> None:
    """403 si l'appelant écrit de la PRESCRIPTION sans programmer ce programme.

    L'interface n'offre à l'athlète que le réalisé (`session-table.tsx`), mais
    « aucun écran ne le fait » n'est pas une autorisation (FRE-52) : sans cette
    garde, il écrit la charge PRESCRITE par la route.

    Raises:
        ErreurMetier: `prescription_reservee_au_staff` (403).
    """
    prescription = set(fourni) - CHAMPS_REALISE
    if prescription and not (PROGRAMMEURS & access.roles):
        raise ErreurMetier("prescription_reservee_au_staff", 
            status.HTTP_403_FORBIDDEN,
            detail=f"champs de prescription réservés au staff : "
                   f"{', '.join(sorted(prescription))}")


# --------------------------------------------------------------------------- #
# GRAIN 3 — les LIGNES : à qui appartient une nature
# --------------------------------------------------------------------------- #

# Une ligne sans `kind` est de l'entraînement : le pendant du `coalesce` des
# requêtes de suivi.
NATURE_PAR_DEFAUT = "training"

# ⚠️ C'EST LE LIEN QUI DONNE LA NATURE, pas le métier : `kine` est ici le rôle
# SUR CE PROGRAMME (`athletes.kine_uid`). Un athlète sans kiné assigné n'a donc
# personne pour écrire une ligne `rehab` — et un coach assigné AUSSI comme kiné
# porte les deux rôles, donc les trois natures.
NATURES_PAR_ROLE: dict[str, frozenset[str]] = {
    "coach": frozenset({"training", "warmup"}),
    "kine": frozenset({"rehab"}),
}


def natures_ecrites(access: ProgramAccess) -> frozenset[str]:
    """Les natures de ligne que l'appelant écrit sur ce programme — l'UNION de ses rôles."""
    return frozenset().union(*(NATURES_PAR_ROLE.get(role, frozenset()) for role in access.roles))


def refuser_la_nature(access: ProgramAccess, natures, fourni: dict | None = None) -> None:
    """403 si l'une des lignes TOUCHÉES est d'une nature qui n'est pas à l'appelant.

    `natures` : la nature de chaque ligne que le geste écrit — la ligne visée,
    celles de son groupe, et la nature d'ARRIVÉE quand le geste la change. Un
    coach ne fait pas d'une ligne d'échauffement une ligne kiné, pas plus qu'il
    ne sort une ligne kiné de son domaine.

    `fourni` : les champs d'un PATCH. ⚠️ LE RÉALISÉ DE L'ATHLÈTE N'A PAS DE
    NATURE : il rapporte sa séance entière, exercices du kiné compris. Sans
    cette exception, il ne pourrait plus noter ce que son kiné lui prescrit.

    Raises:
        ErreurMetier: `nature_reservee` (403).
    """
    if fourni is not None and "athlete" in access.roles and set(fourni) <= CHAMPS_REALISE:
        return
    etrangeres = {nature or NATURE_PAR_DEFAUT for nature in natures} - natures_ecrites(access)
    if etrangeres:
        raise ErreurMetier("nature_reservee", status.HTTP_403_FORBIDDEN,
                           detail=f"lignes réservées à un autre rôle : {', '.join(sorted(etrangeres))}")


def natures_visees(access: ProgramAccess, demandees=None) -> frozenset[str]:
    """Les natures qu'une écriture EN BLOC remplace : celles que l'appelant
    annonce, ou à défaut toutes les siennes.

    La trame se remplace par NATURE : chacun y réécrit ses lignes, celles de
    l'autre restent. Celui qui porte les deux rôles annonce le domaine où il
    travaille — sans quoi enregistrer ses lignes kiné effacerait celles du coach.

    Raises:
        ErreurMetier: `nature_reservee` (403), s'il annonce une nature qui n'est pas à lui.
    """
    visees = frozenset(demandees) if demandees else natures_ecrites(access)
    refuser_la_nature(access, visees)
    return visees

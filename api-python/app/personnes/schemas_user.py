"""Les contrats de l'identité et des rôles d'un utilisateur."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class UserCoachSet(BaseModel):
    """Corps de `PUT /users/{uid}/coach` — fait de ce compte un coach d'une
    structure, ou l'en retire."""

    model_config = ConfigDict(extra="forbid")

    isCoach: bool
    # La structure où on l'AJOUTE, ou dont on le RETIRE (FRE-13). Absente — admin
    # de la plateforme seul : `true` garde celles qu'il a (French Forge pour un
    # rôle neuf), `false` retire le rôle partout.
    structure: str | None = Field(default=None, max_length=64)


class UserKineSet(BaseModel):
    """Corps de `PUT /users/{uid}/kine` — promeut ou rétrograde un kiné.

    Jumeau volontaire de `UserCoachSet` (FRE-52) : les deux rôles sont la même
    chose, une ligne dans une table d'extension de `users`.

    Un BOOLÉEN et non un `role: str` : « cet utilisateur est-il kiné » est une
    question fermée. Un champ libre inviterait à écrire des rôles que la base ne
    connaît pas, et le refus viendrait du SQL, pas du contrat.
    """

    model_config = ConfigDict(extra="forbid")

    isKine: bool
    # Jumeau de `UserCoachSet.structure` (FRE-13) : la structure où on l'ajoute,
    # ou dont on le retire.
    structure: str | None = Field(default=None, max_length=64)


class EquipeAjout(BaseModel):
    """Corps de `POST /structures/{slug}/equipe` — qui ajouter, et à quel titre.

    ⚠️ PAR SON EMAIL, celui de son compte : l'admin d'une structure ne lit pas
    l'annuaire des comptes, il nomme quelqu'un.
    """

    model_config = ConfigDict(extra="forbid")

    email: str = Field(max_length=200)
    role: Literal["coach", "kine"]

    @field_validator("email")
    @classmethod
    def _une_adresse(cls, value: str) -> str:
        if "@" not in value:
            raise ValueError("email attendu")
        return value


# --------------------------------------------------------------------------- #
# LECTURES (FRE-70) — ce que les routes rendent
#
# ⚠️ Un `response_model` FILTRE la sortie : un champ absent d'ici disparaît de la
# réponse sans erreur. `tests/test_users.py` fige l'ensemble des clés.
# --------------------------------------------------------------------------- #


class StructureDeMoi(BaseModel):
    """Une structure du compte, et ce qu'il y EST (FRE-13).

    Calculé par brokkr (`app/socle/structures.py`) : le front choisit une entrée,
    il ne recompose rien. ⚠️ Une structure est un FILTRE de vue, pas une
    autorisation : ce que chacun ouvre se décide dans `app/socle/authz.py`.
    """

    model_config = ConfigDict(extra="forbid")

    slug: str
    nom: str
    isCoach: bool
    isKine: bool
    # La fiche athlète du compte DANS cette structure, s'il en a une là.
    athleteId: str | None = None
    # Admin de CETTE structure (FRE-265) — pas de la plateforme (`Me.isAdmin`).
    isAdmin: bool


#: Les rendus de la carte « Progression sur le bloc » (brief du 27/09). Le
#: vocabulaire est CLOS ici : le front en engendre le sien, et un rendu retiré
#: fait rougir la compilation au lieu de laisser une préférence orpheline.
RenduProgression = Literal["courbe", "chiffres"]
#: Les langues de l'interface (`web/src/i18n`). La seule chose que brokkr en
#: fait : parler à l'athlète dans la sienne quand c'est lui qui écrit (le push).
Langue = Literal["fr", "en", "pl"]
#: Les habillages du volet d'historique de l'écran de séance en essai. Clos ici
#: comme le rendu : le front en engendre le sien.
StyleHistorique = Literal["neon", "editorial", "carnet", "aurore", "noir_or", "synthwave"]


class Preferences(BaseModel):
    """Les réglages d'affichage de la personne, tels que `users.preferences` les
    porte. UN rendu de la progression, vu partout (William, 28/09) — pas un par
    mode. `None` = le défaut de l'app."""

    model_config = ConfigDict(extra="forbid")

    progression: RenduProgression | None = None
    langue: Langue | None = None
    #: Le nouvel écran de séance de l'athlète au téléphone, en essai : chacun
    #: l'active ou revient à l'ancien depuis son profil (William, 16/12).
    nouvelleSeance: bool | None = None
    #: L'habillage du volet d'historique, choisi depuis le volet lui-même.
    styleHistorique: StyleHistorique | None = None


class PreferencesPatch(BaseModel):
    """`PATCH /users/me/preferences` — ce qu'on fournit se pose, le reste tient."""

    model_config = ConfigDict(extra="forbid")

    progression: RenduProgression | None = None
    langue: Langue | None = None
    nouvelleSeance: bool | None = None
    styleHistorique: StyleHistorique | None = None


class MoiLu(BaseModel):
    """`GET /users/me` — qui suis-je, et à quels titres. Ouverte à tout compte authentifié.

    Les trois booléens sont ce sur quoi le front branche sa navigation : le rôle
    y est un FAIT, pas une permission. Ce que chacun ouvre se décide côté serveur,
    programme par programme (`app/socle/authz.py`).
    """

    model_config = ConfigDict(extra="forbid")

    uid: str
    email: str
    displayName: str
    isCoach: bool
    isKine: bool
    isAdmin: bool
    # PAS de `programId` : la route ne le rend pas.
    athleteId: str | None = None
    # Les réglages d'affichage de la personne (brief progression, 27/09).
    preferences: Preferences = Field(default_factory=Preferences)
    # ⚠️ PAR STRUCTURE (FRE-13). Les trois booléens et `athleteId` au-dessus sont
    # ceux du compte TOUTES structures confondues. Un même compte peut y être
    # `isCoach` ET porter un `athleteId` ; ici on apprend qu'il est coach dans une
    # structure et athlète dans une autre.
    structures: list[StructureDeMoi]


class UtilisateurLu(BaseModel):
    """`GET /users` — l'annuaire des comptes : tous pour l'admin de la
    plateforme, ceux de SA structure pour l'admin d'une structure."""

    model_config = ConfigDict(extra="forbid")

    uid: str
    email: str
    displayName: str
    isCoach: bool
    isKine: bool
    isAdmin: bool
    # OÙ il coache, où il exerce (FRE-13) — les slugs, vide sans le rôle. Une
    # route qui POSE une structure doit pouvoir la relire (cf. `list_users`).
    coachStructures: list[str]
    kineStructures: list[str]
    # Les structures que ce compte administre (FRE-265).
    adminStructures: list[str]
    # OÙ il a une fiche athlète (FRE-13) — plusieurs possibles, un compte pouvant
    # s'entraîner dans deux structures. L'écran Admin d'une structure range
    # « sans rôle » ceux qui n'en ont NULLE PART : l'athlète d'une AUTRE
    # structure n'est pas quelqu'un à qui il reste un rôle à donner.
    athleteStructures: list[str] = []


class UserAdminStructureSet(BaseModel):
    """Corps de `PUT /users/{uid}/admin-structure` — donne ou retire
    l'administration d'UNE structure (FRE-265)."""

    model_config = ConfigDict(extra="forbid")

    structure: str
    isAdmin: bool


class RoleAdminStructureEcrit(BaseModel):
    """Ce que rend `PUT /users/{uid}/admin-structure`."""

    model_config = ConfigDict(extra="forbid")

    ok: Literal[True]
    structure: str
    isAdmin: bool

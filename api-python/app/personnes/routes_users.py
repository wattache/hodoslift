"""Identité et rôles des comptes.

`users(uid, email, display_name, is_admin, created_at)`, et une table
d'extension par rôle : être coach (ou kiné), c'est avoir une ligne dans `coaches`
(ou `kines`). L'athleteId d'un profil se DÉRIVE de `athletes.user_uid`.

- GET /users/me          : get-or-create le profil de l'appelant.
- PUT /users/{uid}/coach : l'ajoute aux coachs d'une structure, ou l'en retire.
- PUT /users/{uid}/kine  : l'ajoute aux kinés d'une structure, ou l'en retire.
- GET /users             : annuaire des comptes, rôles dérivés.

Ces trois-là s'ouvrent à l'admin de la plateforme, et à l'admin d'une structure
pour LA SIENNE. Les requêtes vivent dans `metier_roles.py`.

⚠️ `/users/me` RESTE OUVERT à tout compte authentifié (`verify_token`, pas
`require_membre`) : c'est lui qui crée la ligne `users` d'un compte tout neuf.
"""

import json

from pydantic import ValidationError

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.socle.erreurs import erreurs
from app.socle.audit import log_write
from app.socle.auth import verify_token
from app.socle.authz import exiger_admin_de_structure, require_admin
from app.socle.db import get_session
from app.personnes.schemas_user import (MoiLu, Preferences, PreferencesPatch, RoleAdminStructureEcrit,
                                        UserAdminStructureSet, UserCoachSet, UserKineSet, UtilisateurLu)
from app.socle.schemas_ecriture import RoleCoachEcrit, RoleKineEcrit
from app.socle.structures import structures_de
from app.socle.erreurs import ErreurMetier
from app.personnes import metier_roles as roles

router = APIRouter(prefix="/users", tags=["users"])

# ⚠️ get-or-create : on n'écrase JAMAIS une ligne existante (son `is_admin` reste
# intact) ; les colonnes NOT NULL restantes (is_admin, created_at) s'appuient sur
# leurs DEFAULT.
_UPSERT_ME_SQL = text(
    "INSERT INTO users (uid, email, display_name) VALUES (:uid, :email, :name) "
    "ON CONFLICT (uid) DO NOTHING"
)
# Les rôles viennent de la vue `comptes`, comme pour les gardes d'`authz`.
_PROFILE_SQL = text(
    "SELECT email, display_name, is_admin, preferences, est_coach, est_kine, athlete_id "
    "FROM comptes WHERE uid = :uid"
)


@router.get("/me", response_model=MoiLu, responses=erreurs(401, 403))
def get_me(claims: dict = Depends(verify_token)) -> dict:
    """Profil de l'appelant, créé au premier appel (get-or-create).

    `athleteId` est dérivé de `athletes.user_uid` : null si l'appelant n'est pas
    un athlète lié.
    """
    uid = claims["uid"]
    email = (claims.get("email") or "").strip().lower()
    name = claims.get("name") or (email.split("@")[0] if email else "")

    with get_session() as session:
        session.execute(_UPSERT_ME_SQL, {"uid": uid, "email": email, "name": name})
        row = session.execute(_PROFILE_SQL, {"uid": uid}).mappings().first()

    structures = structures_de(uid)
    return {
        "uid": uid,
        "email": row["email"],
        "displayName": row["display_name"],
        "isCoach": bool(row["est_coach"]),
        # Le front en a besoin pour router un kiné vers ses athlètes suivis, comme
        # `isCoach` le fait pour un coach. Dérivé de la table, jamais stocké sur
        # `users` : un booléen recopié finit par diverger du lien réel.
        "isKine": bool(row["est_kine"]),
        "composeLesBilans": any(s["composeLesBilans"] for s in structures),
        "isAdmin": bool(row["is_admin"]),
        "athleteId": row["athlete_id"],
        "preferences": preferences_lues(row["preferences"]),
        "structures": structures,
    }


_USER_EXISTS_SQL = text("SELECT 1 FROM users WHERE uid = :uid")


def _exiger_d_y_administrer(session, appelant: str, structure: str | None, uid: str) -> None:
    """Qui pose un rôle, et sur qui : l'admin de la plateforme partout, l'admin
    d'une structure dans la sienne — sur un compte qui existe.

    ⚠️ L'AUTORISATION AVANT LE COMPTE : un 404 rendu d'abord dirait à n'importe
    qui si un uid existe.

    Raises:
        ErreurMetier: `structure_inconnue` (404), `reserve_aux_admins` (403),
            `utilisateur_introuvable` (404).
    """
    roles.exiger_la_structure(session, structure)
    exiger_admin_de_structure(appelant, structure, session)
    if session.execute(_USER_EXISTS_SQL, {"uid": uid}).first() is None:
        raise ErreurMetier("utilisateur_introuvable", status.HTTP_404_NOT_FOUND, "utilisateur inconnu")


_PREFERENCES_SQL = text(
    "UPDATE users SET preferences = CAST(:p AS jsonb) WHERE uid = :uid RETURNING preferences"
)


def preferences_lues(brut: dict | None) -> dict:
    """Ce que la colonne porte, passé au contrat. Une forme que le contrat ne
    connaît plus (la préférence a été PAR MODE avant d'être unique, 28/09) se
    lit comme « aucune préférence » : la prochaine écriture la remplace.

    ⚠️ Une clé que le contrat n'a plus (un réglage retiré) se laisse tomber
    SEULE : elle n'emporte ni la langue ni le rendu."""
    connues = {cle: v for cle, v in (brut or {}).items() if cle in Preferences.model_fields}
    try:
        return Preferences.model_validate(connues).model_dump()
    except ValidationError:
        return Preferences().model_dump()


@router.patch("/me/preferences", response_model=Preferences, responses=erreurs(401, 403))
def patch_my_preferences(payload: PreferencesPatch, claims: dict = Depends(verify_token)) -> dict:
    """Les réglages d'affichage de l'appelant : ce qu'il fournit se pose, le
    reste tient (brief progression, 27/09).

    ⚠️ RELU, FUSIONNÉ, RÉÉCRIT — pas un `||` jsonb : le contrat (`Preferences`)
    valide ce qui est en base à la relecture, une clé inconnue n'y entre pas et
    une ancienne n'y survit pas."""
    uid = claims["uid"]
    with get_session() as session:
        session.execute(_UPSERT_ME_SQL, {"uid": uid, "email": (claims.get("email") or "").strip().lower(),
                                         "name": claims.get("name") or ""})
        actuelles = session.execute(text("SELECT preferences FROM users WHERE uid = :uid"),
                                    {"uid": uid}).scalar() or {}
        fusion = {**preferences_lues(actuelles), **payload.model_dump(exclude_unset=True)}
        row = session.execute(_PREFERENCES_SQL, {"uid": uid, "p": json.dumps(fusion)}).scalar()
    log_write(uid=uid, resource="user_preferences", doc_path=f"users/{uid}", fields=sorted(payload.model_dump(exclude_unset=True)))
    return row


@router.put("/{uid}/coach", response_model=RoleCoachEcrit, responses=erreurs(401, 403, 404, 409))
def set_user_coach(
    uid: str,
    payload: UserCoachSet,
    claims: dict = Depends(verify_token),
) -> dict:
    """Fait de ce compte un coach d'une structure (isCoach=true), ou l'en retire (false).

    L'admin de la plateforme, ou l'admin de la structure NOMMÉE. Sans structure
    — admin de la plateforme seul — `true` garde celles qu'il a, `false` retire
    le rôle partout.

    Une structure S'AJOUTE à celles qu'il a. L'en retirer est refusé tant que
    des athlètes, des programmes ou des compétitions l'y retiennent, et le
    message les nomme (`metier_roles.ce_qui_retient_le_coach`).

    Raises:
        ErreurMetier: `structure_inconnue` (404), `reserve_aux_admins` (403),
            `utilisateur_introuvable` (404), `coach_encore_reference` (409).
    """
    try:
        with get_session() as session:
            _exiger_d_y_administrer(session, claims["uid"], payload.structure, uid)
            if payload.isCoach:
                roles.poser(session, roles.COACH, uid, payload.structure)
            else:
                roles.retirer_le_coach(session, uid, payload.structure)
    except IntegrityError:
        # ⚠️ LE FILET RESTE : le pré-contrôle et la suppression ne sont pas
        # atomiques vis-à-vis d'une écriture concurrente, et une table nouvelle
        # peut référencer `coaches` sans que `metier_roles` la connaisse. On
        # échoue alors proprement, sans prétendre savoir ce qui retient.
        raise ErreurMetier(
            "coach_encore_reference",
            status.HTTP_409_CONFLICT,
            "ce coach est encore référencé ailleurs — impossible de le rétrograder",
        )

    log_write(
        uid=claims["uid"],
        resource="user_coach_set",
        doc_path=f"users/{uid}",
        fields=["is_coach", "structure"] if payload.structure else ["is_coach"],
    )
    return {"ok": True, "isCoach": payload.isCoach}


@router.put("/{uid}/kine", response_model=RoleKineEcrit, responses=erreurs(401, 403, 404, 409))
def set_user_kine(
    uid: str,
    payload: UserKineSet,
    claims: dict = Depends(verify_token),
) -> dict:
    """Fait de ce compte un kiné d'une structure (isKine=true), ou l'en retire (false).

    JUMEAU de `set_user_coach`, et c'est voulu (FRE-52) : mêmes appelants, même
    sens de `structure`.

    ⚠️ Le 409 : tant qu'il suit un athlète de la structure, il n'en est pas
    retiré — et la FK RESTRICT d'`athletes.kine_uid` garde la ligne `kines` tant
    qu'il en suit un où que ce soit. « Détache d'abord, retire ensuite ».

    Raises:
        ErreurMetier: `structure_inconnue` (404), `reserve_aux_admins` (403),
            `utilisateur_introuvable` (404), `kine_a_des_athletes` (409).
    """
    try:
        with get_session() as session:
            _exiger_d_y_administrer(session, claims["uid"], payload.structure, uid)
            if payload.isKine:
                roles.poser(session, roles.KINE, uid, payload.structure)
            else:
                roles.retirer_le_kine(session, uid, payload.structure)
    except IntegrityError:
        # ⚠️ UNE SEULE CONTRAINTE MÈNE ICI — `athletes.kine_uid`. La clé de
        # `kine_notes` pointe vers `users`, pas vers `kines` : une note appartient
        # à une personne, pas à un rôle, et ne retient pas une rétrogradation.
        raise ErreurMetier(
            "kine_a_des_athletes",
            status.HTTP_409_CONFLICT,
            "ce kiné suit encore des athlètes — détache-les d'abord",
        )

    log_write(
        uid=claims["uid"],
        resource="user_kine_set",
        doc_path=f"users/{uid}",
        fields=["is_kine", "structure"] if payload.structure else ["is_kine"],
    )
    return {"ok": True, "isKine": payload.isKine}


@router.get("", response_model=list[UtilisateurLu], responses=erreurs(401, 403))
def list_users(
    claims: dict = Depends(verify_token),
    structure: str | None = Query(default=None, max_length=64,
                                  description="Borne la liste à ceux qui ont un rôle ou une fiche dans cette "
                                              "structure ; absente = tous les comptes"),
) -> list:
    """L'annuaire des comptes, avec les rôles dérivés.

    Tous les comptes pour l'admin de la plateforme ; pour l'admin d'une
    structure, ceux de la SIENNE (`?structure=`). Tout rôle qu'une route POSE se
    lit ici : sans lecture, l'admin ne pourrait ni vérifier ce qu'il a fait, ni
    savoir à qui il l'a fait.

    Raises:
        ErreurMetier: `reserve_aux_admins` (403).
    """
    with get_session() as session:
        exiger_admin_de_structure(claims["uid"], structure, session)
        return roles.comptes_lus(session, structure=structure)


@router.put("/{uid}/admin-structure", response_model=RoleAdminStructureEcrit,
            responses=erreurs(401, 403, 404))
def set_user_admin_structure(
    uid: str,
    payload: UserAdminStructureSet,
    claims: dict = Depends(require_admin),
) -> dict:
    """Donne ou retire l'administration d'UNE structure (FRE-265).

    Admin de la plateforme seulement : administrer une structure, c'est
    composer son équipe et régler ses variantes de records.

    Raises:
        ErreurMetier: `utilisateur_introuvable` (404), `structure_inconnue` (404).
    """
    with get_session() as session:
        if session.execute(_USER_EXISTS_SQL, {"uid": uid}).first() is None:
            raise ErreurMetier("utilisateur_introuvable", status.HTTP_404_NOT_FOUND, "utilisateur inconnu")
        roles.exiger_la_structure(session, payload.structure)
        session.execute(text(
            "INSERT INTO admins_de_structure (uid, structure) VALUES (:uid, :s) ON CONFLICT DO NOTHING"
            if payload.isAdmin else
            "DELETE FROM admins_de_structure WHERE uid = :uid AND structure = :s"),
            {"uid": uid, "s": payload.structure})
    log_write(uid=claims["uid"], resource="user_admin_structure_set", doc_path=f"users/{uid}",
              fields=["admin_structure", payload.structure])
    return {"ok": True, "structure": payload.structure, "isAdmin": payload.isAdmin}

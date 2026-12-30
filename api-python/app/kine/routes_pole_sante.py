"""Le pôle santé : les patients du kiné, et le kiné que l'athlète se choisit.

QUI FAIT QUOI
  · le KINÉ ATTITRÉ lit ses patients (`kine_uid`, pas le rôle : qui n'est le
    kiné de personne reçoit une liste vide) et range un suivi ;
  · l'ATHLÈTE sans kiné attitré choisit le sien dans une liste — mode `owner`.
    Son coach garde la main pour le changer ensuite (`PATCH /athletes/{id}/kine`).
"""

from fastapi import APIRouter, Depends, Query

from app.kine import metier_pole_sante as metier
from app.kine.schemas_pole_sante import (
    KineChoisi, KinesDisponibles, Patient, SuiviKine, SuiviKineEcrit,
)
from app.socle.audit import log_write
from app.socle.auth import verify_token
from app.socle.authz import AthleteAccess, require_athlete_access
from app.socle.db import get_session
from app.socle.erreurs import erreurs
from app.socle.schemas_ecriture import KineAffecte

router = APIRouter(tags=["pole-sante"])


@router.get("/pole-sante/patients", response_model=list[Patient], responses=erreurs(401, 403))
def lister_les_patients(
    structure: str | None = Query(default=None, max_length=64,
                                  description="Borne la liste à une structure (FRE-13) ; absente = toutes"),
    claims: dict = Depends(verify_token),
) -> list[dict]:
    """Les athlètes dont l'appelant est le kiné attitré, suivis en cours ET terminés.

    ⚠️ LES DEUX LISTES EN UNE ROUTE : `suiviTermineLe` les sépare, et basculer un
    patient ne demande qu'une relecture. Les archivés n'y sont pas, comme dans
    les signalements.
    """
    with get_session() as session:
        return metier.patients(session, uid=claims["uid"], structure=structure)


@router.patch("/athletes/{athlete_id}/suivi-kine", response_model=SuiviKineEcrit,
              responses=erreurs(401, 403, 404))
def ranger_le_suivi(
    athlete_id: str,
    payload: SuiviKine,
    access: AthleteAccess = Depends(require_athlete_access("kine")),
) -> dict:
    """Range un patient en « suivi terminé », ou reprend son suivi. Son kiné seul.

    ⚠️ RIEN N'EST RETIRÉ : le kiné garde ses accès, l'athlète peut encore lui
    signaler. La fiche change de liste, c'est tout.
    """
    with get_session() as session:
        quand = metier.ranger(session, legacy=athlete_id, termine=payload.termine)
    log_write(uid=access.claims["uid"], resource="athlete_suivi_kine",
              doc_path=f"athletes/{athlete_id}", fields=["suivi_kine_termine_le"])
    return {"ok": True, "suiviTermineLe": quand.isoformat() if quand else None}


@router.get("/athletes/{athlete_id}/kines-disponibles", response_model=KinesDisponibles,
            responses=erreurs(401, 403, 404))
def lister_les_kines_disponibles(
    athlete_id: str,
    access: AthleteAccess = Depends(require_athlete_access("owner")),
) -> dict:
    """À qui l'athlète peut signaler : les kinés de sa structure, sinon son coach.

    TOUJOURS une liste, même d'un seul nom.
    """
    with get_session() as session:
        return metier.disponibles(session, legacy=athlete_id)


@router.put("/athletes/{athlete_id}/kine-choisi", response_model=KineAffecte,
            responses=erreurs(401, 403, 404, 409))
def choisir_son_kine(
    athlete_id: str,
    payload: KineChoisi,
    access: AthleteAccess = Depends(require_athlete_access("owner")),
) -> dict:
    """L'athlète sans kiné attitré choisit le sien : il devient son kiné attitré.

    Raises:
        ErreurMetier: `pas_un_kine` (422), `kine_deja_attitre` (409).
    """
    with get_session() as session:
        metier.choisir(session, legacy=athlete_id, kine=payload.kineUid)
    log_write(uid=access.claims["uid"], resource="athlete_kine_choisi",
              doc_path=f"athletes/{athlete_id}", fields=["kine_uid"])
    return {"ok": True, "kineUid": payload.kineUid}

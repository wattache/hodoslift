"""Annuler une suppression de l'arbre d'entraînement.

Une seule route : elle remet ce qu'un geste a défait, tant que la corbeille le
garde. Les suppressions elles-mêmes restent dans leurs routeurs
(`routes_training_structure.py`, `routes_training_lines.py`), qui annoncent
leur geste par `metier_corbeille.geste_annulable` et en rendent l'identifiant.
"""

from uuid import UUID

from fastapi import APIRouter, Depends

from app.corbeille import metier_corbeille as metier
from app.entrainement import bloc_kine_prevu
from app.entrainement.ecriture import ecriture_du_programme
from app.socle.audit import log_write
from app.socle.authz import ProgramAccess, require_program_access
from app.socle.erreurs import erreurs
from app.socle.schemas_ecriture import Confirmation

router = APIRouter(prefix="/programs/{program_id}", tags=["training"])


@router.post("/suppressions/{geste}/annulation", response_model=Confirmation,
             responses=erreurs(401, 403, 404, 409))
def annuler_la_suppression(
    program_id: str,
    geste: UUID,
    access: ProgramAccess = Depends(require_program_access("coach")),
) -> dict:
    """Remet ce que la suppression `geste` a emporté et retouché.

    Mode `coach`, le plus large de ceux qui suppriment (le kiné retire ses
    lignes) : c'est l'AUTEUR du geste qui l'annule, et lui seul.

    Raises:
        ErreurMetier: `suppression_introuvable` (404), `annulation_impossible` (409)."""
    with ecriture_du_programme(program_id) as conn:
        bloc_kine_prevu.exiger_l_attente_entiere(conn, program_id, access.claims["uid"], str(geste))
        remises = metier.annuler(conn, geste=str(geste), program_id=program_id,
                                 uid=access.claims["uid"])
        # La semaine revient avec les lignes du kiné : elles n'attendent plus.
        bloc_kine_prevu.oublier_le_geste(conn, program_id, str(geste))
        # Une semaine remise peut être celle qu'un bloc du kiné attend.
        bloc_kine_prevu.poser_le_bloc_kine_prevu(conn, program_id)
    log_write(uid=access.claims["uid"], resource="training_undo",
              doc_path=f"programs/{program_id}/suppressions/{geste}", fields=["restore"],
              count=remises)
    return {"ok": True}

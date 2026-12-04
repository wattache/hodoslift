"""L'équipe d'une structure : son admin y ajoute quelqu'un par son email.

Retirer passe par `PUT /users/{uid}/coach|kine` (`isCoach: false` et la
structure), lire par `GET /users?structure=`.
"""

from fastapi import APIRouter, Depends

from app.personnes import metier_roles as roles
from app.personnes.schemas_user import EquipeAjout, UtilisateurLu
from app.socle.audit import log_write
from app.socle.auth import verify_token
from app.socle.authz import exiger_admin_de_structure
from app.socle.db import get_session
from app.socle.erreurs import erreurs

router = APIRouter(prefix="/structures", tags=["structures"])


@router.post("/{slug}/equipe", response_model=UtilisateurLu, responses=erreurs(401, 403, 404))
def ajouter_a_l_equipe(slug: str, payload: EquipeAjout, claims: dict = Depends(verify_token)) -> dict:
    """Ajoute à l'équipe de la structure le compte qui porte cet email, comme
    coach ou comme kiné — en plus de ce qu'il est ailleurs.

    L'admin de la plateforme, ou celui de CETTE structure.

    ⚠️ UN COMPTE EXISTANT, OU RIEN : la personne s'est déjà connectée une fois.
    On n'invite pas une adresse.

    Raises:
        ErreurMetier: `structure_inconnue` (404), `reserve_aux_admins` (403),
            `utilisateur_introuvable` (404) — pas de compte à cette adresse.
    """
    with get_session() as session:
        roles.exiger_la_structure(session, slug)
        exiger_admin_de_structure(claims["uid"], slug, session)
        uid = roles.compte_a_cette_adresse(session, payload.email)
        roles.poser(session, roles.COACH if payload.role == "coach" else roles.KINE, uid, slug)
        lu = roles.comptes_lus(session, uid=uid)[0]
    log_write(uid=claims["uid"], resource="structure_equipe_ajout", doc_path=f"users/{uid}",
              fields=[payload.role, slug])
    return lu

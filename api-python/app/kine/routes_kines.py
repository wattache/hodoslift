"""Le répertoire des KINÉS déclarés (FRE-65).

Une seule lecture, pour un seul consommateur : le sélecteur « Suivi kiné » de la
fiche athlète, où le coach choisit à qui il confie un suivi. D'où `require_coach`.

⚠️ Elle ne rend que l'identité de compte (uid, nom, email), JAMAIS les athlètes
suivis : « qui est suivi par un kiné » est une information de santé, servie par
`/athletes/mine` au seul coach concerné (cf. `_MINE_*_SQL`).
"""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text

from app.socle.erreurs import erreurs
from app.socle.authz import porte_un_lien, require_coach
from app.socle.db import get_session
from app.kine.schemas_kine import KineLu

router = APIRouter(prefix="/kines", tags=["kines"])

# ⚠️ Les kinés des STRUCTURES où l'appelant coache (FRE-13) — l'admin les voit
# tous. Un kiné prêté à une seconde structure paraît dans les deux. Sans ce
# filtre, un coach confierait un athlète au kiné d'une autre structure sans que
# celle-ci l'ait décidé. Le LIEN reste libre à l'écriture
# (`PATCH /athletes/{id}/kine`) : un kiné peut suivre un athlète d'une autre
# structure (l'habilitation nominative de l'étude, §5.3). Ce qui se borne ici,
# c'est ce qu'on PROPOSE.
_LIST_KINES_SQL = text(
    """
    SELECT k.uid, u.display_name, u.email
    FROM kines k JOIN users u ON u.uid = k.uid
    WHERE EXISTS(SELECT 1 FROM comptes q WHERE q.uid = :uid AND q.is_admin)
       OR EXISTS(SELECT 1 FROM kines_de_structure ou
                  JOIN coachs_de_structure moi ON moi.structure = ou.structure
                 WHERE ou.uid = k.uid AND moi.uid = :uid)
    ORDER BY u.display_name, u.email
    """
)

# ⚠️ POUR UNE FICHE, ON PROPOSE LES KINÉS DE SA STRUCTURE — à l'admin comme aux
# autres : la liste par appelant ci-dessus offre à l'admin tous les kinés, et au
# coach de deux structures ceux de l'autre. Elle ne sert plus qu'au front qui
# ne nomme pas la fiche. Le kiné déjà attitré reste proposé, d'où qu'il vienne :
# le sélecteur doit pouvoir le montrer. Qui ne coache pas la fiche reçoit une
# liste vide.
_KINES_POUR_UNE_FICHE_SQL = text(
    f"""
    SELECT k.uid, u.display_name, u.email
    FROM athletes a
    JOIN kines k ON k.uid = a.kine_uid
                 OR EXISTS(SELECT 1 FROM kines_de_structure ou
                            WHERE ou.uid = k.uid AND ou.structure = a.structure)
    JOIN users u ON u.uid = k.uid
    WHERE a.legacy_id = :athlete AND {porte_un_lien('coach')}
    ORDER BY u.display_name, u.email
    """
)


@router.get("", response_model=list[KineLu], responses=erreurs(401, 403))
def list_kines(
    athlete: str | None = Query(
        default=None, max_length=128,
        description="La fiche à confier (`legacy_id`) : la liste se borne aux kinés de SA structure"),
    claims: dict = Depends(require_coach),
) -> list:
    """Les kinés déclarés, pour le sélecteur d'affectation du coach."""
    with get_session() as session:
        rows = session.execute(
            _KINES_POUR_UNE_FICHE_SQL if athlete else _LIST_KINES_SQL,
            {"uid": claims["uid"], "athlete": athlete} if athlete else {"uid": claims["uid"]},
        ).mappings().all()
    return [
        {"uid": r["uid"], "displayName": r["display_name"], "email": r["email"]}
        for r in rows
    ]

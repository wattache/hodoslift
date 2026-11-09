"""Les variantes qui comptent pour les records, réglées par structure (FRE-264).

La règle dépend de la fédération, pas du coach : elle vit sur la structure, et
seul un admin la change. Les records la lisent dans `records.py`.
"""

from fastapi import APIRouter, Depends, status
from sqlalchemy import text

from app.entrainement.prescription import MOUVEMENTS_SUIVIS
from app.entrainement.schemas_variantes_comptees import VariantesComptees
from app.socle.audit import log_write
from app.socle.authz import require_admin
from app.socle.db import get_session
from app.socle.erreurs import ErreurMetier, erreurs

router = APIRouter(prefix="/structures", tags=["structures"])

_STRUCTURE_SQL = text("SELECT 1 FROM structures WHERE slug = :s")
_LIRE_SQL = text(
    "SELECT mouvement, variante FROM variantes_comptees WHERE structure = :s ORDER BY variante")


def _existe(session, slug: str) -> None:
    """Raises: ErreurMetier `structure_inconnue` (404)."""
    if session.execute(_STRUCTURE_SQL, {"s": slug}).first() is None:
        raise ErreurMetier("structure_inconnue", status.HTTP_404_NOT_FOUND, f"structure inconnue : {slug}")


def _lire(session, slug: str) -> dict:
    par: dict[str, list[str]] = {m: [] for m in MOUVEMENTS_SUIVIS}
    for mouvement, variante in session.execute(_LIRE_SQL, {"s": slug}).all():
        par.setdefault(mouvement, []).append(variante)
    return {"mouvements": [{"mouvement": m, "variantes": par[m]} for m in MOUVEMENTS_SUIVIS]}


@router.get("/{slug}/variantes-comptees", response_model=VariantesComptees,
            responses=erreurs(401, 403, 404))
def lire_variantes_comptees(slug: str, claims: dict = Depends(require_admin)) -> dict:
    """Les sept mouvements suivis, chacun avec ses variantes cochées.

    Raises:
        ErreurMetier: `structure_inconnue` (404).
    """
    with get_session() as session:
        _existe(session, slug)
        return _lire(session, slug)


@router.put("/{slug}/variantes-comptees", response_model=VariantesComptees,
            responses=erreurs(401, 403, 404))
def poser_variantes_comptees(slug: str, payload: VariantesComptees,
                             claims: dict = Depends(require_admin)) -> dict:
    """Remplace la règle des mouvements ENVOYÉS ; les autres ne bougent pas.

    Raises:
        ErreurMetier: `structure_inconnue` (404).
    """
    with get_session() as session:
        _existe(session, slug)
        for m in payload.mouvements:
            session.execute(text(
                "DELETE FROM variantes_comptees WHERE structure = :s AND mouvement = :m"),
                {"s": slug, "m": m.mouvement})
            if m.variantes:
                session.execute(text(
                    "INSERT INTO variantes_comptees (structure, mouvement, variante) "
                    "SELECT :s, :m, unnest(CAST(:v AS text[]))"),
                    {"s": slug, "m": m.mouvement, "v": m.variantes})
        rendu = _lire(session, slug)
    log_write(uid=claims["uid"], resource="variantes_comptees", doc_path=f"structures/{slug}",
              fields=[m.mouvement for m in payload.mouvements])
    return rendu

"""La bibliothèque d'exercices : une table `library_entries`, UNE PAR STRUCTURE (FRE-13).

Unique par (structure, category, name) : on ne recrée jamais une entrée
existante (409). Tout y est partagé dans la structure — pas de scope privé, pas
de DELETE. `competition` marque les lifts suivis en 1RM et n'a de sens que pour
`exercices` ; `supports` dit les groupes principaux qu'un renforcement soutient ;
`domaine` dit à qui sert un exercice — au coach, au kiné seul, ou aux deux.
Un exercice porte ses vidéos de démonstration, une par combinaison de variantes
(`videos_d_exercice`).

La LECTURE est ouverte à tout MEMBRE (FRE-78) — les athlètes la voient dans
leurs listes ; l'ÉCRITURE est au coach, dans SA structure.

⚠️ SQL portable (tests SQLite hermétiques) : pas de `CAST AS enum`, et l'uuid se
compare par `CAST(id AS text) = :id`.
"""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import text

from app.socle.erreurs import erreurs
from app.socle.audit import log_write
from app.socle.authz import compte, require_membre, require_staff
from app.socle.structures import PREMIERE, structure_ecrite, structures_de
from app.socle.db import get_session
from app.bibliotheque.schemas_library import (
    BibliothequeLue, LibraryEntryCreate, LibraryEntryPatch, VideoDExercice,
)
from app.socle.schemas_ecriture import Confirmation, EntreeCreee, ObjetCree
from app.socle.erreurs import ErreurMetier

router = APIRouter(prefix="/library", tags=["library"])

_CATEGORIES = ("exercices", "variantes", "assistances", "tempos", "formats")

# ⚠️ UNE bibliothèque PAR STRUCTURE (FRE-13). Un coach crée et renomme dans la
# SIENNE, et un renommage ne se propage qu'aux lignes de sa structure : la clé
# étrangère porte `structure` (`…_une_bibliotheque_par_structure.sql`).
_GET_ALL_SQL = text(
    "SELECT id, category, name, competition, supports, domaine FROM library_entries "
    "WHERE structure = :structure ORDER BY category, name"
)
# Insert atomique : conflit (structure, category, name) → aucune ligne → 409.
_INSERT_SQL = text(
    """
    INSERT INTO library_entries (structure, category, name, competition, supports, domaine, created_by)
    VALUES (:structure, :category, :name, :competition, :supports, :domaine, :created_by)
    ON CONFLICT (structure, category, name) DO NOTHING
    RETURNING id
    """
)
_SELECT_BY_ID_SQL = text(
    "SELECT structure, category, name, competition, supports, domaine FROM library_entries "
    "WHERE CAST(id AS text) = :id"
)
_CLASH_SQL = text(
    "SELECT 1 FROM library_entries "
    "WHERE structure = :structure AND category = :category AND name = :name "
    "AND CAST(id AS text) <> :id"
)
_VIDEOS_SQL = text(
    "SELECT exercice, variantes, url FROM videos_d_exercice "
    "WHERE structure = :structure ORDER BY exercice, variantes"
)
# ⚠️ LA CLÉ SE CALCULE EN BASE (`ff_cle_variantes`), à l'écriture comme à la
# lecture d'une ligne : une seule définition de « la même combinaison ».
_POSER_LA_VIDEO_SQL = text(
    "INSERT INTO videos_d_exercice (structure, exercice, variantes, url, cree_par) "
    "VALUES (:structure, :exercice, ff_cle_variantes(CAST(:variantes AS text[])), :url, :uid) "
    "ON CONFLICT (structure, exercice, variantes) DO UPDATE SET url = EXCLUDED.url"
)
_RETIRER_LA_VIDEO_SQL = text(
    "DELETE FROM videos_d_exercice WHERE structure = :structure AND exercice = :exercice "
    "AND variantes = ff_cle_variantes(CAST(:variantes AS text[]))"
)
_STRUCTURE_QUERY = Query(default=None, max_length=64,
                         description="La bibliothèque de quelle structure (FRE-13) ; absente = la première du compte")


def _structure_lue(uid: str, demandee: str | None) -> str:
    """La bibliothèque qu'on LIT : celle demandée, si le compte en est.

    ⚠️ 404 et pas 403 : hors de ses structures, elle n'existe pas — un 403
    mentirait sur la cause. Sans structure demandée : la première du compte,
    dans l'ordre de `structures_de` (`PREMIERE` d'abord, puis par nom) — le même
    « premier » que le menu ; un compte sans structure lit `PREMIERE`.

    Raises:
        ErreurMetier: `structure_inconnue` (404).
    """
    siennes = [s["slug"] for s in structures_de(uid)]
    if demandee is None:
        return siennes[0] if siennes else PREMIERE
    if demandee not in siennes:
        raise ErreurMetier("structure_inconnue", status.HTTP_404_NOT_FOUND,
                           "pas une structure de ce compte")
    return demandee
_UPDATE_SQL = text(
    "UPDATE library_entries SET name = :name, competition = :competition, supports = :supports, "
    "domaine = :domaine WHERE CAST(id AS text) = :id"
)


@router.get("", response_model=BibliothequeLue, response_model_exclude_unset=True,
            responses=erreurs(401, 403, 404))
def get_library(claims: dict = Depends(require_membre), structure: str | None = _STRUCTURE_QUERY) -> dict:
    """Toute la bibliothèque, groupée par catégorie.

    `competition` et `domaine` ne sont rendus que sur les exercices, `supports`
    et `videos` que s'il y en a.

    ⚠️ Réservé aux MEMBRES, comme l'annuaire (FRE-78) : `verify_token` seul
    laisserait n'importe quel compte Google la lire — Firebase n'impose aucun
    domaine.
    """
    with get_session() as session:
        lue = {"structure": _structure_lue(claims["uid"], structure)}
        rows = session.execute(_GET_ALL_SQL, lue).all()
        videos: dict[str, list] = {}
        for exercice, variantes, url in session.execute(_VIDEOS_SQL, lue).all():
            videos.setdefault(exercice, []).append({"variantes": list(variantes), "url": url})

    out: dict[str, list] = {category: [] for category in _CATEGORIES}
    for entry_id, category, name, competition, supports, domaine in rows:
        entry = {"id": str(entry_id), "name": name}
        if category == "exercices":
            entry["competition"] = bool(competition)
            entry["domaine"] = domaine
            if name in videos:
                entry["videos"] = videos[name]
        # ⚠️ `if supports:` est juste parce que le VIDE n'existe pas (FRE-157). En
        # Python un tableau vide est FAUX : cette ligne confondrait `[]` et NULL
        # si la base ne refusait pas `[]` (`…_un_support_vide_n_existe_pas.sql`).
        # Ne pas la « réparer » en `is not None` : ce serait rendre visible un
        # état que rien ne produit.
        if supports:
            entry["supports"] = list(supports)
        out.setdefault(category, []).append(entry)
    return out


@router.post("/entries", response_model=EntreeCreee, responses=erreurs(401, 403, 409))
def create_entry(
    payload: LibraryEntryCreate,
    claims: dict = Depends(require_staff),
    structure: str | None = _STRUCTURE_QUERY,
) -> dict:
    """Crée une entrée dans la bibliothèque de la structure du staff (coach ou kiné).

    `competition` hors `exercices` est déjà refusé par le schéma (422).

    Raises:
        ErreurMetier: `entree_deja_existante` (409).
    """
    uid = claims["uid"]
    with get_session() as session:
        row = session.execute(
            _INSERT_SQL,
            {
                "structure": structure_ecrite(session, uid, structure, kine_admis=True),
                "category": payload.category,
                "name": payload.name,
                "competition": payload.competition,
                "supports": payload.supports,
                "domaine": payload.domaine or "coach",
                "created_by": uid,
            },
        ).first()
        if row is None:
            raise ErreurMetier("entree_deja_existante", 
                status.HTTP_409_CONFLICT, "une entrée (catégorie, nom) identique existe déjà"
            )
        new_id = row[0]

    log_write(
        uid=uid,
        resource="library_entry",
        doc_path=f"library/entries/{new_id}",
        fields=["category", "name", "competition", "domaine"],
    )
    return {"id": str(new_id)}


def _entree_du_staff(session, uid: str, entry_id: str):
    """L'entrée, si elle est dans une structure où `uid` est du staff.

    ⚠️ L'entrée d'une AUTRE structure n'existe pas pour ce staff (404, pas 403) :
    la renommer propagerait aux lignes d'athlètes qu'il ne suit pas.

    Raises:
        ErreurMetier: `entree_introuvable` (404).
    """
    existing = session.execute(_SELECT_BY_ID_SQL, {"id": entry_id}).mappings().first()
    qui = compte(uid, session)
    if existing is None or (existing["structure"] not in qui.structures_du_staff and not qui.admin):
        raise ErreurMetier("entree_introuvable", status.HTTP_404_NOT_FOUND, "entrée introuvable")
    return existing


@router.patch("/entries/{entry_id}", response_model=ObjetCree, responses=erreurs(401, 403, 404, 409))
def patch_entry(
    entry_id: str,
    payload: LibraryEntryPatch,
    claims: dict = Depends(require_staff),
) -> dict:
    """Renomme une entrée, change son drapeau `competition`, ses `supports` ou son `domaine`.

    Lecture puis écriture : le refus de `competition` et de `domaine` hors
    `exercices` dépend de la catégorie EXISTANTE, qui ne se patche pas.

    Raises:
        ErreurMetier: `entree_introuvable` (404), `competition_hors_exercices`,
            `domaine_hors_exercices` (422), `entree_deja_existante` (409).
    """
    with get_session() as session:
        existing = _entree_du_staff(session, claims["uid"], entry_id)

        champs = payload.model_fields_set
        new_name = payload.name if "name" in champs else existing["name"]
        new_competition = (payload.competition if "competition" in champs
                           else bool(existing["competition"]))
        # ⚠️ LA PRÉSENCE DE LA CLÉ TRANCHE, PAS LA VALEUR (FRE-185). Le contrat
        # normalise `[]` en `None` — le vide n'existe pas en base (FRE-157) —,
        # donc `payload.supports is not None` confondrait « vider » et « ne pas
        # toucher », et le vidage deviendrait un no-op SILENCIEUX.
        new_supports = payload.supports if "supports" in champs else existing["supports"]
        new_domaine = payload.domaine if "domaine" in champs else existing["domaine"]

        if new_competition and existing["category"] != "exercices":
            raise ErreurMetier("competition_hors_exercices", 
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "competition réservé à la catégorie 'exercices'",
            )
        if new_domaine != "coach" and existing["category"] != "exercices":
            raise ErreurMetier("domaine_hors_exercices",
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "domaine réservé à la catégorie 'exercices'",
            )

        if new_name != existing["name"]:
            clash = session.execute(
                _CLASH_SQL, {"structure": existing["structure"], "category": existing["category"],
                             "name": new_name, "id": entry_id}
            ).first()
            if clash is not None:
                raise ErreurMetier("entree_deja_existante", 
                    status.HTTP_409_CONFLICT, "une entrée (catégorie, nom) identique existe déjà"
                )

        session.execute(
            _UPDATE_SQL,
            {"name": new_name, "competition": new_competition, "supports": new_supports,
             "domaine": new_domaine, "id": entry_id},
        )

    log_write(
        uid=claims["uid"],
        resource="library_entry",
        doc_path=f"library/entries/{entry_id}",
        fields=sorted(payload.model_dump(exclude_none=True).keys()),
    )
    return {"ok": True, "id": entry_id}


@router.put("/entries/{entry_id}/video", response_model=Confirmation, responses=erreurs(401, 403, 404))
def poser_la_video(
    entry_id: str,
    payload: VideoDExercice,
    claims: dict = Depends(require_staff),
) -> dict:
    """Pose, remplace ou retire la vidéo de démonstration d'un couple (exercice, variantes).

    `url` à `null` la retire. Le staff de la structure — coach ou kiné — l'écrit,
    comme le reste de la bibliothèque.

    Raises:
        ErreurMetier: `entree_introuvable` (404), `video_hors_exercices` (422).
    """
    uid = claims["uid"]
    with get_session() as session:
        existing = _entree_du_staff(session, uid, entry_id)
        if existing["category"] != "exercices":
            raise ErreurMetier("video_hors_exercices", status.HTTP_422_UNPROCESSABLE_CONTENT,
                               "une vidéo ne se pose que sur un exercice")
        couple = {"structure": existing["structure"], "exercice": existing["name"],
                  "variantes": payload.variantes}
        if payload.url is None:
            session.execute(_RETIRER_LA_VIDEO_SQL, couple)
        else:
            session.execute(_POSER_LA_VIDEO_SQL, {**couple, "url": payload.url, "uid": uid})

    log_write(uid=uid, resource="library_entry", doc_path=f"library/entries/{entry_id}/video",
              fields=["video"])
    return {"ok": True}

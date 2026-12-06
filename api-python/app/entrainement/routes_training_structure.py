"""Les routes d'écriture de la STRUCTURE de l'arbre d'entraînement (FRE-12).

Macros, blocs, semaines, séances, BASE d'un bloc. Les lignes ont leur routeur
(`routes_training_lines.py`) ; le métier vit dans `metier_training_structure.py`.

⚠️ `require_program_access` autorise le PROGRAMME de l'URL, pas l'objet visé :
chaque route remonte jusqu'au programme (`metier.verifier`), sinon un coach
écrirait chez un autre athlète avec son propre `program_id`.

⚠️ Les numéros sont calculés PAR LE SERVEUR et RECOMPACTÉS après suppression, aux
trois niveaux : avec `max + 1`, un trou finit en doublon, que le Tracking FUSIONNE.
"""

from functools import partial
from typing import Literal

from fastapi import APIRouter, Depends, status

from app.socle.erreurs import erreurs
from app.socle.audit import log_write
from app.socle.authz import ProgramAccess, require_program_access
from app.socle.perimetre import NATURE_PAR_DEFAUT, natures_visees, refuser_hors_perimetre
from app.entrainement.relecture import marquer_semaine_modifiee
from app.socle.db import get_session
from app.socle.erreurs import ErreurMetier
from app.entrainement.schemas_block_objectives import ObjectivesReplace
from app.entrainement.schemas_training_structure import (
    BaseCompare, BasePreview, BaseProposal, BaseReplace, BlockCreate, BlockPatch, MacroCreate, MacroPatch, Order,
    SessionCreate, SessionPatch, WeekContentReplace, WeekCreate, WeekGenerate, WeekPatch,
)
from app.socle.schemas_ecriture import (ArbreCree, ChampsEcrits, Confirmation, ContenuRealise,
                               Denombrement, ObjectifsRemplaces, ObjetCree, SuppressionAnnulable)
# Le vocabulaire d'une ligne vit dans `prescription.py` (FRE-45), jamais ici.
from app.entrainement.arbre_creation import (
    creer_bloc, creer_seances, creer_semaine, exiger_la_liste_complete, ids_des_enfants,
    poser_l_ordre, repositionner,
)
from app.entrainement.generation_semaine import generer_semaine
from app.entrainement.semaine_suivante import semaine_suivante
from app.entrainement.avancement_objectifs import cle_du_lien
from app.entrainement.training_tree import objectifs_du_bloc, read_block_weeks, version_des_objectifs
from app.entrainement.schemas_training_lecture import PropositionDeTrame, SemaineComparee, SemaineLue
from app.entrainement import redacteur
from app.bibliotheque.vocabulaire import vocabulaire_du_programme
from app.entrainement.alignement_semaine import (
    aligner_la_semaine_1, apercu_dans_la_semaine, dans_la_portee, ecart_de_l_apercu, generable,
    porte_les_seances, porte_une_ligne, poser_ses_lignes, raison_de_ne_pas_aligner,
    seances_voulues, semaine_d_accueil, semaine_du_domaine,
)
from app.entrainement import metier_training_structure as metier
from app.corbeille import metier_corbeille as corbeille
from app.notifications.metier_push import notifier_nouvelle_semaine


router = APIRouter(prefix="/programs/{program_id}", tags=["training"])

_coach = require_program_access("coach")
# ⚠️ LA CHARPENTE EST AU COACH : créer, renommer, réordonner, supprimer un macro,
# un bloc, une séance — et supprimer une semaine. Le kiné garde `_coach` là où
# une semaine NAÎT DE LA TRAME (`generate-week`, `next-week`) et là où il écrit
# la sienne (`PUT /base`, par nature).
_coach_seul = require_program_access("coach_seul")


# --------------------------------------------------------------------------- #
# MACRO
# --------------------------------------------------------------------------- #

@router.patch("/macros/{macro_id}", response_model=ChampsEcrits, responses=erreurs(401, 403, 404))
def patch_macro(program_id: str, macro_id: str, payload: MacroPatch,
                access: ProgramAccess = Depends(_coach_seul)) -> dict:
    with get_session() as conn:
        metier.verifier(conn, "macro", program_id, macro_id)
        ecrits = metier.patch(conn, "macro", macro_id, payload.model_dump(exclude_unset=True))
    log_write(uid=access.claims["uid"], resource="training_macro",
              doc_path=f"programs/{program_id}/macros/{macro_id}", fields=ecrits)
    return {"ok": True, "written": ecrits}


@router.post("/macros", status_code=status.HTTP_201_CREATED, response_model=ArbreCree, response_model_exclude_unset=True, responses=erreurs(401, 403, 404, 409))
def create_macro(program_id: str, payload: MacroCreate,
                 access: ProgramAccess = Depends(_coach_seul)) -> dict:
    """Crée un macro, et par défaut son premier bloc.

    Un macro vide n'est pas un état que l'interface sait présenter.

    ⚠️ REJOUABLE quand le client donne les identités (`MacroCreate`) : le macro
    déjà là est retrouvé, et son bloc n'est recréé que s'il porte lui aussi une
    identité — sinon chaque rejeu ajouterait un bloc."""
    with get_session() as conn:
        macro_id, existait = metier.inserer_le_macro(conn, program_id, payload)
        ids = {"macro": str(macro_id)}
        bloc = payload.block or BlockCreate()
        if not existait or bloc.id is not None:
            ids |= creer_bloc(conn, macro_id, bloc)
    log_write(uid=access.claims["uid"], resource="training_macro",
              doc_path=f"programs/{program_id}/macros/{ids['macro']}", fields=["create"])
    return {"ok": True, "ids": ids}


@router.get("/realise/{niveau}/{objet_id}", response_model=ContenuRealise,
            responses=erreurs(401, 403, 404))
def get_contenu_realise(
    program_id: str,
    niveau: Literal["macro", "bloc", "semaine", "seance"],
    objet_id: str,
    access: ProgramAccess = Depends(_coach),
) -> dict:
    """Rend ce qu'une suppression de cet objet détruirait de RÉALISÉ (FRE-130).

    Une route pour les quatre niveaux : la définition de « réalisé » n'a qu'une
    adresse, seule la colonne de jointure change.

    ⚠️ Même garde que la suppression (`_coach`), et l'appartenance d'abord (404) :
    sinon ce compte apprendrait l'existence d'un objet qu'on n'a pas le droit de
    voir."""
    with get_session() as conn:
        metier.verifier(conn, niveau, program_id, objet_id)
        return metier.contenu_realise(conn, niveau, program_id, objet_id)


@router.delete("/macros/{macro_id}", response_model=SuppressionAnnulable, responses=erreurs(401, 403, 404))
def delete_macro(program_id: str, macro_id: str,
                 access: ProgramAccess = Depends(_coach_seul)) -> dict:
    """Supprime un macro et tout ce qu'il porte.

    La cascade est tenue par les clés étrangères (`ON DELETE CASCADE`) : blocs,
    semaines, séances, lignes et BASE partent avec, dans la transaction."""
    with get_session() as conn:
        metier.verifier(conn, "macro", program_id, macro_id)
        # ⚠️ Compté AVANT d'effacer : le journal est le seul endroit où une
        # suppression massive reste constatable (FRE-130).
        detruit = metier.contenu_realise(conn, "macro", program_id, macro_id)
        with corbeille.geste_annulable(conn, program_id=program_id,
                                       uid=access.claims["uid"]) as annulation:
            metier.supprimer_l_objet(conn, "macro", macro_id)
            metier.recompacter(conn, "macro", program_id)
    log_write(uid=access.claims["uid"], resource="training_macro",
              doc_path=f"programs/{program_id}/macros/{macro_id}", fields=["delete"],
              count=detruit["lignes"])
    return {"ok": True, "annulation": annulation}


# --------------------------------------------------------------------------- #
# BLOC
# --------------------------------------------------------------------------- #

@router.patch("/blocks/{block_id}", response_model=ChampsEcrits, responses=erreurs(401, 403, 404))
def patch_block(program_id: str, block_id: str, payload: BlockPatch,
                access: ProgramAccess = Depends(_coach_seul)) -> dict:
    with get_session() as conn:
        metier.verifier(conn, "bloc", program_id, block_id)
        ecrits = metier.patch(conn, "bloc", block_id, payload.model_dump(exclude_unset=True))
    log_write(uid=access.claims["uid"], resource="training_block",
              doc_path=f"programs/{program_id}/blocks/{block_id}", fields=ecrits)
    return {"ok": True, "written": ecrits}


@router.post("/macros/{macro_id}/blocks", status_code=status.HTTP_201_CREATED, response_model=ArbreCree, response_model_exclude_unset=True, responses=erreurs(401, 403, 404, 409))
def create_block(program_id: str, macro_id: str, payload: BlockCreate,
                 access: ProgramAccess = Depends(_coach_seul)) -> dict:
    with get_session() as conn:
        macro = metier.verifier(conn, "macro", program_id, macro_id)
        ids = creer_bloc(conn, macro["id"], payload)
    log_write(uid=access.claims["uid"], resource="training_block",
              doc_path=f"programs/{program_id}/blocks/{ids['block']}", fields=["create"])
    return {"ok": True, "ids": ids}


@router.delete("/blocks/{block_id}", response_model=SuppressionAnnulable, responses=erreurs(401, 403, 404, 409))
def delete_block(program_id: str, block_id: str,
                 access: ProgramAccess = Depends(_coach_seul)) -> dict:
    """Supprime un bloc, sauf le DERNIER de son macro.

    Un macro vide n'a pas de représentation à l'écran.

    Raises:
        ErreurMetier: `dernier_bloc` (409)."""
    with get_session() as conn:
        bloc = metier.verifier(conn, "bloc", program_id, block_id)
        restants = metier.blocs_du_macro(conn, bloc["macro_id"])
        if restants <= 1:
            raise ErreurMetier("dernier_bloc", status.HTTP_409_CONFLICT,
                                detail="dernier bloc du macrocycle : suppression refusée")
        # ⚠️ Compté AVANT d'effacer : le journal est le seul endroit où une
        # suppression massive reste constatable (FRE-130).
        detruit = metier.contenu_realise(conn, "bloc", program_id, block_id)
        with corbeille.geste_annulable(conn, program_id=program_id,
                                       uid=access.claims["uid"]) as annulation:
            metier.supprimer_l_objet(conn, "bloc", block_id)
            metier.recompacter(conn, "bloc", bloc["macro_id"])
    log_write(uid=access.claims["uid"], resource="training_block",
              doc_path=f"programs/{program_id}/blocks/{block_id}", fields=["delete"],
              count=detruit["lignes"])
    return {"ok": True, "annulation": annulation}


@router.put("/blocks/{block_id}/base", response_model=Confirmation, responses=erreurs(401, 403, 404, 409))
def replace_base(program_id: str, block_id: str, payload: BaseReplace,
                 access: ProgramAccess = Depends(_coach)) -> dict:
    """Remplace, dans la BASE, les lignes de l'appelant — et redate les semaines du bloc.

    Les lignes sont supprimées puis réinsérées : leur identité est leur position,
    elles n'ont pas de clé propre côté client. Celles d'une autre nature que les
    siennes (`natures`, `perimetre.natures_visees`) ne sont ni écrites ni effacées.

    Avec `alignWeek`, la semaine 1 du domaine (`semaine_du_domaine`) est reportée
    sur la trame qui vient d'être écrite : elle redevient ce que la trame génère,
    en gardant l'identité de ses lignes.

    Raises:
        ErreurMetier: `nature_reservee` (403) ; `semaine_non_alignable` (409),
            sous `alignWeek` seulement — et la trame n'est alors pas écrite non plus."""
    base = payload.base
    with get_session() as conn:
        bloc = metier.verifier(conn, "bloc", program_id, block_id)
        natures = natures_visees(access, payload.natures)
        metier.ecrire_la_base(conn, block_id, base, natures)
        # Dans la MÊME transaction : la trame ne diverge jamais du calendrier.
        # Le calendrier est au coach, comme la méta de la trame.
        if "training" in natures:
            metier.redater_les_semaines(conn, block_id, payload.weekDates or [])
        if payload.alignWeek:
            # Dans la MÊME transaction aussi : un refus ou un défaut d'alignement
            # emporte l'écriture de la trame, qui ne reste pas seule en avance.
            aligner_la_semaine_1(conn, program_id, str(bloc["id"]), access.claims["uid"], natures)
    log_write(uid=access.claims["uid"], resource="training_base",
              doc_path=f"programs/{program_id}/blocks/{block_id}/base",
              fields=["base"], count=len(base.principles) + len(base.accessories))
    return {"ok": True}


@router.put("/blocks/{block_id}/objectives", response_model=ObjectifsRemplaces, responses=erreurs(401, 403, 404, 409))
def replace_objectives(program_id: str, block_id: str, payload: ObjectivesReplace,
                       access: ProgramAccess = Depends(_coach_seul)) -> dict:
    """Remplace la liste d'objectifs d'un bloc, si elle n'a pas bougé depuis sa lecture.

    Le bloc est désigné par son uuid : `block_objectives` porte une vraie clé
    étrangère (FRE-12).

    Raises:
        ErreurMetier: `objectifs_perimes` (409), la version reçue n'est plus
            celle de la base (FRE-163) ; `objectif_en_double` (422), deux
            objectifs tiennent à la même ligne de BASE (FRE-255)."""
    # ⚠️ Les bornes et les champs refusés sont ceux du MODÈLE (`ObjectivesReplace`,
    # FRE-124) : pas de seconde borne écrite à la main ici.
    objectifs = [o.model_dump() for o in payload.objectives]
    # UNE LIGNE DE BASE, UN OBJECTIF (FRE-255) : le doublon est rendu impossible,
    # pas seulement évité à l'écran.
    liens = [k for k in (cle_du_lien(o) for o in objectifs) if k is not None]
    if len(liens) != len(set(liens)):
        raise ErreurMetier("objectif_en_double", status.HTTP_422_UNPROCESSABLE_CONTENT,
                           "deux objectifs tiennent à la même ligne de la BASE")
    with get_session() as conn:
        metier.verifier(conn, "bloc", program_id, block_id)
        # ⚠️ La version se relit DANS la transaction d'écriture (FRE-163) : lue
        # avant, elle laisserait la fenêtre qu'elle prétend fermer.
        actuelle = version_des_objectifs(objectifs_du_bloc(conn, block_id))
        if payload.version != actuelle:
            raise ErreurMetier(
                "objectifs_perimes",
                status.HTTP_409_CONFLICT,
                "les objectifs du bloc ont changé depuis leur lecture — recharger avant d'enregistrer",
            )
        sortie = metier.remplacer_les_objectifs(conn, block_id, objectifs)
        # Relue plutôt que recalculée de ce qui a été reçu : c'est ce que la
        # prochaine lecture rendra, donc ce que la prochaine écriture comparera.
        nouvelle = version_des_objectifs(objectifs_du_bloc(conn, block_id))
    log_write(uid=access.claims["uid"], resource="block_objectives",
              doc_path=f"programs/{program_id}/blocks/{block_id}/objectives",
              fields=["objectives"], count=len(objectifs))
    return {"ok": True, "count": len(objectifs), "objectives": sortie, "version": nouvelle}


# --------------------------------------------------------------------------- #
# SEMAINE
# --------------------------------------------------------------------------- #

@router.patch("/weeks/{week_id}", response_model=ChampsEcrits, responses=erreurs(401, 403, 404))
def patch_week(program_id: str, week_id: str, payload: WeekPatch,
               access: ProgramAccess = Depends(require_program_access("coach_or_athlete"))) -> dict:
    """Écrit la méta d'une semaine — `coach_or_athlete`, pas sur les mêmes champs.

    L'athlète met à jour son poids et sa taille de la semaine, pas le nom ni les
    dates ni `hidden` (`app/socle/perimetre.py`)."""
    fourni = payload.model_dump(exclude_unset=True)
    with get_session() as conn:
        # ⚠️ L'appartenance D'ABORD, le périmètre des champs ensuite : inversés,
        # un athlète visant l'objet d'un AUTRE programme reçoit 403 là où ce
        # module promet 404.
        metier.verifier(conn, "semaine", program_id, week_id)
        refuser_hors_perimetre(access, "semaine", fourni)
        ecrits = metier.patch(conn, "semaine", week_id, fourni)
    log_write(uid=access.claims["uid"], resource="training_week",
              doc_path=f"programs/{program_id}/weeks/{week_id}", fields=ecrits)
    return {"ok": True, "written": ecrits}


# --------------------------------------------------------------------------- #
# DEUX ROUTES-OUTILS, SANS APPELANT DANS LE FRONT (FRE-142)
#
# `POST /blocks/{id}/weeks` et `PUT /weeks/{id}/content` : le front génère par
# `generate-week` et `next-week`, qui créent la semaine EUX-MÊMES.
#
# Elles restent comme OUTILS : ce sont les seules à poser une semaine complète
# en un appel, ce dont vivent les fixtures de ce dépôt et le harnais réel d'eitri
# (`e2e-reel/semaine-deja-remplie.spec.ts`). Ne pas les brancher à un écran sans
# relire ce qui suit sur le réalisé.
# --------------------------------------------------------------------------- #


@router.post("/blocks/{block_id}/weeks", status_code=status.HTTP_201_CREATED, response_model=ArbreCree, response_model_exclude_unset=True, responses=erreurs(401, 403, 404))
def create_week(program_id: str, block_id: str, payload: WeekCreate,
                access: ProgramAccess = Depends(_coach_seul)) -> dict:
    """Crée une semaine ET ses séances en un appel. Route-outil, cf. ci-dessus."""
    with get_session() as conn:
        bloc = metier.verifier(conn, "bloc", program_id, block_id)
        ids = creer_semaine(conn, bloc["id"], payload)
    log_write(uid=access.claims["uid"], resource="training_week",
              doc_path=f"programs/{program_id}/weeks/{ids['week']}", fields=["create"],
              count=len(payload.sessions))
    return {"ok": True, "ids": ids}


@router.put("/weeks/{week_id}/content", response_model=ArbreCree, response_model_exclude_unset=True,
            responses=erreurs(401, 403, 404, 409))
def replace_week_content(program_id: str, week_id: str, payload: WeekContentReplace,
                         access: ProgramAccess = Depends(_coach_seul)) -> dict:
    """Remplit une semaine VIDE avec le contenu reçu, et rend les ids créés.

    Route-outil, cf. l'en-tête de section.

    ⚠️ SEULEMENT SI ELLE EST VIDE (FRE-84) : les séances sont réinsérées SANS les
    colonnes de réalisé, donc remplacer une semaine entraînée effacerait le
    travail de l'athlète. La garde est ici, et pas seulement à l'écran, pour
    valoir pour un appel direct ou un script.

    ⚠️ « Zéro séance », et pas « sans réalisé » : c'est la règle de l'écran, et un
    fait qui se compte — « réalisé » s'interprète, et bute sur `''` contre NULL.
    Régénérer une semaine remplie reste possible : on la SUPPRIME d'abord, le
    geste destructeur est explicite.

    Raises:
        ErreurMetier: `semaine_deja_remplie` (409)."""
    with get_session() as conn:
        semaine = metier.verifier(conn, "semaine", program_id, week_id)
        deja = metier.seances_de_la_semaine(conn, semaine["id"])
        if deja:
            raise ErreurMetier(
                "semaine_deja_remplie", status.HTTP_409_CONFLICT,
                f"la semaine porte déjà {deja} séance(s) — la supprimer pour la régénérer",
            )
        instantane = payload.athlete or {}
        # L'instantané athlète suit le contenu : il décrit la personne AU MOMENT
        # de cette semaine.
        if payload.athlete is not None:
            metier.ecrire_l_instantane_athlete(conn, week_id, instantane)
        metier.vider_la_semaine(conn, semaine["id"])
        sessions = creer_seances(conn, semaine["id"], payload.sessions)
        # Un chemin d'écriture de séance de plus pour la file de relecture — les
        # autres sont dans `routes_training_lines.py`, même fonction.
        marquer_semaine_modifiee(conn, semaine["id"], access.claims["uid"])
    log_write(uid=access.claims["uid"], resource="training_week",
              doc_path=f"programs/{program_id}/weeks/{week_id}/content",
              fields=["content"], count=len(payload.sessions))
    return {"ok": True, "ids": {"week": week_id, "sessions": sessions}}


@router.post("/sessions/{session_id}/relecture", response_model=Confirmation,
             responses=erreurs(401, 403, 404))
def marquer_relue(program_id: str, session_id: str,
                  access: ProgramAccess = Depends(_coach)) -> dict:
    """Le coach a vu cette séance : elle sort de sa file."""
    with get_session() as conn:
        seance = metier.verifier(conn, "seance", program_id, session_id)
        metier.marquer_la_seance_relue(conn, seance["id"], access.claims["uid"])
    log_write(uid=access.claims["uid"], resource="training_session",
              doc_path=f"programs/{program_id}/sessions/{session_id}/relecture", fields=["relue"])
    return {"ok": True}


@router.delete("/sessions/{session_id}/relecture", response_model=Confirmation,
               responses=erreurs(401, 403, 404))
def retirer_la_relecture(program_id: str, session_id: str,
                         access: ProgramAccess = Depends(_coach)) -> dict:
    """La séance redevient à relire."""
    with get_session() as conn:
        seance = metier.verifier(conn, "seance", program_id, session_id)
        metier.retirer_la_relecture_de(conn, seance["id"])
    log_write(uid=access.claims["uid"], resource="training_session",
              doc_path=f"programs/{program_id}/sessions/{session_id}/relecture", fields=["non-relue"])
    return {"ok": True}


@router.post("/blocks/{block_id}/base/preview-week", response_model=SemaineLue,
             responses=erreurs(401, 403, 404))
def preview_week(program_id: str, block_id: str, payload: BasePreview,
                 access: ProgramAccess = Depends(_coach)) -> dict:
    """Rend la semaine que la BASE ENVOYÉE produirait — sans rien écrire.

    ⚠️ Une route, et pas un calcul du front : l'aperçu et la génération passent par
    la MÊME fonction (`generer_semaine`), ils ne peuvent pas diverger.

    La BASE vient du CORPS, pas de la base de données : le brouillon n'est pas
    enregistré, et l'aperçu suit la frappe. Les identifiants rendus sont des
    étiquettes d'affichage (`apercu-…`) : rien n'existe en base."""
    with get_session() as conn:
        metier.verifier(conn, "bloc", program_id, block_id)
    semaine = generer_semaine(payload.base.model_dump(), graine_id="apercu")
    return metier.en_semaine_lue(semaine, identifiant="apercu")


def _au_bout_d_un_bloc_quitte(conn, program_id: str, block_id: str, cible, semaines: list) -> bool:
    """La semaine du domaine NAÎTRAIT au bout d'un bloc dont le coach a ouvert la suite.

    La semaine 1 du kiné est celle qui suit la dernière que l'athlète a commencée.
    Quand toutes celles de ce bloc le sont et que le coach a ouvert le bloc
    suivant, elle est LÀ-BAS : ici, elle serait une semaine de plus dans un bloc
    que l'athlète a quitté, aux dates de celles du bloc suivant."""
    return bool(semaines) and cible.rang == len(semaines) and metier.un_bloc_suit(conn, program_id, block_id)


@router.post("/blocks/{block_id}/base/week-diff", response_model=SemaineComparee,
             responses=erreurs(401, 403, 404))
def week_diff(program_id: str, block_id: str, payload: BaseCompare,
              access: ProgramAccess = Depends(_coach)) -> dict:
    """Rend la semaine que la BASE ENVOYÉE produirait, et ce qu'elle change — sans rien écrire.

    L'aperçu de `preview-week`, plus l'écart avec la semaine de référence
    (cf. `SemaineComparee`). Le même appariement que l'écriture de `alignWeek` :
    la grille annonce ce qui sera écrit."""
    with get_session() as conn:
        bloc_sql = metier.verifier(conn, "bloc", program_id, block_id)
        # ⚠️ LES SEMAINES SEULES, pas le bloc entier : cette route répond à chaque
        # retouche de la trame, et ne compare que des lignes. La trame, elle,
        # vient du corps de la requête.
        semaines = read_block_weeks(conn, program_id, str(bloc_sql["id"]))
        natures = natures_visees(access, payload.natures)
        cible = semaine_du_domaine(conn, semaines, natures)
        alignable = raison_de_ne_pas_aligner(cible, semaines) is None
        # ⚠️ DÉMARRER UN BLOC DU KINÉ QUAND UN AUTRE COURT DÉJÀ SE DEMANDE : ce
        # n'est plus « générer la semaine 1 », c'est `newBlock`.
        quitte = partial(_au_bout_d_un_bloc_quitte, conn, program_id, str(bloc_sql["id"]), semaines=semaines)
        se_genere = generable(cible) and not quitte(cible) and not (
            cible.a_demarrer and metier.un_bloc_kine_court(conn, program_id))
        suivante = None
        if not porte_les_seances(natures) and not se_genere and not alignable:
            suivante = semaine_du_domaine(conn, semaines, natures, nouveau_bloc=True)
        nouveau_bloc = suivante is not None and generable(suivante) and not quitte(suivante)
        base = payload.base.model_dump()
        if not porte_les_seances(natures):
            # ⚠️ LE KINÉ LIT LA SEMAINE QUI REÇOIT SES LIGNES, TELLE QU'ELLE SERA : la
            # programmation du coach y est celle de CETTE semaine-là — réelle, ou
            # celle que son « + Semaine » y poserait —, pas celle que la trame
            # génère en semaine 1 du bloc.
            rang = suivante.rang if nouveau_bloc else cible.rang
            existante = semaines[rang] if rang < len(semaines) else None
            seances, diff = apercu_dans_la_semaine(
                base,
                semaine_d_accueil(semaines, rang, base, natures,
                                  metier.disques_de_l_athlete(conn, program_id)),
                dans_la_portee(existante["sessions"], natures) if existante else None,
                natures, reportee=alignable)
            semaine = {**generer_semaine(base, graine_id="apercu"), "sessions": seances}
    if porte_les_seances(natures):
        if alignable:
            reference = semaines[cible.rang]["sessions"]
        else:
            # Habillée au contrat de lecture : l'écart rend les lignes retirées telles
            # qu'une lecture les rendrait. Sans trame de référence, rien à quoi
            # comparer : la semaine se compare à elle-même.
            trame = payload.reference.model_dump() if payload.reference is not None else base
            reference = metier.en_semaine_lue(
                {**generer_semaine(trame), "sessions": seances_voulues(trame)},
                identifiant="reference")["sessions"]
        semaine = generer_semaine(base, graine_id="apercu")
        diff = ecart_de_l_apercu(base, reference, natures, sur_la_semaine_1=alignable)
    return {
        "week": metier.en_semaine_lue(semaine, identifiant="apercu"),
        # ⚠️ L'ÉCART NE PORTE QUE SUR LES LIGNES DE L'APPELANT, comme l'écriture : la
        # semaine RENDUE, elle, est entière — il y lit ce que l'autre a programmé.
        "diff": diff,
        "alignable": alignable,
        "generable": se_genere,
        "targetWeek": cible.rang + 1,
        "newBlock": nouveau_bloc,
        "canPropose": redacteur.configure(),
    }


@router.post("/blocks/{block_id}/base/proposal", response_model=PropositionDeTrame,
             responses=erreurs(401, 403, 404, 503))
def propose_base(program_id: str, block_id: str, payload: BaseProposal,
                 access: ProgramAccess = Depends(_coach_seul)) -> dict:
    """Traduit des retouches DÉCRITES en une trame proposée — sans rien écrire.

    Le coach lit ensuite la proposition dans la grille (`week-diff`) et
    l'enregistre, ou non, par `PUT /base`.

    Raises:
        ErreurMetier: `redacteur_indisponible` (503), `proposition_inapplicable`
            (422) — par `redacteur.proposer`."""
    with get_session() as conn:
        metier.verifier(conn, "bloc", program_id, block_id)
        vocabulaire = vocabulaire_du_programme(conn, program_id)
    # ⚠️ La connexion est RENDUE avant l'appel au modèle : il dure des secondes, et
    # le pool est plus petit que le nombre de requêtes qu'une instance accepte.
    proposition = redacteur.proposer(payload.base.model_dump(), payload.text, vocabulaire,
                                     [tour.model_dump() for tour in payload.previous])
    # Les NOMS de champs seulement, jamais le texte du coach (`log_write`).
    log_write(uid=access.claims["uid"], resource="training_base_proposal",
              doc_path=f"programs/{program_id}/blocks/{block_id}/base/proposal",
              fields=["proposal"], count=proposition["operations"])
    return {"base": redacteur.base_au_contrat(proposition["base"]),
            "remarks": proposition["remarks"],
            "unknownMovements": proposition["unknownMovements"]}


@router.post("/blocks/{block_id}/generate-week", status_code=status.HTTP_201_CREATED,
             response_model=SemaineLue, responses=erreurs(401, 403, 404, 409))
def generate_week(program_id: str, block_id: str, payload: WeekGenerate | None = None,
                  access: ProgramAccess = Depends(_coach)) -> dict:
    """Pose dans la semaine 1 de l'appelant les lignes que la BASE ENREGISTRÉE
    génère pour lui, et rend cette semaine.

    Un ordre, une transaction : la réponse est la semaine telle qu'elle EXISTE,
    relue par le chemin de lecture.

    ⚠️ CHACUN GÉNÈRE SES LIGNES (`perimetre.natures_visees`), dans SA semaine 1
    (`semaine_du_domaine`) : la semaine 1 du bloc pour le coach, celle de son
    bloc pour le kiné. Le premier à l'atteindre la crée — aux dates du bloc, avec
    les séances de la précédente ; l'autre y pose les siennes par le report,
    sans toucher à celles du premier.

    ⚠️ LE KINÉ DÉMARRE SON BLOC ICI, et nulle part ailleurs : la semaine qui suit
    celle que l'athlète a commencée devient sa semaine 1, même si sa trame est
    vide. Une fois posée, elle ne bouge plus ; en démarrer un autre se demande
    (`newBlock`).

    ⚠️ La garde de FRE-84 s'applique à ce que l'appelant écrit : on ne génère pas
    sur une semaine qui porte déjà une ligne de ses natures (cf. `replace_week_content`).

    Raises:
        ErreurMetier: `nature_reservee` (403) ; `semaine_deja_remplie` (409) ;
            `semaine_non_alignable` (409), quand l'athlète a commencé la semaine 1
            du domaine, qu'une semaine plus loin porte déjà ces lignes, qu'un
            bloc du kiné court déjà sans que `newBlock` soit demandé, ou que la
            semaine naîtrait au bout d'un bloc dont le coach a ouvert la suite ;
            `base_sans_dates` (409) par `metier.exiger_les_dates_de_s1`."""
    with get_session() as conn:
        bloc_sql = metier.verifier(conn, "bloc", program_id, block_id)
        natures = natures_visees(access, payload.natures if payload else None)
        # La trame et les semaines par `bloc_de_l_arbre`, comme `next-week` : une
        # seule lecture du bloc, celle du contrat (FRE-231).
        bloc = metier.bloc_de_l_arbre(conn, program_id, str(bloc_sql["id"]))
        base = bloc["base"]
        metier.exiger_les_dates_de_s1(base)
        semaines = bloc["weeks"]
        nouveau_bloc = bool(payload and payload.newBlock) and not porte_les_seances(natures)
        cible = semaine_du_domaine(conn, semaines, natures, nouveau_bloc)
        if cible.a_demarrer and not nouveau_bloc and metier.un_bloc_kine_court(conn, program_id):
            raise ErreurMetier("semaine_non_alignable", status.HTTP_409_CONFLICT,
                               "un bloc du kiné court déjà : en démarrer un nouveau se demande")
        if _au_bout_d_un_bloc_quitte(conn, program_id, str(bloc_sql["id"]), cible, semaines):
            raise ErreurMetier("semaine_non_alignable", status.HTTP_409_CONFLICT,
                               "le coach a ouvert le bloc suivant : la semaine se pose là-bas")
        if cible.porte_ses_lignes:
            deja = sum(len(seance["exercises"])
                       for seance in dans_la_portee(semaines[cible.rang]["sessions"], natures))
            raise ErreurMetier(
                "semaine_deja_remplie", status.HTTP_409_CONFLICT,
                f"la semaine porte déjà {deja} de ces lignes — reporter la trame pour les mettre à jour",
            )
        if cible.suivie or cible.commencee:
            raise ErreurMetier("semaine_non_alignable", status.HTTP_409_CONFLICT,
                               raison_de_ne_pas_aligner(cible, semaines))

        creee = cible.rang == len(semaines)
        if not semaines or (cible.rang == 0 and not semaines[0]["sessions"]):
            # La semaine 1 du BLOC naît de la trame : ses dates, ses séances.
            semaine = generer_semaine(base)
            if semaines:
                week_id = semaines[0]["id"]
                metier.dater_la_semaine(conn, week_id, semaine)
            else:
                week_id = metier.inserer_la_semaine(conn, str(bloc_sql["id"]), semaine)
            creer_seances(conn, week_id, dans_la_portee(semaine["sessions"], natures))
            if cible.a_demarrer:
                metier.demarrer_un_bloc_kine(conn, week_id)
            elif "rehab" in natures:
                metier.couvrir_par_un_bloc_kine(conn, week_id)
        else:
            if creee:
                # Plus loin dans le bloc, la semaine suit la précédente : ses dates,
                # ses séances — VIDES. Les lignes viennent ensuite, par le report.
                vide = semaine_suivante({**bloc, "weeks": [
                    {**s, "sessions": dans_la_portee(s["sessions"], frozenset())} for s in semaines]})
                week_id = metier.inserer_la_semaine(conn, str(bloc_sql["id"]), vide)
                creer_seances(conn, week_id, vide["sessions"])
            else:
                week_id = semaines[cible.rang]["id"]
            # AVANT le report : il vise la semaine 1 du bloc du kiné, qui se lit
            # à cette marque.
            if cible.a_demarrer:
                metier.demarrer_un_bloc_kine(conn, week_id)
            aligner_la_semaine_1(conn, program_id, str(bloc_sql["id"]), access.claims["uid"], natures)
        lue = metier.relire_semaine(conn, program_id, str(week_id))

    log_write(uid=access.claims["uid"], resource="training_week",
              doc_path=f"programs/{program_id}/weeks/{week_id}", fields=["generate"],
              count=len(lue["sessions"]))
    if creee:
        # APRÈS le commit : l'athlète apprend une semaine qui existe. Jamais avant.
        notifier_nouvelle_semaine(program_id=program_id, numero=lue["weekNumber"],
                                  auteur_uid=access.claims["uid"])
    return lue


@router.post("/blocks/{block_id}/next-week", status_code=status.HTTP_201_CREATED,
             response_model=SemaineLue, responses=erreurs(401, 403, 404, 409))
def create_next_week(program_id: str, block_id: str, payload: WeekGenerate | None = None,
                     access: ProgramAccess = Depends(_coach)) -> dict:
    """Prolonge d'une semaine les lignes de l'appelant, et rend la semaine qui les reçoit.

    Réalisé vidé, incréments appliqués, charges effacées là où rien ne les fait
    progresser : le calcul vit dans `semaine_suivante.py`. Aucun 1RM n'est lu.

    ⚠️ CHACUN PROLONGE SES LIGNES (`perimetre.natures_visees`) : la semaine qui
    suit la dernière où il en a. Le premier à l'atteindre la crée, avec les
    séances de la précédente ; l'autre y AJOUTE les siennes au lieu d'en créer
    une de plus. Le coach ne recopie donc plus les exercices du kiné : un kiné
    qui ne prolonge pas les siens les arrête là.

    ⚠️ LE BLOC DU KINÉ ENJAMBE CEUX DU COACH : ses dernières lignes peuvent être
    dans un bloc d'avant, et la semaine qui les reçoit est celle qui les suit
    dans le programme. Il rattrape une semaine par appel."""
    with get_session() as conn:
        bloc_sql = metier.verifier(conn, "bloc", program_id, block_id)
        natures = natures_visees(access, payload.natures if payload else None)
        bloc = metier.bloc_de_l_arbre(conn, program_id, str(bloc_sql["id"]))
        # AVANT toute écriture : un refus rendu après coup laisserait une semaine.
        metier.exiger_les_dates_de_s1(bloc.get("base") or {})
        semaines = bloc.get("weeks") or []
        # Les semaines où chercher ce qu'on prolonge, chacune avec son bloc, dans
        # l'ordre du programme : celles de ce bloc — et, pour le kiné, celles des
        # blocs d'avant tant que le sien a pu y commencer.
        blocs = [bloc]
        debut = 0
        if not porte_les_seances(natures):
            for precedent in metier.blocs_d_avant(conn, program_id, str(bloc_sql["id"])):
                if any(porte_une_ligne(s, natures) or s.get("kineNumber") in (None, 1)
                       for s in blocs[0]["weeks"]):
                    break
                blocs.insert(0, metier.bloc_de_l_arbre(conn, program_id, precedent))
        fil = [(b, s) for b in blocs for s in b["weeks"]]
        if not porte_les_seances(natures):
            # Depuis le début de son bloc EN COURS : un bloc neuf ne prolonge pas l'ancien.
            debut = max((rang for rang, (_, s) in enumerate(fil) if s.get("kineNumber") == 1),
                        default=0)
        siennes = [rang for rang, (_, s) in enumerate(fil)
                   if rang >= debut and porte_une_ligne(s, natures)]
        source = siennes[-1] if siennes else len(fil) - 1
        # La semaine source et celles d'avant dans SON bloc, réduites aux lignes
        # de l'appelant : le calcul ne voit que ce qu'il prolonge. L'incrément se
        # relit dans la trame de ce bloc-là ; à défaut, sur la ligne.
        bloc_source = fil[source][0] if fil else bloc
        reduit = {**bloc_source, "weeks": [{**s, "sessions": dans_la_portee(s["sessions"], natures)}
                                           for b, s in fil[:source + 1] if b is bloc_source]}
        semaine = semaine_suivante(reduit, metier.disques_de_l_athlete(conn, program_id))

        # La semaine qui suit ne REÇOIT que si l'autre l'a créée : elle porte ses
        # lignes. Vide, ou faite à la main, elle ne se remplit pas en silence.
        suivante = fil[source + 1][1] if source + 1 < len(fil) else None
        creee = suivante is None or not any(
            (ligne.get("kind") or NATURE_PAR_DEFAUT) not in natures
            for seance in suivante["sessions"] for ligne in seance["exercises"])
        if creee:
            if semaines:
                # Créée, elle se range EN FIN de bloc : ses dates suivent la dernière
                # semaine, pas forcément celle d'où viennent les lignes.
                apres = semaine_suivante({**bloc, "weeks": [{**semaines[-1], "sessions": []}]})
                semaine = {**semaine, "startDate": apres["startDate"], "endDate": apres["endDate"]}
            week_id = metier.inserer_la_semaine(conn, str(bloc_sql["id"]), semaine)
            seances = creer_seances(conn, week_id, semaine["sessions"])
            # ⚠️ UN BLOC SANS SEMAINE DONNE UNE SÉANCE AVEC UNE LIGNE VIDE, insérée À
            # PART : le chargement en masse ÉCARTE les lignes sans nom (résidus
            # d'édition), et une séance neuve ressortirait sans ligne où taper.
            if not fil and seances:
                metier.poser_une_ligne_vide(conn, seances[0]["id"])
        else:
            week_id = suivante["id"]
            poser_ses_lignes(conn, suivante, semaine["sessions"], natures, access.claims["uid"])

        lue = metier.relire_semaine(conn, program_id, str(week_id))

    log_write(uid=access.claims["uid"], resource="training_week",
              doc_path=f"programs/{program_id}/weeks/{week_id}", fields=["next-week"],
              count=len(semaine["sessions"]))
    if creee:
        notifier_nouvelle_semaine(program_id=program_id, numero=lue["weekNumber"],
                                  auteur_uid=access.claims["uid"])
    return lue


@router.delete("/weeks/{week_id}", response_model=SuppressionAnnulable, responses=erreurs(401, 403, 404))
def delete_week(program_id: str, week_id: str,
                access: ProgramAccess = Depends(_coach_seul)) -> dict:
    with get_session() as conn:
        semaine = metier.verifier(conn, "semaine", program_id, week_id)
        # ⚠️ Compté AVANT d'effacer : le journal est le seul endroit où une
        # suppression massive reste constatable (FRE-130).
        detruit = metier.contenu_realise(conn, "semaine", program_id, week_id)
        with corbeille.geste_annulable(conn, program_id=program_id,
                                       uid=access.claims["uid"]) as annulation:
            metier.supprimer_l_objet(conn, "semaine", week_id)
            metier.recompacter(conn, "semaine", semaine["block_id"])
    log_write(uid=access.claims["uid"], resource="training_week",
              doc_path=f"programs/{program_id}/weeks/{week_id}", fields=["delete"],
              count=detruit["lignes"])
    return {"ok": True, "annulation": annulation}


# --------------------------------------------------------------------------- #
# SÉANCE
# --------------------------------------------------------------------------- #

@router.patch("/sessions/{session_id}", response_model=ChampsEcrits, responses=erreurs(401, 403, 404))
def patch_session(program_id: str, session_id: str, payload: SessionPatch,
                  access: ProgramAccess = Depends(require_program_access("coach_or_athlete"))) -> dict:
    """Écrit la méta d'une séance — `coach_or_athlete`, pas sur les mêmes champs.

    L'athlète saisit la FORME DU JOUR, et elle seule : renommer ou dater une
    séance reste un geste de programmation."""
    fourni = payload.model_dump(exclude_unset=True)
    with get_session() as conn:
        # ⚠️ L'appartenance D'ABORD, le périmètre des champs ensuite : inversés,
        # un athlète visant l'objet d'un AUTRE programme reçoit 403 là où ce
        # module promet 404.
        metier.verifier(conn, "seance", program_id, session_id)
        refuser_hors_perimetre(access, "seance", fourni)
        ecrits = metier.patch(conn, "seance", session_id, fourni)
    log_write(uid=access.claims["uid"], resource="training_session",
              doc_path=f"programs/{program_id}/sessions/{session_id}", fields=ecrits)
    return {"ok": True, "written": ecrits}


@router.post("/weeks/{week_id}/sessions", status_code=status.HTTP_201_CREATED, response_model=ObjetCree, responses=erreurs(401, 403, 404, 409))
def create_session(program_id: str, week_id: str, payload: SessionCreate,
                   access: ProgramAccess = Depends(_coach_seul)) -> dict:
    with get_session() as conn:
        semaine = metier.verifier(conn, "semaine", program_id, week_id)
        session_id = metier.ajouter_une_seance(conn, semaine["id"], payload)
    log_write(uid=access.claims["uid"], resource="training_session",
              doc_path=f"programs/{program_id}/sessions/{session_id}", fields=["create"])
    return {"ok": True, "id": str(session_id)}


@router.delete("/sessions/{session_id}", response_model=SuppressionAnnulable, responses=erreurs(401, 403, 404))
def delete_session(program_id: str, session_id: str,
                   access: ProgramAccess = Depends(_coach_seul)) -> dict:
    with get_session() as conn:
        seance = metier.verifier(conn, "seance", program_id, session_id)
        # ⚠️ Compté AVANT d'effacer : le journal est le seul endroit où une
        # suppression massive reste constatable (FRE-130).
        detruit = metier.contenu_realise(conn, "seance", program_id, session_id)
        with corbeille.geste_annulable(conn, program_id=program_id,
                                       uid=access.claims["uid"]) as annulation:
            metier.supprimer_l_objet(conn, "seance", session_id)
            repositionner(conn, "training_sessions", "week_id", seance["week_id"])
    log_write(uid=access.claims["uid"], resource="training_session",
              doc_path=f"programs/{program_id}/sessions/{session_id}", fields=["delete"],
              count=detruit["lignes"])
    return {"ok": True, "annulation": annulation}


@router.put("/weeks/{week_id}/sessions/order", response_model=Denombrement, responses=erreurs(401, 403, 404))
def reorder_sessions(program_id: str, week_id: str, payload: Order,
                     access: ProgramAccess = Depends(_coach_seul)) -> dict:
    with get_session() as conn:
        semaine = metier.verifier(conn, "semaine", program_id, week_id)
        exiger_la_liste_complete(
            payload.ids, ids_des_enfants(conn, "training_sessions", "week_id", semaine["id"]),
            "la liste doit contenir exactement les séances de la semaine, une fois chacune")
        poser_l_ordre(conn, "training_sessions", payload.ids)
    log_write(uid=access.claims["uid"], resource="training_session",
              doc_path=f"programs/{program_id}/weeks/{week_id}/sessions/order",
              fields=["order"], count=len(payload.ids))
    return {"ok": True, "count": len(payload.ids)}

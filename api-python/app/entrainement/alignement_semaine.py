"""Reporter la trame sur la semaine 1 qui existe déjà — EN PLACE, sans la régénérer.

La semaine 1 vaut ce que la trame génère. Quand la trame change après coup, les
lignes existantes sont déplacées, réécrites, créées ou retirées jusqu'à ce que
ce soit de nouveau vrai. Une ligne gardée garde son identité.

⚠️ L'appariement est celui de l'aperçu (`ecart_semaine.apparier`) : ce que la
grille a montré est ce qui s'écrit.
"""

from __future__ import annotations

import copy
from typing import Any, NamedTuple

from fastapi import status
from sqlalchemy import text

from app.entrainement import metier_training_lines as lignes_metier
from app.entrainement import metier_training_structure as metier
from app.entrainement.arbre_creation import inserer_ligne, poser_l_ordre
from app.entrainement.ecart_semaine import CHAMPS_COMPARES, _vide, apparier, ecart
from app.entrainement.generation_semaine import generer_semaine
from app.entrainement.prescription import normaliser_groupes, valeur_ligne
from app.entrainement.relecture import marquer_modifiee
from app.entrainement.schemas_training_structure import SessionCreate
from app.socle.erreurs import ErreurMetier
from app.socle.perimetre import NATURE_PAR_DEFAUT

#: Ce qui s'écrit sur une ligne gardée. `groupId` y est, à la différence de
#: l'écart : l'étiquette refabriquée doit être celle que la génération poserait.
_CHAMPS_ECRITS: tuple[str, ...] = (*CHAMPS_COMPARES, "groupId")


def seances_voulues(base: dict[str, Any]) -> list[dict[str, Any]]:
    """Les séances que la trame génère, telles qu'une insertion les ÉCRIRAIT.

    ⚠️ `normaliser_groupes` comme `creer_seances` : la génération rend des groupes
    dont les membres peuvent se contredire (repos, séries), et c'est l'écriture
    qui tranche. Comparée sans cela, une semaine fraîchement générée s'écarterait
    de sa propre trame."""
    seances = copy.deepcopy(generer_semaine(base)["sessions"])
    for seance in seances:
        normaliser_groupes(seance["exercises"])
    return seances


def raison_de_ne_pas_aligner(conn, program_id: str, semaines: list[dict[str, Any]]) -> str | None:
    """Pourquoi la trame ne peut pas se reporter sur ce bloc — `None` si elle le peut.

    `semaines` : celles du bloc, avec leurs séances lues (`read_block_weeks`, ou
    `weeks` de `bloc_de_l_arbre`). L'aperçu et l'écriture posent la question par
    cette seule fonction. La réponse ne dépend pas de qui reporte : le coach et
    le kiné reportent chacun leurs lignes, sous les mêmes conditions."""
    if not semaines:
        return "le bloc n'a pas de semaine 1"
    if len(semaines) > 1:
        return "le bloc a déjà une semaine suivante, qui recopie la semaine 1 et non la trame"
    if not semaines[0]["sessions"]:
        return "la semaine 1 est vide : elle se génère"
    realise = metier.contenu_realise(conn, "semaine", program_id, semaines[0]["id"])
    if realise["lignes"] or any(s.get("formOfTheDay") for s in semaines[0]["sessions"]):
        return "la semaine 1 porte déjà du réalisé"
    return None


def dans_la_portee(seances: list[dict[str, Any]], natures: frozenset[str]) -> list[dict[str, Any]]:
    """Les mêmes séances, réduites aux lignes des `natures`.

    Le report et son aperçu ne comparent QUE ces lignes : celles de l'autre ne
    sont ni annoncées comme un écart, ni touchées."""
    return [{**seance, "exercises": [ligne for ligne in seance["exercises"]
                                     if (ligne.get("kind") or NATURE_PAR_DEFAUT) in natures]}
            for seance in seances]


class _Report(NamedTuple):
    actuelles: list[dict[str, Any]]   # les séances de la semaine, réduites à la portée
    voulues: list[dict[str, Any]]     # ce que la trame y veut, séance pour séance à écrire
    rangs: list[int]                  # le rang, dans la trame, de chaque séance voulue


def porte_les_seances(natures: frozenset[str]) -> bool:
    """Cette portée crée, retire et range-t-elle des séances ? Celle du coach, oui."""
    return "training" in natures


def _report(base: dict[str, Any], existantes: list[dict[str, Any]],
            natures: frozenset[str]) -> _Report:
    """Ce que le report compare et écrit dans la semaine 1, pour ces `natures`.
    L'aperçu et l'écriture le demandent ici.

    ⚠️ LES SÉANCES SONT AU COACH : elles suivent sa répartition des jours. Sans
    l'entraînement dans la portée, le report ne porte que sur les séances que la
    trame et la semaine ont EN COMMUN, dans l'ordre de la semaine. Il n'en crée,
    n'en retire et n'en déplace aucune : une ligne que la trame pose dans une
    séance que la semaine n'a pas attend le report du coach."""
    voulues = dans_la_portee(seances_voulues(base), natures)
    actuelles = dans_la_portee(existantes, natures)
    if porte_les_seances(natures):
        return _Report(actuelles, voulues, list(range(len(voulues))))
    libres = list(enumerate(voulues))
    communes = _Report([], [], [])
    for actuelle in actuelles:
        trouvee = next((couple for couple in libres if couple[1].get("name") == actuelle.get("name")), None)
        if trouvee is None:
            continue
        libres.remove(trouvee)
        communes.actuelles.append(actuelle)
        communes.voulues.append(trouvee[1])
        communes.rangs.append(trouvee[0])
    return communes


#: Une ligne de l'aperçu que l'écart ne concerne pas.
_SANS_MARQUE: dict[str, Any] = {"added": False, "movedFrom": None, "fields": [], "changes": []}


def ecart_de_l_apercu(base: dict[str, Any], reference: list[dict[str, Any]],
                      natures: frozenset[str], *, sur_la_semaine_1: bool) -> dict[str, Any]:
    """L'écart entre `reference` et ce que la trame `base` génère, sur les lignes
    des `natures`, dans la forme du contrat (`EcartDeSemaine`).

    `sur_la_semaine_1` : `reference` est la semaine 1 réelle, et l'écart est celui
    que le report écrirait (`_report`). Sinon, deux trames se comparent.

    ⚠️ ALIGNÉ SUR LA SEMAINE ENTIÈRE DE L'APERÇU : une entrée par séance et par
    ligne que la trame génère, celles de l'autre comprises — sans marque. L'écran
    lit les marques par le RANG de la ligne affichée : une liste réduite à la
    portée décalerait chaque marque sur la ligne voisine."""
    entieres = seances_voulues(base)
    if sur_la_semaine_1:
        report = _report(base, reference, natures)
    else:
        report = _Report(dans_la_portee(reference, natures), dans_la_portee(entieres, natures),
                         list(range(len(entieres))))
    brut = ecart(report.actuelles, report.voulues)
    marques_par_rang = dict(zip(report.rangs, brut["sessions"]))
    # Le rang d'une ligne retirée se dit dans la séance ENTIÈRE qu'elle quitte.
    rang_entier = {ligne["id"]: rang for seance in reference
                   for rang, ligne in enumerate(seance["exercises"]) if ligne.get("id")}

    def retirees(lignes: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [{"at": rang_entier.get(r["line"].get("id"), r["at"]), "line": r["line"]} for r in lignes]

    seances = []
    for rang, entiere in enumerate(entieres):
        marque = marques_par_rang.get(rang)
        marques = iter(marque["lines"]) if marque else iter(())
        seances.append({
            "added": bool(marque and marque["added"]),
            "lines": [next(marques) if marque and (ligne.get("kind") or NATURE_PAR_DEFAUT) in natures
                      else dict(_SANS_MARQUE) for ligne in entiere["exercises"]],
            "removed": retirees(marque["removed"]) if marque else [],
        })
    return {"sessions": seances,
            "removedSessions": [{**seance, "removed": retirees(seance["removed"])}
                                for seance in brut["removedSessions"]],
            "changed": brut["changed"]}


def aligner_la_semaine_1(conn, program_id: str, block_id: str, uid: str,
                         natures: frozenset[str]) -> dict[str, int]:
    """Rend la semaine 1 égale à ce que la trame ENREGISTRÉE génère — sur les lignes
    des `natures` — et le compte de ses gestes.

    S'appelle dans la transaction qui vient d'écrire la trame.

    ⚠️ LES LIGNES D'UNE AUTRE NATURE NE BOUGENT PAS : ni retirées quand la trame ne
    les génère pas, ni réécrites, ni comptées dans l'égalité finale. Une séance
    que la trame ne génère plus reste tant qu'elle en porte une.

    ⚠️ SANS L'ENTRAÎNEMENT DANS LA PORTÉE, AUCUNE SÉANCE NE BOUGE : ni créée, ni
    retirée, ni changée de rang (`_report`).

    Raises:
        ErreurMetier: `semaine_non_alignable` (409).
        RuntimeError: la semaine relue n'est pas celle que la trame génère — un
            défaut de ce module, qui annule la transaction.
    """
    bloc = metier.bloc_de_l_arbre(conn, program_id, block_id)
    raison = raison_de_ne_pas_aligner(conn, program_id, bloc["weeks"])
    if raison is not None:
        raise ErreurMetier("semaine_non_alignable", status.HTTP_409_CONFLICT, raison)
    semaine = bloc["weeks"][0]
    report = _report(bloc["base"], semaine["sessions"], natures)
    voulues = report.voulues
    appariement = apparier(report.actuelles, voulues)
    # Ce que chaque séance porte HORS de la portée : laissé en place, en tête.
    hors_portee = {
        seance["id"]: [ligne["id"] for ligne in seance["exercises"]
                       if (ligne.get("kind") or NATURE_PAR_DEFAUT) not in natures]
        for seance in semaine["sessions"]}

    # Les séances d'abord : une ligne ne se déplace que vers une séance qui existe.
    ids_des_seances = []
    for seance in appariement.seances:
        if seance.actuelle is not None:
            ids_des_seances.append(seance.actuelle["id"])
        else:
            ids_des_seances.append(metier.ajouter_une_seance(
                conn, semaine["id"], SessionCreate(name=seance.voulue["name"])))

    for _, _, ligne in appariement.en_trop:
        lignes_metier.supprimer_la_ligne(conn, ligne["id"])

    compte = {"creees": 0, "retirees": len(appariement.en_trop), "deplacees": 0, "reecrites": 0}
    for session_id, seance in zip(ids_des_seances, appariement.seances):
        ordre = []
        for position, ligne in enumerate(seance.lignes):
            if ligne.actuelle is None:
                # La position définitive est posée plus bas, d'un seul geste par
                # séance : l'unicité (séance, position) est différée.
                ordre.append(inserer_ligne(conn, "training_exercises", "session_id",
                                           session_id, 1000 + position, ligne.voulue))
                compte["creees"] += 1
                continue
            ordre.append(ligne.actuelle["id"])
            if ligne.venue_de is not None:
                conn.execute(text("UPDATE training_exercises SET session_id = CAST(:s AS uuid) "
                                  "WHERE id = CAST(:e AS uuid)"),
                             {"s": session_id, "e": ligne.actuelle["id"]})
                compte["deplacees"] += 1
            ecrits = {c: valeur_ligne(c, ligne.voulue.get(c)) for c in _CHAMPS_ECRITS
                      if _vide(ligne.voulue.get(c)) != _vide(ligne.actuelle.get(c))}
            if ecrits:
                lignes_metier.ecrire_la_ligne(conn, ligne.actuelle["id"], ecrits, [])
                compte["reecrites"] += 1
        # La liste COMPLÈTE de la séance : les lignes hors portée gardent leur
        # rang entre elles, puis `ranger_les_natures` remet celles du kiné en tête.
        poser_l_ordre(conn, "training_exercises", [*hors_portee.get(session_id, []), *ordre])
        lignes_metier.ranger_les_natures(conn, session_id)

    # Vidées par les déplacements et les retraits ci-dessus — sauf celles qui
    # portent encore une ligne hors portée.
    gardees = []
    for seance in appariement.seances_en_trop:
        if hors_portee.get(seance["id"]):
            gardees.append(seance["id"])
        else:
            metier.supprimer_l_objet(conn, "seance", seance["id"])
    # La liste est COMPLÈTE pour qui porte les séances, et pour lui seul.
    if porte_les_seances(natures):
        poser_l_ordre(conn, "training_sessions", [*ids_des_seances, *gardees])

    # Les gardées aussi : une ligne retirée a pu y défaire un groupe.
    for session_id in [*ids_des_seances, *gardees]:
        lignes_metier.ranger_les_liens(conn, session_id)
        marquer_modifiee(conn, session_id, uid)

    # Par IDENTITÉ, pas par rang : sans l'entraînement dans la portée, les
    # séances gardent l'ordre de la semaine, qui n'est pas forcément celui de la trame.
    relues = {seance["id"]: seance
              for seance in metier.relire_semaine(conn, program_id, semaine["id"])["sessions"]}
    _exiger_l_egalite(dans_la_portee([relues[str(i)] for i in ids_des_seances], natures), voulues)
    return compte


def _exiger_l_egalite(relues: list[dict[str, Any]], voulues: list[dict[str, Any]]) -> None:
    """⚠️ LÈVE, n'affiche pas : une semaine alignée à moitié est pire qu'une semaine
    pas alignée, et l'exception emporte la transaction entière — trame comprise."""
    if [s["name"] for s in relues] != [s["name"] for s in voulues]:
        raise RuntimeError("alignement : les séances relues ne sont pas celles de la trame")
    for relue, voulue in zip(relues, voulues):
        if len(relue["exercises"]) != len(voulue["exercises"]):
            raise RuntimeError(f"alignement : {relue['name']} n'a pas le nombre de lignes de la trame")
        for rang, (a, b) in enumerate(zip(relue["exercises"], voulue["exercises"])):
            differents = [c for c in _CHAMPS_ECRITS if _vide(a.get(c)) != _vide(b.get(c))]
            if differents:
                raise RuntimeError(
                    f"alignement : {relue['name']}[{rang}] diffère de la trame sur {differents}")

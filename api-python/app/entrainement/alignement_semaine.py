"""Reporter la trame sur la semaine 1 qui existe déjà — EN PLACE, sans la régénérer.

La semaine 1 vaut ce que la trame génère. Quand la trame change après coup, les
lignes existantes sont déplacées, réécrites, créées ou retirées jusqu'à ce que
ce soit de nouveau vrai. Une ligne gardée garde son identité.

⚠️ CHAQUE DOMAINE A SA SEMAINE 1 (`semaine_du_domaine`). Celle du coach est la
semaine 1 du bloc ; celle du kiné, la semaine 1 de SON bloc — posée une fois, à
la semaine qui suit celle que l'athlète a commencée, aux dates et dans les
séances du coach.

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
from app.entrainement.records import TRACE_ARBRE, travail_note_sans_ressenti
from app.entrainement.relecture import marquer_modifiee
from app.entrainement.schemas_training_structure import SessionCreate
from app.entrainement.semaine_suivante import semaine_suivante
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


class SemaineDuDomaine(NamedTuple):
    """La semaine 1 d'un domaine, dans le bloc."""
    rang: int                # son index ; `len(semaines)` quand elle reste à créer
    porte_ses_lignes: bool   # elle tient déjà des lignes du domaine
    suivie: bool             # une semaine plus loin tient déjà des lignes du domaine
    commencee: bool          # l'athlète y a déjà noté quelque chose
    a_demarrer: bool = False  # elle n'est pas encore la semaine 1 d'un bloc du kiné


def porte_une_ligne(semaine: dict[str, Any], natures: frozenset[str]) -> bool:
    return any(seance["exercises"] for seance in dans_la_portee(semaine["sessions"], natures))


#: L'athlète a noté QUELQUE CHOSE sur une ligne de la semaine : un ressenti (la
#: trace), ou des répétitions et une charge sans ressenti. ⚠️ Plus large que la
#: trace seule, et c'est voulu : des répétitions notées sans RPE disent une
#: semaine ouverte, où un kiné qui arrive n'a plus à poser ses lignes.
_COMMENCEE_SQL = text(f"""
    SELECT EXISTS (
      SELECT 1 FROM training_exercises x
        JOIN training_sessions s ON s.id = x.session_id
       WHERE s.week_id = CAST(:w AS uuid)
         AND ({TRACE_ARBRE} OR {travail_note_sans_ressenti("x")}))
""")


def _commencee(conn, semaine: dict[str, Any]) -> bool:
    """L'athlète y a-t-il noté quelque chose — sur la ligne de n'importe qui ?"""
    if any(seance.get("formOfTheDay") for seance in semaine["sessions"]):
        return True
    return bool(conn.execute(_COMMENCEE_SQL, {"w": semaine["id"]}).scalar())


def semaine_du_domaine(conn, semaines: list[dict[str, Any]], natures: frozenset[str],
                       nouveau_bloc: bool = False) -> SemaineDuDomaine:
    """La semaine 1 des `natures` : celle que leur trame génère et que le report retouche.

    ⚠️ LES SEMAINES SONT COMMUNES, LES PROGRAMMATIONS NON. Le coach et le kiné
    génèrent et prolongent chacun leurs lignes ; seules les dates et les séances
    sont partagées.

    Celle du coach est la semaine 1 du BLOC : c'est sa trame qui la date et qui
    en fixe les séances.

    ⚠️ CELLE DU KINÉ EST LA SEMAINE 1 DE SON BLOC, ET ELLE NE BOUGE PLUS. Elle est
    posée une fois (`debut_de_bloc_kine`, que la lecture rend en `kineNumber == 1`).
    Tant que ce bloc du coach n'en porte pas — ou quand le kiné en démarre un
    nouveau (`nouveau_bloc`) —, c'est la semaine qui suit la dernière que
    l'athlète a commencée : un kiné qui arrive quand la semaine 3 est entamée
    commence en semaine 4, jamais dans une semaine que l'athlète a déjà ouverte.

    `semaines` : celles du bloc, avec leurs séances lues."""
    posee = None
    if porte_les_seances(natures):
        posee = 0
    elif not nouveau_bloc:
        posee = next((index for index in range(len(semaines) - 1, -1, -1)
                      if semaines[index].get("kineNumber") == 1), None)
    if posee is not None:
        rang = posee
        commencee = rang < len(semaines) and _commencee(conn, semaines[rang])
    else:
        rang = 0
        for index in range(len(semaines) - 1, -1, -1):
            if _commencee(conn, semaines[index]):
                rang = index + 1
                break
        commencee = False
    porte = rang < len(semaines) and porte_une_ligne(semaines[rang], natures)
    suivie = any(porte_une_ligne(semaine, natures) for semaine in semaines[rang + 1:])
    return SemaineDuDomaine(rang, porte, suivie, commencee, a_demarrer=posee is None)


def generable(cible: SemaineDuDomaine) -> bool:
    """La trame peut-elle POSER les lignes du domaine dans sa semaine 1 (`generate-week`) ?"""
    return not (cible.porte_ses_lignes or cible.suivie or cible.commencee)


def raison_de_ne_pas_aligner(cible: SemaineDuDomaine, semaines: list[dict[str, Any]]) -> str | None:
    """Pourquoi la trame ne peut pas se reporter sur la semaine 1 du domaine — `None` si elle le peut.

    L'aperçu et l'écriture posent la question par cette seule fonction."""
    if cible.rang == len(semaines):
        return ("le bloc n'a pas de semaine 1" if not semaines
                else "toutes les semaines du bloc sont commencées")
    if cible.suivie:
        return "une semaine suivante recopie déjà ces lignes, et non la trame"
    if cible.a_demarrer:
        return "le bloc du kiné n'est pas démarré : sa semaine 1 se génère"
    if not semaines[cible.rang]["sessions"]:
        return "la semaine est vide : elle se génère"
    if cible.commencee:
        return "la semaine 1 porte déjà du réalisé"
    return None


def dans_la_portee(seances: list[dict[str, Any]], natures: frozenset[str]) -> list[dict[str, Any]]:
    """Les mêmes séances, réduites aux lignes des `natures`.

    Le report et son aperçu ne comparent QUE ces lignes : celles de l'autre ne
    sont ni annoncées comme un écart, ni touchées."""
    return [{**seance, "exercises": [ligne for ligne in seance["exercises"]
                                     if (ligne.get("kind") or NATURE_PAR_DEFAUT) in natures]}
            for seance in seances]


def hors_de_la_portee(seances: list[dict[str, Any]], natures: frozenset[str]) -> list[dict[str, Any]]:
    """Les mêmes séances, réduites aux lignes de L'AUTRE — le complément de `dans_la_portee`."""
    return [{**seance, "exercises": [ligne for ligne in seance["exercises"]
                                     if (ligne.get("kind") or NATURE_PAR_DEFAUT) not in natures]}
            for seance in seances]


def semaine_d_accueil(semaines: list[dict[str, Any]], rang: int, base: dict[str, Any],
                      natures: frozenset[str], disques: list[float] | None = None) -> list[dict[str, Any]]:
    """La semaine `rang` telle que L'AUTRE domaine la fait : ses séances, et ses lignes.

    ⚠️ CE QUI VA SE PASSER, PAS CE QUE LA TRAME GÉNÈRE EN SEMAINE 1. Qui ne porte
    pas les séances pose ses lignes dans une semaine que l'autre programme : son
    aperçu la montre avec les lignes que l'autre y a. S'il n'y en a pas encore,
    avec celles qu'il y poserait — sa trame pour la semaine 1 du bloc, son
    « + Semaine » (`semaine_suivante`) depuis la semaine d'avant sinon."""
    existante = semaines[rang] if rang < len(semaines) else None
    reelles = hors_de_la_portee(existante["sessions"], natures) if existante else []
    if any(seance["exercises"] for seance in reelles):
        return reelles
    if rang == 0:
        a_venir = hors_de_la_portee(seances_voulues(base), natures)
    elif any(s["exercises"] for s in hors_de_la_portee(semaines[rang - 1]["sessions"], natures)):
        a_venir = semaine_suivante(
            {"base": base, "weeks": [{**s, "sessions": hors_de_la_portee(s["sessions"], natures)}
                                     for s in semaines[:rang]]}, disques)["sessions"]
    else:
        a_venir = []
    if existante is None:
        # À créer : elle naît avec les séances de l'autre — ou, sans rien de lui,
        # avec celles de la semaine d'avant, vides.
        if a_venir or not semaines:
            return a_venir
        return [{"name": s.get("name"), "exercises": []} for s in semaines[-1]["sessions"]]
    # Elle existe sans ligne de l'autre : SES séances, garnies de ce qu'il y
    # poserait — retrouvées par leur nom, dans l'ordre, comme à l'écriture.
    libres = list(a_venir)
    accueil = []
    for seance in reelles:
        trouvee = next((s for s in libres if s.get("name") == seance.get("name")), None)
        if trouvee is not None:
            libres.remove(trouvee)
        accueil.append({**seance, "exercises": trouvee["exercises"] if trouvee is not None else []})
    return accueil


def apercu_dans_la_semaine(base: dict[str, Any], accueil: list[dict[str, Any]],
                           actuelles: list[dict[str, Any]] | None, natures: frozenset[str],
                           *, reportee: bool) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Pour qui ne porte pas les séances : les séances de l'aperçu, et leur écart
    dans la forme du contrat (`EcartDeSemaine`).

    `accueil` : la semaine qui reçoit ses lignes (`semaine_d_accueil`). `actuelles` :
    ses lignes qui y sont déjà, séance pour séance — `None` si elle reste à créer.
    `reportee` : l'écart est celui que le report écrirait ; sinon, aucune marque.

    Chaque séance se lit comme elle sera : SES lignes d'après sa trame, en tête,
    puis celles de l'autre. Une séance que sa trame ne connaît pas garde les
    lignes qu'il y a ; une ligne que sa trame pose dans une séance que la semaine
    n'a pas n'y figure pas — elle attend le coach, comme à l'écriture (`_report`)."""
    libres = dans_la_portee(seances_voulues(base), natures)
    voulue_de: dict[int, dict[str, Any]] = {}
    for rang, seance in enumerate(accueil):
        trouvee = next((v for v in libres if v.get("name") == seance.get("name")), None)
        if trouvee is not None:
            libres.remove(trouvee)
            voulue_de[rang] = trouvee
    brut = ecart([actuelles[rang] for rang in voulue_de], list(voulue_de.values())) \
        if reportee and actuelles is not None else None
    marque_de = dict(zip(voulue_de, brut["sessions"])) if brut else {}

    seances, ecarts = [], []
    for rang, seance in enumerate(accueil):
        if rang in voulue_de:
            siennes = voulue_de[rang]["exercises"]
        else:
            siennes = actuelles[rang]["exercises"] if actuelles is not None else []
        marque = marque_de.get(rang)
        seances.append({"name": seance.get("name"), "sessionDate": "",
                        "exercises": [*siennes, *seance["exercises"]]})
        ecarts.append({
            "added": False,
            "lines": [*(marque["lines"] if marque else [dict(_SANS_MARQUE) for _ in siennes]),
                      *[dict(_SANS_MARQUE) for _ in seance["exercises"]]],
            "removed": marque["removed"] if marque else [],
        })
    return seances, {"sessions": ecarts, "removedSessions": [],
                     "changed": bool(brut and brut["changed"])}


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

    `sur_la_semaine_1` : `reference` est la semaine 1 réelle du domaine, et
    l'écart est celui que le report écrirait (`_report`). Sinon, deux trames se
    comparent.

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
    """Rend la semaine 1 du domaine (`semaine_du_domaine`) égale à ce que la trame
    ENREGISTRÉE génère — sur les lignes des `natures` — et le compte de ses gestes.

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
    cible = semaine_du_domaine(conn, bloc["weeks"], natures)
    raison = raison_de_ne_pas_aligner(cible, bloc["weeks"])
    if raison is not None:
        raise ErreurMetier("semaine_non_alignable", status.HTTP_409_CONFLICT, raison)
    semaine = bloc["weeks"][cible.rang]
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
    if "rehab" in natures:
        metier.couvrir_par_un_bloc_kine(conn, semaine["id"])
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


def poser_ses_lignes(conn, semaine: dict[str, Any], seances: list[dict[str, Any]],
                     natures: frozenset[str], uid: str) -> None:
    """Ajoute les lignes de `seances` dans la `semaine` qui existe déjà — celle que
    l'autre a créée le premier.

    Une séance se retrouve par son NOM, dans l'ordre de la semaine, comme au
    report. Sans l'entraînement dans la portée, aucune séance ne naît : une ligne
    dont la séance n'existe pas attend le coach."""
    libres = list(semaine["sessions"])
    for seance in seances:
        lignes = [ligne for ligne in seance["exercises"] if (ligne.get("name") or "").strip()]
        if not lignes:
            continue
        trouvee = next((s for s in libres if s.get("name") == seance.get("name")), None)
        if trouvee is not None:
            libres.remove(trouvee)
            session_id, existantes = trouvee["id"], [ligne["id"] for ligne in trouvee["exercises"]]
        elif porte_les_seances(natures):
            session_id, existantes = metier.ajouter_une_seance(
                conn, semaine["id"], SessionCreate(name=seance.get("name") or "Séance")), []
        else:
            continue
        normaliser_groupes(lignes)
        nouvelles = [inserer_ligne(conn, "training_exercises", "session_id", session_id, 1000 + rang, ligne)
                     for rang, ligne in enumerate(lignes)]
        poser_l_ordre(conn, "training_exercises", [*existantes, *[i for i in nouvelles if i]])
        lignes_metier.ranger_les_natures(conn, session_id)
        lignes_metier.ranger_les_liens(conn, session_id)
        marquer_modifiee(conn, session_id, uid)

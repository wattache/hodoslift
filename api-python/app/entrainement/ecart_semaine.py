"""L'écart entre deux semaines : ce qu'une trame retouchée change à la semaine qui existe.

Calcul PUR, sans base de données. Il apparie chaque ligne voulue à une ligne
existante, puis dit ce qui les distingue.

⚠️ UN SEUL APPARIEMENT : la grille de l'aperçu (`ecart`) et l'écriture
(`alignement_semaine.py`) partent de `apparier`. Ce que l'écran annonce est donc
ce qui sera écrit.
"""

from __future__ import annotations

from typing import Any, NamedTuple

from app.entrainement.prescription import CHAMPS_COPIES
from app.entrainement.semaine_suivante import _cle_variantes

#: Ce qui fait qu'une ligne existante n'est plus celle que la trame génère.
#:
#: ⚠️ `groupId` N'Y EST PAS : c'est une étiquette refabriquée à chaque génération
#: (`biset-gen-J1-7-8`), qui change dès qu'une ligne bouge au-dessus du groupe.
#: Le groupe se compare par ses MEMBRES (`_groupes`), et se rapporte sous ce nom.
CHAMPS_COMPARES: tuple[str, ...] = (*CHAMPS_COPIES, "tier", "groupKind", "unbroken")


class Appariee(NamedTuple):
    """Une ligne voulue, et la ligne existante qui la devient."""

    voulue: dict[str, Any]
    actuelle: dict[str, Any] | None   # `None` : la ligne est à créer
    venue_de: str | None              # la séance qu'elle quitte, si elle en change
    champs: tuple[str, ...]           # les champs dont la valeur diffère


class SeanceAppariee(NamedTuple):
    voulue: dict[str, Any]
    actuelle: dict[str, Any] | None   # `None` : la séance est à créer
    lignes: list[Appariee]


class Appariement(NamedTuple):
    seances: list[SeanceAppariee]
    #: (séance d'origine, rang dans cette séance, ligne) — les lignes que plus rien ne veut.
    en_trop: list[tuple[dict[str, Any], int, dict[str, Any]]]
    seances_en_trop: list[dict[str, Any]]


def cle(ligne: dict[str, Any]) -> tuple:
    """Ce qui désigne une ligne d'une semaine à l'autre : le mouvement, ses variantes, son tier.

    ⚠️ Pas les séries ni la charge : ce sont elles qu'on retouche, et une ligne
    retouchée doit rester LA MÊME ligne, avec son identité."""
    return (ligne.get("name"), _cle_variantes(ligne.get("variant")), ligne.get("tier"))


def _vide(valeur: Any) -> Any:
    """`''`, `[]` et `None` disent la même absence (FRE-137)."""
    return None if valeur in ("", [], None) else valeur


def _groupes(seance: dict[str, Any]) -> list[tuple]:
    """Pour chaque ligne de la séance, les clés des membres de son groupe — `()` hors groupe."""
    lignes = seance.get("exercises") or []
    membres: dict[str, list[tuple]] = {}
    for ligne in lignes:
        gid = (ligne.get("groupId") or "").strip()
        if gid:
            membres.setdefault(gid, []).append(cle(ligne))
    return [tuple(membres.get((ligne.get("groupId") or "").strip(), ())) for ligne in lignes]


def _champs_differents(voulue: dict, groupe_voulu: tuple, actuelle: dict, groupe_actuel: tuple) -> tuple[str, ...]:
    differents = [c for c in CHAMPS_COMPARES if _vide(voulue.get(c)) != _vide(actuelle.get(c))]
    if groupe_voulu != groupe_actuel:
        differents.append("groupId")
    return tuple(differents)


def apparier(actuelles: list[dict[str, Any]], voulues: list[dict[str, Any]]) -> Appariement:
    """Donne à chaque ligne voulue la ligne existante qui lui ressemble le plus.

    Les séances se retrouvent par leur NOM. Les lignes, en quatre passes, de la
    plus sûre à la plus large : identique dans la même séance, même clé dans la
    même séance, identique ailleurs, même clé ailleurs.

    ⚠️ L'ordre des passes porte le sens de l'écart. Sans la passe « identique »,
    retirer la première de deux lignes de même clé (deux PULL UP FREE) ferait
    réécrire la première en la seconde et supprimer la seconde. Sans la priorité
    à la même séance, ajouter mardi un exercice déjà présent vendredi le dirait
    « venu du vendredi » et recréerait celui du vendredi.
    """
    # Chaque séance voulue prend la première séance existante de même nom, encore libre.
    seances_libres = list(actuelles)
    seance_de: list[dict[str, Any] | None] = []
    for voulue in voulues:
        trouvee = next((s for s in seances_libres if s.get("name") == voulue.get("name")), None)
        if trouvee is not None:
            seances_libres.remove(trouvee)
        seance_de.append(trouvee)

    # (séance, rang, ligne, groupe) de tout ce qui existe et n'est pas encore pris.
    libres = [(seance, rang, ligne, groupe)
              for seance in actuelles
              for rang, (ligne, groupe) in enumerate(zip(seance.get("exercises") or [], _groupes(seance)))]
    groupes_voulus = [_groupes(seance) for seance in voulues]
    trouvees: dict[tuple[int, int], tuple] = {}

    def passe(meme_seance: bool, identique: bool) -> None:
        for i, seance_voulue in enumerate(voulues):
            for j, voulue in enumerate(seance_voulue.get("exercises") or []):
                if (i, j) in trouvees:
                    continue
                for candidate in libres:
                    seance, _, actuelle, groupe = candidate
                    if cle(actuelle) != cle(voulue):
                        continue
                    if meme_seance and seance is not seance_de[i]:
                        continue
                    if identique and _champs_differents(voulue, groupes_voulus[i][j], actuelle, groupe):
                        continue
                    libres.remove(candidate)
                    trouvees[(i, j)] = candidate
                    break

    passe(meme_seance=True, identique=True)
    passe(meme_seance=True, identique=False)
    passe(meme_seance=False, identique=True)
    passe(meme_seance=False, identique=False)

    seances = []
    for i, seance_voulue in enumerate(voulues):
        lignes = []
        for j, voulue in enumerate(seance_voulue.get("exercises") or []):
            if (i, j) not in trouvees:
                lignes.append(Appariee(voulue, None, None, ()))
                continue
            seance, _, actuelle, groupe = trouvees[(i, j)]
            lignes.append(Appariee(
                voulue, actuelle,
                None if seance is seance_de[i] else seance.get("name"),
                _champs_differents(voulue, groupes_voulus[i][j], actuelle, groupe)))
        seances.append(SeanceAppariee(seance_voulue, seance_de[i], lignes))
    return Appariement(seances, [(s, rang, ligne) for s, rang, ligne, _ in libres], seances_libres)


def _lisible(valeur: Any) -> str | None:
    """Une valeur de champ telle qu'un résumé l'écrit ; `None` quand il n'y a rien."""
    if _vide(valeur) is None:
        return None
    if isinstance(valeur, list):
        return " + ".join(str(v) for v in valeur)
    if isinstance(valeur, bool):
        return "true" if valeur else "false"
    return str(valeur)


def _changement(champ: str, ligne: Appariee) -> dict[str, Any]:
    """Un champ qui diffère, avec sa valeur d'avant et celle d'après.

    ⚠️ `groupId` n'a pas de valeur à montrer : c'est l'appartenance à un groupe qui
    change, et l'étiquette refabriquée ne dit rien au coach."""
    if champ == "groupId":
        return {"field": champ, "before": None, "after": None}
    return {"field": champ, "before": _lisible(ligne.actuelle.get(champ)),
            "after": _lisible(ligne.voulue.get(champ))}


def ecart(actuelles: list[dict[str, Any]], voulues: list[dict[str, Any]]) -> dict[str, Any]:
    """Rend l'écart dans la forme du contrat : une entrée par ligne voulue, alignée
    sur les séances voulues, puis ce qui disparaît.

    `changed` est faux quand la semaine existante est déjà celle qu'on veut."""
    appariement = apparier(actuelles, voulues)
    seances = []
    for seance in appariement.seances:
        seances.append({
            "added": seance.actuelle is None,
            "lines": [{"added": l.actuelle is None, "movedFrom": l.venue_de, "fields": list(l.champs),
                       "changes": [_changement(c, l) for c in l.champs]}
                      for l in seance.lignes],
            # Les lignes retirées de CETTE séance, à leur rang d'origine.
            "removed": [{"at": rang, "line": ligne} for origine, rang, ligne in appariement.en_trop
                        if seance.actuelle is not None and origine is seance.actuelle],
        })
    disparues = [{"name": s.get("name"),
                  "removed": [{"at": rang, "line": ligne} for origine, rang, ligne in appariement.en_trop
                              if origine is s]}
                 for s in appariement.seances_en_trop]
    change = bool(appariement.en_trop or appariement.seances_en_trop) or any(
        s["added"] or any(l["added"] or l["movedFrom"] or l["fields"] for l in s["lines"])
        for s in seances)
    # ⚠️ L'ORDRE compte aussi : deux lignes interverties sans autre retouche font
    # une semaine différente, que rien ci-dessus ne voit.
    if not change:
        change = any(
            [l.actuelle["id"] for l in s.lignes] != [x["id"] for x in (s.actuelle.get("exercises") or [])]
            for s in appariement.seances) or [s.actuelle["id"] for s in appariement.seances] != [s["id"] for s in actuelles]
    return {"sessions": seances, "removedSessions": disparues, "changed": change}

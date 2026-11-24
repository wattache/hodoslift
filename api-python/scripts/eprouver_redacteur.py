"""Éprouve le rédacteur contre le VRAI modèle : des descriptions de coach, et la trame attendue.

    uv run python -m scripts.eprouver_redacteur                      # le modèle réglé
    uv run python -m scripts.eprouver_redacteur --modele claude-sonnet-5-5
    uv run python -m scripts.eprouver_redacteur --cas repos       # un cas, ou un échange
    uv run python -m scripts.eprouver_redacteur --profil             # identifiants de `ant auth login`

⚠️ CHAQUE PASSE APPELLE L'API ANTHROPIC, donc coûte de l'argent (quelques
centimes). Ce script n'est pas dans `make test` : les tests remplacent le modèle
par un faux, et ne disent rien de ce qu'il comprend. C'est ici que se décide si
le modèle réglé suffit.

Il prend les réglages de brokkr (fédération ou `ANTHROPIC_API_KEY`), n'ouvre aucune base
et n'envoie que la trame de `tests/cas_du_23_novembre.py`.
"""

from __future__ import annotations

import argparse
import copy
import sys
import unicodedata
from typing import Any

from app.entrainement import redacteur
from app.entrainement.ecart_semaine import ecart
from app.entrainement.generation_semaine import generer_semaine
from app.entrainement.operations_de_trame import Brouillon
from app.socle.config import settings
from tests.cas_du_23_novembre import GESTES, base_avant

#: La bibliothèque vue par le modèle. SCAPULAR FLY n'y est PAS : c'est le cas de
#: l'exercice inconnu, qu'il doit garder sous ce nom et laisser au coach.
VOCABULAIRE = {
    "exercices": ["BACK EXTENSION", "BENCH PRESS", "CABLE ILIAC ROW", "CURL", "DEADLIFT", "DIPS", "FACE PULL",
                  "HIP ADDUCTION", "HIPTHRUST", "HORIZONTAL ROW", "LEG CURL", "MUSCLE UP", "PECTORAL FLY",
                  "PULL UP", "PULLOVER", "PUSH UPS", "REAR DELT FLY", "SHOULDER PRESS", "SHRUG", "SQUAT",
                  "TRICEPS EXTENSION"],
    "variantes": ["BARBELL", "CABLE", "COMP", "DEFICIT", "FREE", "FRONT WEIGHT", "LOCK", "NO DIPS", "ORIENTAL",
                  "PRONATION", "ROMANIAN", "UNILATERAL", "WEIGHTED"],
    "tempos": ["1CT PAUSE", "222", "300", "3003", "3203", "DS"],
    "formats": ["AMRAP", "CLUSTER", "EMOM"],
}

#: (nom, ce que le coach écrit, les gestes qui donnent la trame attendue).
CAS: list[tuple[str, str, list[tuple[str, dict[str, Any]]]]] = [
    ("23-novembre",
     "Rotation des dips : le tier 1 (4×8) passe au lundi, le tier 2 (3×5 tempo 222) au jeudi, le tier 3 "
     "(3×10) au vendredi. Dans les séances, les dips passent avant les tractions. J'enlève le squat comp du "
     "mardi. Lundi : cable iliac row à 1'30 de repos, j'enlève le pectoral fly, et les push ups restent "
     "seuls, à 3×8 avec 2' de repos. Mardi, avant le hipthrust et dans cet ordre : pullover 3×8 tempo 3203, "
     "scapular fly 3×10, horizontal row 3×8-10 tempo 3003 avec la consigne « Coudes écartés, scap "
     "engagées », shrug oriental 3×10. Vendredi : hip adduction et le bi-set de back extension à 1'30 de "
     "repos, puis en fin de séance scapular fly 3×10 et horizontal row 3×8-10 tempo 3003, même consigne.",
     GESTES),
    ("repos",
     "Passe tous les accessoires du lundi à 2 minutes de repos.",
     [("modifier_ligne", {"etiquette": e, "champs": {"rest": "120"}}) for e in ("A7", "A8", "A10")]),
    ("retrait",
     "Supprime le leg curl du mardi et passe le hipthrust à 4 séries.",
     [("retirer_ligne", {"etiquette": "A1"}),
      ("modifier_ligne", {"etiquette": "A0", "champs": {"sets": "4"}})]),
    ("rien-d-invente",
     "Ajoute du face pull le vendredi, en dernier, 3×15.",
     [("ajouter_accessoire", {"jour": "J5", "nom": "FACE PULL", "champs": {"sets": "3", "reps": "15"}})]),
    # Un principal demandé un jour où la grille ne le place pas : le placer EST le geste.
    # ⚠️ Le mot du coach dit le tier : le bench 3×8 qui existe déjà est de tier 1,
    # et ce n'est pas lui qu'il demande.
    ("secondaire",
     "bench mardi en secondaire 3x8 a 60kg",
     [("placer_mouvement", {"mouvement": "BENCH PRESS", "jour": "J2", "tier": 2}),
      ("ajouter_principe", {"mouvement": "BENCH PRESS", "tier": 2,
                            "champs": {"sets": "3", "reps": "8", "weight": "60"}})]),
    # Sans tier dit, un principal reste un principe — au premier tier libre (le
    # squat tient déjà les tiers 1 et 2) — et ne devient pas un accessoire.
    ("tier-non-dit",
     "Lundi je veux du squat, 3×10.",
     [("placer_mouvement", {"mouvement": "SQUAT", "jour": "J1", "tier": 3}),
      ("ajouter_principe", {"mouvement": "SQUAT", "tier": 3, "champs": {"sets": "3", "reps": "10"}})]),
]


#: (nom, les tours : ce que le coach écrit, et les gestes que CE tour ajoute).
#: Chaque tour repart de la trame que le précédent a proposée, avec ce qui s'est dit.
ECHANGES: list[tuple[str, list[tuple[str, list[tuple[str, dict[str, Any]]]]]]] = [
    # Le coach corrige : « plutôt » parle de la ligne du tour d'avant, qui ne se rejoue pas.
    ("correction", [
        ("Ajoute du face pull le vendredi, en dernier, 3×15.",
         [("ajouter_accessoire", {"jour": "J5", "nom": "FACE PULL", "champs": {"sets": "3", "reps": "15"}})]),
        ("plutôt 4 séries, et 90 secondes de repos",
         [("modifier_ligne", {"etiquette": "A11", "champs": {"sets": "4", "rest": "90"}})]),
    ]),
    # Les dips tiennent déjà les trois tiers : le rédacteur demande, le coach répond d'un mot.
    ("reponse", [
        ("Ajoute des dips le mercredi, 3×6.", []),
        ("en secondaire",
         [("placer_mouvement", {"mouvement": "DIPS", "jour": "J3", "tier": 2}),
          ("ajouter_principe", {"mouvement": "DIPS", "tier": 2, "champs": {"sets": "3", "reps": "6"}})]),
    ]),
]


def _sans_forme(texte: Any) -> str:
    """Une consigne comparée sans casse, accents ni ponctuation : le modèle la recopie à sa façon."""
    brut = unicodedata.normalize("NFD", str(texte or ""))
    return "".join(c for c in brut if c.isalnum() or c == " ").upper().strip()


def _attendue(gestes: list[tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    brouillon = Brouillon(base_avant())
    for operation, arguments in gestes:
        getattr(brouillon, operation)(**copy.deepcopy(arguments))
    return brouillon.base


def _seances(base: dict[str, Any]) -> list[dict[str, Any]]:
    """Les séances générées, avec les identités que l'écart exige d'une semaine de référence."""
    seances = copy.deepcopy(generer_semaine(base)["sessions"])
    for i, seance in enumerate(seances):
        seance["id"] = f"s{i}"
        for j, ligne in enumerate(seance["exercises"]):
            ligne["id"] = f"l{i}-{j}"
            ligne["coachNote"] = _sans_forme(ligne.get("coachNote")) or None
    return seances


def _ecarts(attendue: dict[str, Any], proposee: dict[str, Any]) -> list[str]:
    rendu = ecart(_seances(attendue), _seances(proposee))
    dits = []
    for seance, voulue in zip(rendu["sessions"], _seances(proposee)):
        for marque, ligne in zip(seance["lines"], voulue["exercises"]):
            if marque["added"] or marque["movedFrom"] or marque["fields"]:
                quoi = "en trop" if marque["added"] else f"venue de {marque['movedFrom']}" if marque["movedFrom"] else ""
                dits.append(f"  {voulue['name']} · {ligne['name']} : {quoi} {marque['fields'] or ''}".rstrip())
        dits += [f"  {voulue['name']} · {r['line']['name']} : manque" for r in seance["removed"]]
    dits += [f"  séance {s['name']} : manque" for s in rendu["removedSessions"]]
    if not dits and rendu["changed"]:
        dits.append("  l'ordre des lignes diffère")
    return dits


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--modele", default=settings.redacteur_modele)
    parser.add_argument("--cas", help="ne jouer que ce cas")
    parser.add_argument("--profil", action="store_true",
                        help="sans ANTHROPIC_API_KEY : passer par le profil de la CLI `ant` (`ant auth login`)")
    args = parser.parse_args()
    if args.profil:
        settings.redacteur_par_la_cli = True
    if not redacteur.configure():
        print("Ni clé ni fédération réglée : rien à éprouver (ou --profil, après `ant auth login`).",
              file=sys.stderr)
        return 2
    settings.redacteur_modele = args.modele

    # Les jetons consommés, relevés sur chaque tour sans toucher à la boucle.
    jetons = {"lus": 0, "du_cache": 0, "ecrits": 0}
    demander = redacteur._demander

    def compter(systeme, messages):
        reponse = demander(systeme, messages)
        jetons["lus"] += reponse.usage.input_tokens
        jetons["du_cache"] += reponse.usage.cache_read_input_tokens or 0
        jetons["ecrits"] += reponse.usage.output_tokens
        return reponse

    redacteur._demander = compter

    rouges = 0
    echanges = [(nom, tours) for nom, tours in ECHANGES]
    for nom, tours in [(nom, [(texte, gestes)]) for nom, texte, gestes in CAS] + echanges:
        if args.cas and args.cas != nom:
            continue
        base, precedents, joues = base_avant(), [], []
        for rang, (texte, gestes) in enumerate(tours, start=1):
            titre = nom if len(tours) == 1 else f"{nom} (tour {rang})"
            joues += gestes
            try:
                rendu = redacteur.proposer(base, texte, VOCABULAIRE, precedents)
            except Exception as defaut:  # noqa: BLE001 — le compte rendu doit couvrir tous les cas
                rouges += 1
                print(f"ROUGE {titre} — {type(defaut).__name__} : {getattr(defaut, 'detail', defaut)}")
                break
            ecarts = _ecarts(_attendue(joues), rendu["base"])
            rouges += bool(ecarts)
            print(f"{'ROUGE' if ecarts else 'VERT '} {titre} — {rendu['operations']} gestes"
                  + (f", inconnus : {[m['name'] for m in rendu['unknownMovements']]}"
                     if rendu["unknownMovements"] else ""))
            for remarque in rendu["remarks"]:
                print(f"  remarque : {remarque}")
            print("\n".join(ecarts), end="\n" if ecarts else "")
            # Le tour suivant reçoit ce que le front renverrait : la proposition, et l'échange.
            base = redacteur.base_au_contrat(rendu["base"])
            precedents = [*precedents, {"text": texte, "remarks": rendu["remarks"]}]
    print(f"\n{args.modele} — {jetons['lus']} jetons lus (dont {jetons['du_cache']} du cache), "
          f"{jetons['ecrits']} écrits.")
    return 1 if rouges else 0


if __name__ == "__main__":
    sys.exit(main())

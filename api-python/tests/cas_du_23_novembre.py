"""Le cas réel qui a fait naître l'écart, l'alignement et les opérations de trame.

Une trame de 18 principes et 11 accessoires sur quatre jours, et la retouche qu'un
coach en a décrite : rotation des DIPS, SQUAT COMP retiré, quatre accessoires
ajoutés le mardi, deux le vendredi, des repos raccourcis, un bi-set défait.

`base_avant()` et `base_apres()` rendent des dictionnaires NEUFS à chaque appel.
"""

from __future__ import annotations

import copy
from typing import Any

from app.entrainement.generation_semaine import generer_semaine
from app.entrainement.prescription import BOOLEENS, CHAMPS_COPIES


def ligne(nom: str, variantes: tuple[str, ...] = (), **champs: Any) -> dict[str, Any]:
    """Une ligne de trame complète : tous les champs de prescription, vides sauf ceux nommés."""
    complete: dict[str, Any] = {c: (False if c in BOOLEENS else None) for c in CHAMPS_COPIES}
    complete.update(name=nom, variant=list(variantes), **champs)
    return complete


def _kg(series: str, reps: str, charge: str, pas: str, **champs: Any) -> dict[str, Any]:
    return dict(sets=series, reps=reps, weight=charge, increment=pas, incrementUnit="kg", **champs)


def _rpe(series: str, reps: str, rpe: str, **champs: Any) -> dict[str, Any]:
    return dict(sets=series, reps=reps, aimedRPE=rpe, increment="0.5", incrementUnit="rpe", **champs)


def base_avant() -> dict[str, Any]:
    principes = [
        ligne("MUSCLE UP", tier=1, **_kg("4", "4", "1.25", "1.25")),
        ligne("PULL UP", ("FREE",), tier=1, **_kg("1", "7", "20", "2.5")),
        ligne("PULL UP", ("FREE",), tier=1, **_kg("1", "6", "25", "3.75")),
        ligne("PULL UP", ("COMP",), tier=1, **_kg("1", "5", "30", "5")),
        ligne("PULL UP", tier=1, **_kg("2", "8", "25", "2.5")),
        ligne("PULL UP", tier=2, **_kg("3", "6", "23.75", "3.75", tempo="DS")),
        ligne("PULL UP", ("LOCK",), tier=2, **_kg("2", "8", "0", "5", tempo="1CT PAUSE")),
        ligne("DIPS", tier=1, **_kg("4", "8", "35", "5")),
        ligne("SQUAT", ("COMP",), tier=1, **_kg("3", "5", "135", "5")),
        ligne("SQUAT", ("FRONT WEIGHT",), tier=2, **_rpe("3", "8", "6.5")),
        ligne("BENCH PRESS", tier=1, **_kg("3", "8", "65", "5", tempo="1CT PAUSE")),
        ligne("MUSCLE UP", ("NO DIPS",), tier=2, **_kg("10", "1", "2.5", "1.25", format="EMOM", clusterMode="60")),
        ligne("DIPS", tier=2, **_kg("3", "5", "25", "5", tempo="222")),
        ligne("DEADLIFT", tier=1, **_kg("2", "3", "110", "5", repsUnit="count")),
        ligne("DEADLIFT", tier=1, **_kg("1", "4", "130", "5", repsUnit="count")),
        ligne("DEADLIFT", tier=1, **_kg("1", "5", "145", "7.5", repsUnit="count")),
        ligne("DEADLIFT", ("ROMANIAN", "DEFICIT"), tier=2, **_rpe("3", "8/10", "6.5", repsUnit="count")),
        ligne("DIPS", tier=3, **_kg("3", "10", "15", "5", repsUnit="count")),
    ]
    accessoires = [
        ligne("HIPTHRUST", day="J2", **_rpe("3", "8", "6.5", tempo="1CT PAUSE", coachNote="PIED LOIN FOCUS ISCHIO")),
        ligne("LEG CURL", ("UNILATERAL",), day="J2", **_rpe("3", "15", "6.5", rest="150")),
        ligne("SHOULDER PRESS", day="J4", **_rpe("3", "10/12", "6.5", tempo="300", rest="210")),
        ligne("CURL", ("PRONATION", "BARBELL"), day="J4", **_rpe("3", "16/18", "7", rest="150")),
        ligne("HIP ADDUCTION", day="J5", **_rpe("3", "10/12", "6", rest="180")),
        ligne("BACK EXTENSION", day="J5", groupId="g-dos", groupKind="biset", unbroken=True,
              **_rpe("3", "20", "7", repsUnit="sec", rest="150")),
        ligne("BACK EXTENSION", day="J5", groupId="g-dos", groupKind="biset",
              **_rpe("3", "10", "7", repsUnit="count", rest="150")),
        ligne("CABLE ILIAC ROW", day="J1", **_rpe("3", "10/12", "6.5", tempo="1CT PAUSE", rest="150")),
        ligne("PECTORAL FLY", day="J1", groupId="g-pecs", groupKind="biset",
              **_rpe("3", "12/15", "6", tempo="1CT PAUSE", rest="210")),
        ligne("PUSH UPS", ("WEIGHTED", "DEFICIT"), day="J1", groupId="g-pecs", groupKind="biset",
              **_rpe("3", "10/12", "6.5", tempo="DS", rest="210")),
        ligne("TRICEPS EXTENSION", ("CABLE", "UNILATERAL"), day="J1", **_rpe("3", "12/14", "7", rest="120")),
    ]
    return {
        "daySplit": [
            {"day": "J1", "tiers": {"DIPS": 3, "PULL UP": 1, "MUSCLE UP": 1}},
            {"day": "J2", "tiers": {"SQUAT": 1, "DEADLIFT": 1}},
            {"day": "J3", "tiers": {}},
            {"day": "J4", "tiers": {"DIPS": 1, "PULL UP": 2, "MUSCLE UP": 2, "BENCH PRESS": 1}},
            {"day": "J5", "tiers": {"DIPS": 2, "SQUAT": 2, "DEADLIFT": 2}},
            {"day": "J6", "tiers": {}},
            {"day": "J7", "tiers": {}},
        ],
        "selectedPrincipaux": ["MUSCLE UP", "PULL UP", "DIPS", "SQUAT", "BENCH PRESS", "DEADLIFT"],
        "granularity": {},
        "s1StartDate": "2026-11-23",
        "s1EndDate": "2026-11-29",
        "principles": principes,
        "accessories": accessoires,
    }


def base_apres() -> dict[str, Any]:
    """La trame après la retouche — écrite à la main, sans passer par le code éprouvé."""
    base = base_avant()
    tiers = {jour["day"]: jour["tiers"] for jour in base["daySplit"]}
    tiers["J1"]["DIPS"], tiers["J4"]["DIPS"], tiers["J5"]["DIPS"] = 1, 2, 3
    del tiers["J2"]["SQUAT"]
    base["selectedPrincipaux"] = ["MUSCLE UP", "DIPS", "PULL UP", "SQUAT", "BENCH PRESS", "DEADLIFT"]
    base["principles"] = [p for p in base["principles"]
                          if not (p["name"] == "SQUAT" and p["variant"] == ["COMP"])]

    par_jour: dict[str, list[dict]] = {}
    for accessoire in base["accessories"]:
        par_jour.setdefault(accessoire["day"], []).append(accessoire)
    iliac, _, pompes, triceps = par_jour["J1"]
    iliac["rest"] = "90"
    pompes.update(reps="8", rest="120", groupId=None, groupKind=None)
    par_jour["J1"] = [iliac, pompes, triceps]
    rowing = dict(sets="3", reps="8-10", tempo="3003", coachNote="Coudes écartés, scap engagées")
    par_jour["J2"] = [
        ligne("PULLOVER", day="J2", sets="3", reps="8", tempo="3203"),
        ligne("SCAPULAR FLY", day="J2", sets="3", reps="10"),
        ligne("HORIZONTAL ROW", day="J2", **rowing),
        ligne("SHRUG", ("ORIENTAL",), day="J2", sets="3", reps="10"),
        *par_jour["J2"],
    ]
    for accessoire in par_jour["J5"]:
        accessoire["rest"] = "90"
    par_jour["J5"] += [
        ligne("SCAPULAR FLY", day="J5", sets="3", reps="10"),
        ligne("HORIZONTAL ROW", day="J5", **rowing),
    ]
    base["accessories"] = [a for jour in ("J2", "J4", "J5", "J1") for a in par_jour[jour]]
    return base


def semaine_existante(base: dict[str, Any]) -> list[dict[str, Any]]:
    """Les séances que cette trame a générées, avec les identités qu'une lecture leur donne."""
    seances = copy.deepcopy(generer_semaine(base)["sessions"])
    for i, seance in enumerate(seances):
        seance["id"] = f"seance-{i}"
        for j, exercice in enumerate(seance["exercises"]):
            exercice["id"] = f"ligne-{i}-{j}"
    return seances


_ROWING = {"sets": "3", "reps": "8-10", "tempo": "3003", "coachNote": "Coudes écartés, scap engagées"}

#: La retouche, geste par geste, telle qu'un coach la décrit : (opération, arguments).
#: Les étiquettes sont celles de `base_avant()` — `P8` est SQUAT COMP, `A8` PECTORAL FLY.
GESTES: list[tuple[str, dict[str, Any]]] = [
    ("placer_mouvement", {"mouvement": "DIPS", "jour": "J1", "tier": 1}),
    ("placer_mouvement", {"mouvement": "DIPS", "jour": "J4", "tier": 2}),
    ("placer_mouvement", {"mouvement": "DIPS", "jour": "J5", "tier": 3}),
    ("placer_mouvement", {"mouvement": "SQUAT", "jour": "J2", "tier": 0}),
    ("ordonner_mouvements", {"ordre": ["MUSCLE UP", "DIPS", "PULL UP", "SQUAT", "BENCH PRESS", "DEADLIFT"]}),
    ("retirer_ligne", {"etiquette": "P8"}),
    ("modifier_ligne", {"etiquette": "A7", "champs": {"rest": "90"}}),
    ("retirer_ligne", {"etiquette": "A8"}),
    ("modifier_ligne", {"etiquette": "A9", "champs": {"reps": "8", "rest": "120"}}),
    ("ajouter_accessoire", {"jour": "J2", "nom": "PULLOVER", "avant": "A0",
                            "champs": {"sets": "3", "reps": "8", "tempo": "3203"}}),
    ("ajouter_accessoire", {"jour": "J2", "nom": "SCAPULAR FLY", "avant": "A0",
                            "champs": {"sets": "3", "reps": "10"}}),
    ("ajouter_accessoire", {"jour": "J2", "nom": "HORIZONTAL ROW", "avant": "A0", "champs": _ROWING}),
    ("ajouter_accessoire", {"jour": "J2", "nom": "SHRUG", "avant": "A0",
                            "champs": {"sets": "3", "reps": "10", "variant": ["ORIENTAL"]}}),
    ("modifier_ligne", {"etiquette": "A4", "champs": {"rest": "90"}}),
    # BACK EXTENSION : le repos appartient au bi-set, le second membre suit.
    ("modifier_ligne", {"etiquette": "A5", "champs": {"rest": "90"}}),
    ("ajouter_accessoire", {"jour": "J5", "nom": "SCAPULAR FLY", "champs": {"sets": "3", "reps": "10"}}),
    ("ajouter_accessoire", {"jour": "J5", "nom": "HORIZONTAL ROW", "champs": _ROWING}),
]


def trame_complete(base: dict[str, Any]) -> dict[str, Any]:
    """La trame avec, sur chaque accessoire, les champs de groupe qu'une ligne hors groupe tait."""
    base = copy.deepcopy(base)
    for accessoire in base["accessories"]:
        for champ, defaut in (("groupId", None), ("groupKind", None), ("unbroken", False)):
            accessoire.setdefault(champ, defaut)
    return base

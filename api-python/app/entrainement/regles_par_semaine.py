"""Les règles par semaine d'un principe de BASE (FRE-272) : ses séries, ou sa charge
en pourcentage de la semaine d'avant, une semaine donnée.

La règle vit dans la TRAME et se relit à chaque génération, comme l'incrément
(FRE-150) : elle ne se copie jamais sur les lignes de semaine.

⚠️ Le front projette les mêmes semaines dans l'éditeur (`lib/regles-par-semaine.ts`).
Les deux calculs jouent les mêmes cas (`tests/cas_regles_par_semaine.json`).
"""

from __future__ import annotations

import math
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

#: La semaine 1 est la trame elle-même : une règle n'y a rien à changer.
SEMAINE_MIN, SEMAINE_MAX = 2, 16

#: À la barre, un disque se met de chaque côté : le pas d'arrondi compte double.
#: ⚠️ Le front tient la même liste (`A_LA_BARRE`, `web/src/lib/disques.ts`) ;
#: `test_regles_par_semaine` compare les deux.
A_LA_BARRE: frozenset[str] = frozenset({"SQUAT", "BENCH PRESS", "DEADLIFT"})

#: Le pas d'une salle sans disque technique coché.
PAS_PAR_DEFAUT = 2.5


class RegleDeSemaine(BaseModel):
    """Ce qui change une semaine donnée : les séries, la charge, ou les deux."""

    model_config = ConfigDict(extra="forbid")

    week: int = Field(ge=SEMAINE_MIN, le=SEMAINE_MAX)
    #: Remplace les séries de la ligne à partir de cette semaine (la suivante recopie).
    sets: int | None = Field(default=None, ge=1, le=50)
    #: La charge de la semaine d'avant, en pourcentage. Remplace l'incrément cette
    #: semaine-là.
    loadPercent: int | None = Field(default=None, ge=1, le=100)

    @model_validator(mode="after")
    def _porte_quelque_chose(self) -> "RegleDeSemaine":
        if self.sets is None and self.loadPercent is None:
            raise ValueError("une règle porte des séries ou un pourcentage")
        return self


_LISTE = TypeAdapter(list[RegleDeSemaine])


def regles_normalisees(valeur: Any) -> list[dict[str, Any]] | None:
    """Les règles validées, triées par semaine. `None` quand il n'y en a pas.

    Raises:
        ValueError: une règle invalide, ou deux règles sur la même semaine.
    """
    if valeur is None or valeur == []:
        return None
    regles = sorted(_LISTE.validate_python(valeur), key=lambda r: r.week)
    semaines = [r.week for r in regles]
    if len(set(semaines)) != len(semaines):
        raise ValueError("une seule règle par semaine")
    return [r.model_dump(exclude_none=True) for r in regles]


def regle_de_la_semaine(principe: dict[str, Any], semaine: int) -> dict[str, Any] | None:
    for regle in principe.get("weekRules") or []:
        if regle.get("week") == semaine:
            return regle
    return None


def series_a_la_semaine(principe: dict[str, Any], semaine: int) -> Any:
    """Les séries que la ligne porte en semaine `semaine` d'après ses règles.

    La dernière règle de séries de rang ≤ `semaine` l'emporte : une semaine
    recopie la précédente, donc des séries posées en S2 valent encore en S3.
    """
    series = principe.get("sets")
    for regle in sorted(principe.get("weekRules") or [], key=lambda r: r.get("week", 0)):
        if regle.get("week", 0) <= semaine and regle.get("sets") is not None:
            series = str(regle["sets"])
    return series


def pas_de_disque(mouvement: str | None, disques: list[float] | None) -> float:
    """Le plus petit écart de charge que la salle permet, sur ce mouvement.

    Le plus petit disque coché, doublé à la barre. Sans disque coché, 2,5 kg.
    """
    if not disques:
        return PAS_PAR_DEFAUT
    facteur = 2 if (mouvement or "").strip().upper() in A_LA_BARRE else 1
    return min(disques) * facteur


def arrondi_au_disque(kg: float, pas: float) -> float:
    """Au multiple de `pas` le plus proche ; à égale distance, vers le haut.

    ⚠️ Pas `round()`, qui arrondit au pair : 71,25 au pas de 2,5 donnerait 70.
    """
    return round(math.floor(kg / pas + 0.5) * pas, 2)


def charges_prevues(mouvement: str | None, depart: float, increment: float,
                    regles: list[dict[str, Any]] | None, semaines: int,
                    disques: list[float] | None) -> list[float]:
    """Les charges prescrites de S1 à `semaines`, telles que la génération les
    écrirait sans réalisé : l'incrément chaque semaine, sauf celles qu'une règle
    en pourcentage allège, arrondies au disque."""
    pas = pas_de_disque(mouvement, disques)
    # L'incrément se compte depuis la dernière ancre (S1, ou la dernière semaine
    # allégée), jamais de proche en proche : un incrément à trois décimales
    # dériverait d'un arrondi à chaque semaine.
    ancre, rang_ancre = depart, 1
    charges = [depart]
    for k in range(2, semaines + 1):
        regle = regle_de_la_semaine({"weekRules": regles}, k)
        if regle and regle.get("loadPercent") is not None:
            ancre, rang_ancre = arrondi_au_disque(charges[-1] * regle["loadPercent"] / 100, pas), k
            charges.append(ancre)
        else:
            charges.append(round(ancre + (k - rang_ancre) * increment, 2))
    return charges

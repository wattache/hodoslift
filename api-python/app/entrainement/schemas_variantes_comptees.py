"""Les variantes qui comptent pour les records, par mouvement (FRE-264)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MouvementSuivi = Literal["MUSCLE UP", "PULL UP", "CHIN UP", "DIPS", "SQUAT", "BENCH PRESS", "DEADLIFT"]


class VariantesDuMouvement(BaseModel):
    """Les variantes cochées pour un mouvement. Une ligne sans variante compte
    toujours : la liste ne dit que ce qui s'y AJOUTE."""

    model_config = ConfigDict(extra="forbid")

    mouvement: MouvementSuivi
    variantes: list[str] = Field(max_length=200)

    @field_validator("variantes")
    @classmethod
    def _propres(cls, v: list[str]) -> list[str]:
        """Rognées, sans vide ni doublon, triées : la base refuse `''`."""
        return sorted({x.strip() for x in v if x.strip()})


class VariantesComptees(BaseModel):
    """La règle d'une structure : un élément par mouvement suivi, les sept
    toujours présents (une liste vide = seules les lignes sans variante)."""

    model_config = ConfigDict(extra="forbid")

    mouvements: list[VariantesDuMouvement] = Field(max_length=7)

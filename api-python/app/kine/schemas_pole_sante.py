"""Le contrat du pôle santé : les patients d'un kiné, et le choix de son kiné
par l'athlète.

⚠️ Un `response_model` FILTRE la sortie : un champ absent d'ici disparaît de la
réponse sans erreur. `test_pole_sante.py` fige l'ensemble des clés.
"""

from pydantic import BaseModel, ConfigDict, Field

from app.socle.schemas_ecriture import Confirmation


class DouleurDuPatient(BaseModel):
    """La dernière note d'une douleur que l'athlète n'a pas close."""

    model_config = ConfigDict(extra="forbid")

    nom: str = Field(description="Le nom que l'ATHLÈTE lui donne")
    intensite: int = Field(ge=0, le=10)
    date: str = Field(description="Le jour de la note, ISO `YYYY-MM-DD`")


class SeancesKine(BaseModel):
    """Les séances kiné de la semaine que l'athlète a commencée en dernier.

    ⚠️ UNE SÉANCE COMPTE QUAND TOUS SES EXERCICES KINÉ SONT FAITS. Deux
    exercices sur trois, ce n'est pas la séance.
    """

    model_config = ConfigDict(extra="forbid")

    faites: int = Field(ge=0)
    prevues: int = Field(ge=1, description="Les séances de la semaine qui portent un exercice kiné")


class Patient(BaseModel):
    """Un athlète que l'appelant suit comme kiné."""

    model_config = ConfigDict(extra="forbid")

    athleteId: str = Field(description="`athletes.legacy_id`")
    firstName: str
    lastName: str
    programId: str | None = Field(default=None, description="Par où le front navigue vers l'athlète")
    suiviTermineLe: str | None = Field(
        description="NULL = suivi en cours ; sinon l'instant où le kiné l'a rangé")
    douleur: DouleurDuPatient | None = Field(description="NULL = aucune douleur ouverte")
    seancesKine: SeancesKine | None = Field(
        description="NULL = aucun exercice kiné dans sa semaine en cours")


class SuiviKine(BaseModel):
    """Ranger un patient en « suivi terminé », ou le reprendre.

    ⚠️ UN BOOLÉEN ICI, UNE DATE EN BASE : le client dit l'intention, le serveur
    pose l'horodatage.
    """

    model_config = ConfigDict(extra="forbid")

    termine: bool


class SuiviKineEcrit(Confirmation):
    """`null` quand le suivi est REPRIS : c'est le nouvel état, pas une absence."""

    suiviTermineLe: str | None


class KineDisponible(BaseModel):
    """Quelqu'un à qui l'athlète peut signaler."""

    model_config = ConfigDict(extra="forbid")

    uid: str
    displayName: str
    estLeCoach: bool = Field(
        description="La structure n'a aucun kiné : c'est son coach, qui deviendra aussi son kiné")


class KinesDisponibles(BaseModel):
    """À qui signaler — TOUJOURS une liste, même d'un seul nom."""

    model_config = ConfigDict(extra="forbid")

    kineUid: str | None = Field(description="Son kiné attitré ; NULL = il n'en a pas, il peut choisir")
    kines: list[KineDisponible]


class KineChoisi(BaseModel):
    """Le kiné que l'athlète choisit dans la liste."""

    model_config = ConfigDict(extra="forbid")

    kineUid: str = Field(min_length=1, max_length=128)

"""UNE ÉCRITURE À LA FOIS PAR PROGRAMME — le verrou commun de l'arbre d'entraînement.

Écrire dans l'arbre, c'est presque toujours LIRE d'abord : le dernier bloc du
macro, le prochain numéro, la semaine déjà commencée, la version des objectifs. La
règle ne tient que si rien ne bouge entre la lecture et l'écriture.

⚠️ TOUTE ROUTE QUI ÉCRIT DANS L'ARBRE OUVRE SA TRANSACTION ICI, les lignes comme la
structure, et l'annulation d'une suppression. Une seule qui l'oublie rouvre la
course pour toutes les autres : `test_ecritures_simultanees` les compte.

⚠️ UN SEUL VERROU, PRIS EN PREMIER : c'est ce qui rend l'étreinte mortelle
impossible. Deux verrous (la séance, puis le bloc) demandent un ordre que chaque
nouveau chemin doit connaître.
"""

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.socle.db import get_session


def tenir_le_programme(conn, program_id: str) -> None:
    """Met l'appelant à la file, jusqu'à la fin de sa transaction.

    `NO KEY` : ce qui ne fait que RÉFÉRENCER le programme n'attend pas."""
    conn.execute(text("SELECT 1 FROM programs WHERE id = :pid FOR NO KEY UPDATE"), {"pid": program_id})


@contextmanager
def ecriture_du_programme(program_id: str) -> Iterator[Session]:
    """`get_session()`, avec le programme tenu dès la première instruction."""
    with get_session() as conn:
        tenir_le_programme(conn, program_id)
        yield conn

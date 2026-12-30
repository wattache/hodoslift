"""Nomme les vidéos de bilan que plus aucune ligne ne désigne.

⚠️ UNE DONNÉE DE SANTÉ que personne ne peut plus retrouver ni effacer depuis
l'app. Lecture seule : ce script n'efface rien. Sort en échec s'il en trouve.

Usage :
    uv run python -m scripts.videos_orphelines
"""

from __future__ import annotations

import sys

from sqlalchemy import text

from app.kine import videotheque
from app.socle.db import get_session


def main() -> int:
    # ⚠️ LE SEAU D'ABORD : une ligne naît avant son fichier. Lue après, la base
    # connaît forcément tout ce que le seau vient de montrer.
    dans_le_seau = videotheque.chemins_du_seau()
    with get_session() as session:
        connus = set(session.execute(text("SELECT chemin FROM bilan_resultat_videos")).scalars())
    orphelines = sorted(set(dans_le_seau) - connus)
    for chemin in orphelines:
        print(f"⛔ {chemin}")
    print(f"{len(orphelines)} vidéo(s) orpheline(s) sur {len(dans_le_seau)} dans le seau.")
    return 1 if orphelines else 0


if __name__ == "__main__":
    sys.exit(main())

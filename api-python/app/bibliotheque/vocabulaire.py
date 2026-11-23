"""Le vocabulaire d'une bibliothèque, par catégorie — pour qui doit choisir un nom qui existe."""

from __future__ import annotations

from sqlalchemy import text

# ⚠️ La structure est celle de l'ATHLÈTE du programme, pas celle de l'appelant :
# c'est elle que la clé étrangère des lignes exige (`ff_pose_la_structure`). Un
# coach de deux structures proposerait sinon des noms que la base refuse.
_VOCABULAIRE_SQL = text(
    "SELECT l.category::text, l.name FROM library_entries l "
    " WHERE l.structure = (SELECT a.structure FROM programs p "
    "                        JOIN athletes a ON a.id = p.athlete_id WHERE p.id = :pid) "
    " ORDER BY l.category, l.name"
)


def vocabulaire_du_programme(conn, program_id: str) -> dict[str, list[str]]:
    """Les noms de la bibliothèque dont les lignes de ce programme peuvent se servir."""
    vocabulaire: dict[str, list[str]] = {}
    for categorie, nom in conn.execute(_VOCABULAIRE_SQL, {"pid": program_id}).all():
        vocabulaire.setdefault(categorie, []).append(nom)
    return vocabulaire

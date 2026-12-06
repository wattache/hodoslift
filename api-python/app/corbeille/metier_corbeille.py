"""Garder ce qu'une suppression défait, et le remettre.

Une route qui supprime le fait dans un `geste_annulable` : tout ce que ce bloc
supprime ou retouche dans les tables gardées va à la corbeille (déclencheur
`corbeille`, cf. `docs/postgres-schema.sql`). `annuler` remet le tout. Le module ne sait rien de l'arbre d'entraînement : il réinsère des lignes
sous le nom de leur table, et rend aux autres leurs valeurs d'avant.

⚠️ `TABLES` EST DANS L'ORDRE DE REMISE, parents d'abord : une clé étrangère
refuse l'enfant réinséré avant son parent. Une table gardée par le déclencheur
et absente d'ici ferait échouer l'annulation au lieu de l'amputer en silence
(`annulation_impossible`) ; l'inverse est gardé par `make invariants`.
"""

import json
from collections.abc import Iterator
from contextlib import contextmanager
from uuid import uuid4

from fastapi import status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.socle.erreurs import ErreurMetier

TABLES = (
    "training_macros", "training_blocks",
    "training_base_principles", "training_base_accessories", "regles_de_principe",
    "block_objectives",
    "training_weeks", "training_sessions", "training_exercises", "training_sets",
    "douleur_log_exercices",
)

#: Passé ce délai, une ligne gardée ne s'annule plus et se jette.
DUREE = "24 hours"

_JETER_SQL = text("DELETE FROM corbeille WHERE garde_le < now() - CAST(:duree AS interval)")

# Local à la transaction (`true`) : le pooler rend la connexion à un autre appelant.
_ANNONCER_SQL = text("SELECT set_config('hodos.geste', :geste, true)")

# ⚠️ ON NE LIT QUE LES NOMS, JAMAIS LES VALEURS : relue par Python, une ligne
# gardée y perdrait la forme de ses décimaux (`5.00` reviendrait `5.0`). Ce qui
# revient va de la corbeille à sa table sans sortir de Postgres.
_GESTE_SQL = text("""
    SELECT id, table_origine, effet,
           ARRAY(SELECT jsonb_object_keys(cle)) AS cles,
           ARRAY(SELECT jsonb_object_keys(ligne)) AS colonnes
      FROM corbeille
     WHERE geste = CAST(:geste AS uuid) AND program_id = :programme AND uid = :uid
       AND garde_le >= now() - CAST(:duree AS interval)
     ORDER BY id
       FOR UPDATE
""")


@contextmanager
def geste_annulable(conn, *, program_id: str, uid: str) -> Iterator[str]:
    """Garde ce que le bloc `with` supprime et retouche, et rend l'identifiant du geste.

    ⚠️ LE BLOC EST LA FENÊTRE : ce qui s'écrit avant ou après lui, dans la même
    transaction, ne va pas à la corbeille. Sur un échec la transaction est
    annulée, et le réglage avec elle.

    Jette au passage ce qui a dépassé `DUREE` — la corbeille n'a pas d'autre
    ménage."""
    conn.execute(_JETER_SQL, {"duree": DUREE})
    geste = str(uuid4())
    conn.execute(_ANNONCER_SQL,
                 {"geste": json.dumps({"id": geste, "programme": program_id, "uid": uid})})
    yield geste
    conn.execute(_ANNONCER_SQL, {"geste": ""})


def annuler(conn, *, geste: str, program_id: str, uid: str) -> int:
    """Remet ce que le geste a défait, et rend le nombre de lignes réinsérées.

    Seul l'AUTEUR du geste l'annule, et dans le programme où il l'a fait.

    ⚠️ LES LIGNES D'ABORD, LES RETOUCHES ENSUITE, À REBOURS. Une ligne retouchée
    PUIS supprimée par le même geste revient dans son état retouché, et c'est sa
    retouche défaite ensuite qui lui rend sa valeur d'origine.

    ⚠️ LES CONTRAINTES SE VÉRIFIENT À LA FIN, ICI : rendre leurs numéros aux
    voisins traverse des doublons. Si l'arbre a changé depuis au point de ne plus
    accueillir ce qui revient (place reprise, parent parti), rien n'est remis.

    Raises:
        ErreurMetier: `suppression_introuvable` (404) — geste inconnu, d'un autre,
            déjà annulé ou trop ancien ; `annulation_impossible` (409)."""
    gardees = conn.execute(_GESTE_SQL, {"geste": geste, "programme": program_id, "uid": uid,
                                        "duree": DUREE}).mappings().all()
    if not gardees:
        raise ErreurMetier("suppression_introuvable", status.HTTP_404_NOT_FOUND,
                           detail="rien à annuler pour ce geste")
    hors_liste = {g["table_origine"] for g in gardees} - set(TABLES)
    if hors_liste:
        raise ErreurMetier("annulation_impossible", status.HTTP_409_CONFLICT,
                           detail=f"table gardée, mais absente de la liste de remise : {sorted(hors_liste)}")
    supprimees = [g for g in gardees if g["effet"] == "supprimee"]
    retouches = [g for g in gardees if g["effet"] == "modifiee"]
    try:
        conn.execute(text("SET CONSTRAINTS ALL DEFERRED"))
        for table in TABLES:
            for gardee in (g for g in supprimees if g["table_origine"] == table):
                _reinserer(conn, gardee)
        for gardee in reversed(retouches):
            _rendre(conn, gardee)
        # Les contraintes différées jouent MAINTENANT, là où leur refus se rattrape.
        conn.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
    except IntegrityError as refus:
        raise ErreurMetier("annulation_impossible", status.HTTP_409_CONFLICT,
                           detail="l'arbre a changé depuis la suppression") from refus
    conn.execute(text("DELETE FROM corbeille WHERE geste = CAST(:geste AS uuid)"), {"geste": geste})
    return len(supprimees)


def _noms(colonnes) -> list[str]:
    """Les colonnes, en identifiants SQL. Leurs noms viennent de la corbeille,
    donc du déclencheur — jamais d'un appelant."""
    return ['"' + c.replace('"', '""') + '"' for c in colonnes]


def _reinserer(conn, gardee) -> None:
    table, colonnes = gardee["table_origine"], _noms(gardee["colonnes"])
    conn.execute(text(
        f"INSERT INTO {table} ({', '.join(colonnes)}) "
        f"SELECT {', '.join('a.' + c for c in colonnes)} "
        f"  FROM corbeille c, jsonb_populate_record(NULL::{table}, c.ligne) a WHERE c.id = :id"),
        {"id": gardee["id"]})


def _rendre(conn, gardee) -> None:
    """Rend à une ligne les valeurs d'avant de ses colonnes retouchées.

    Une ligne disparue depuis n'a plus rien à recevoir : l'UPDATE ne touche rien."""
    table = gardee["table_origine"]
    conn.execute(text(
        f"UPDATE {table} t SET " + ", ".join(f"{c} = a.{c}" for c in _noms(gardee["colonnes"])) +
        f" FROM corbeille c, jsonb_populate_record(NULL::{table}, c.ligne) a,"
        f"      jsonb_populate_record(NULL::{table}, c.cle) k"
        " WHERE c.id = :id AND " + " AND ".join(f"t.{c} = k.{c}" for c in _noms(gardee["cles"]))),
        {"id": gardee["id"]})

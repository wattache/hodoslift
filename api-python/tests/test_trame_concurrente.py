"""Deux écritures SIMULTANÉES de la trame ne la doublent pas.

`ecrire_la_base` remplace des lignes par un DELETE puis des INSERT. Sans verrou,
la seconde écriture attend la première sur les lignes qu'elle supprime, n'en
supprime plus aucune une fois réveillée, et réinsère les siennes à côté de
celles que la première vient de poser.

⚠️ DEUX VRAIES CONNEXIONS, donc des écritures COMMITTÉES : ce fichier ne passe
pas par `pg` (une transaction annulée ne se partage pas entre deux connexions).
Il sème son propre décor sous des identifiants à lui, et le retire en sortant.
"""

import threading
import time

from sqlalchemy import text

from app.entrainement import metier_training_structure as metier
from app.entrainement.ecriture import tenir_le_programme
from app.entrainement.schemas_training_structure import BaseContent

_ATHLETE = "cccccccc-1111-1111-1111-111111111111"
_MOUVEMENT = "TRAME CONCURRENTE"


def _semer(engine) -> str:
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO users (uid, email) VALUES ('coach-cc', 'cc@x.fr')"))
        conn.execute(text("INSERT INTO coaches (uid) VALUES ('coach-cc')"))
        conn.execute(text("INSERT INTO athletes (id, coach_uid, first_name) "
                          "VALUES (CAST(:a AS uuid), 'coach-cc', 'A')"), {"a": _ATHLETE})
        conn.execute(text("INSERT INTO programs (id, coach_uid, athlete_id) "
                          "VALUES ('p-cc', 'coach-cc', CAST(:a AS uuid))"), {"a": _ATHLETE})
        conn.execute(text("INSERT INTO library_entries (category, name) VALUES ('exercices', :n)"),
                     {"n": _MOUVEMENT})
        macro = conn.execute(text(
            "INSERT INTO training_macros (program_id, legacy_id, number) "
            "VALUES ('p-cc', 'm1', 1) RETURNING id")).scalar()
        return str(conn.execute(text(
            "INSERT INTO training_blocks (macro_id, legacy_id, number) "
            "VALUES (:m, 'b1', 1) RETURNING id"), {"m": macro}).scalar())


def _retirer(engine) -> None:
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM programs WHERE id = 'p-cc'"))
        conn.execute(text("DELETE FROM athletes WHERE id = CAST(:a AS uuid)"), {"a": _ATHLETE})
        conn.execute(text("DELETE FROM coaches WHERE uid = 'coach-cc'"))
        conn.execute(text("DELETE FROM users WHERE uid = 'coach-cc'"))
        conn.execute(text("DELETE FROM library_entries WHERE name = :n"), {"n": _MOUVEMENT})


def test_deux_ecritures_simultanees_de_la_trame_ne_la_doublent_pas(pg_engine):
    """La première écriture est tenue ouverte pendant que la seconde arrive ; les
    deux portent la même ligne du kiné. Il n'en reste qu'UNE.

    MUTATION QUI ROUGIT : `tenir_le_programme` vidée (deux
    lignes identiques dans la trame)."""
    trame = BaseContent(accessories=[{"name": _MOUVEMENT, "day": "J1", "kind": "rehab", "sets": "3"}])
    natures = frozenset({"rehab"})
    bloc = _semer(pg_engine)
    try:
        # Une trame qui EXISTE déjà : c'est sur ses lignes que la seconde attend.
        with pg_engine.begin() as conn:
            metier.ecrire_la_base(conn, bloc, trame, natures)

        premiere_a_ecrit, laisser_finir = threading.Event(), threading.Event()
        erreurs: list[BaseException] = []

        def ecrire(tenue_ouverte: bool) -> None:
            try:
                with pg_engine.begin() as conn:
                    tenir_le_programme(conn, "p-cc")
                    metier.ecrire_la_base(conn, bloc, trame, natures)
                    if tenue_ouverte:
                        premiere_a_ecrit.set()
                        laisser_finir.wait(10)
            except BaseException as erreur:   # remontée au test, pas avalée par le fil
                erreurs.append(erreur)

        premiere = threading.Thread(target=ecrire, args=(True,))
        seconde = threading.Thread(target=ecrire, args=(False,))
        premiere.start()
        assert premiere_a_ecrit.wait(10)
        seconde.start()
        time.sleep(0.5)            # la seconde est arrivée, et attend la première
        laisser_finir.set()
        premiere.join(15)
        seconde.join(15)

        assert erreurs == []
        with pg_engine.connect() as conn:
            assert conn.execute(text(
                "SELECT count(*) FROM training_base_accessories WHERE block_id = CAST(:b AS uuid)"),
                {"b": bloc}).scalar() == 1
    finally:
        _retirer(pg_engine)

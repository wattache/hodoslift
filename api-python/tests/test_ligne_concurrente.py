"""Deux écritures SIMULTANÉES dans un même groupe ne se tuent pas l'une l'autre.

Lier ou délier un bi-set part en un PATCH par ligne, en parallèle. Chacun écrit sa
ligne, puis TOUT le groupe : sans verrou, chacun attend la ligne de l'autre et
Postgres en abat un (`deadlock detected`, un 500 pour le coach).

⚠️ DEUX VRAIES CONNEXIONS, donc des écritures COMMITTÉES (cf. `test_trame_concurrente`,
dont ce fichier reprend le décor).
"""

import threading
import time

from sqlalchemy import text

from app.entrainement import metier_training_lines as metier
from app.entrainement.ecriture import tenir_le_programme
from tests.test_trame_concurrente import _retirer, _semer


def _un_biset(engine, bloc: str) -> list[str]:
    with engine.begin() as conn:
        semaine = conn.execute(text(
            "INSERT INTO training_weeks (block_id, legacy_id, number) "
            "VALUES (CAST(:b AS uuid), 'w1', 1) RETURNING id"), {"b": bloc}).scalar()
        seance = conn.execute(text(
            "INSERT INTO training_sessions (week_id, legacy_id, name, position) "
            "VALUES (:w, 's1', 'Lundi', 0) RETURNING id"), {"w": semaine}).scalar()
        return [str(conn.execute(text(
            "INSERT INTO training_exercises (session_id, position, name, group_id, group_kind) "
            "VALUES (:s, :p, 'TRAME CONCURRENTE', 'g1', 'biset') RETURNING id"),
            {"s": seance, "p": p}).scalar()) for p in (0, 1)]


def test_deux_ecritures_simultanees_dans_un_groupe_passent_toutes_les_deux(pg_engine):
    """La première écrit sa ligne et reste ouverte ; la seconde arrive par l'autre
    ligne ; puis la première écrit le groupe entier.

    MUTATION QUI ROUGIT : `tenir_le_programme` vidée (`DeadlockDetected`)."""
    bloc = _semer(pg_engine)
    try:
        lignes = _un_biset(pg_engine, bloc)
        premiere_a_ecrit, laisser_finir = threading.Event(), threading.Event()
        erreurs: list[BaseException] = []

        def ecrire(ligne_id: str, tenue_ouverte: bool) -> None:
            try:
                with pg_engine.begin() as conn:
                    tenir_le_programme(conn, "p-cc")
                    ligne = metier.exercice(conn, "p-cc", ligne_id)
                    metier.ecrire_la_ligne(conn, ligne_id, {"coachNote": "vu"}, [])
                    if tenue_ouverte:
                        premiere_a_ecrit.set()
                        laisser_finir.wait(10)
                    metier.propager_la_nature(conn, ligne["session_id"], "g1", "circuit")
            except BaseException as erreur:   # remontée au test, pas avalée par le fil
                erreurs.append(erreur)

        premiere = threading.Thread(target=ecrire, args=(lignes[0], True))
        seconde = threading.Thread(target=ecrire, args=(lignes[1], False))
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
                "SELECT count(*) FROM training_exercises WHERE id::text = ANY(:l) "
                "AND coach_note = 'vu' AND group_kind = 'circuit'"), {"l": lignes}).scalar() == 2
    finally:
        _retirer(pg_engine)

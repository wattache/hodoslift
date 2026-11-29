"""Les vidéos d'athlète en base : une par angle, sur un résultat de bilan.

⚠️ L'appartenance au résultat fait partie de la RECHERCHE (`video_ou_404`) : la
vidéo d'un autre résultat n'existe pas — 404.
⚠️ Le CHEMIN dans le seau ne quitte pas ce module et les routes : `video_lue` ne
le rend pas.
⚠️ `envoyee_le` NULL = le fichier n'est pas (encore) dans le seau.
"""

from fastapi import status
from sqlalchemy import text

from app.socle.erreurs import ErreurMetier

#: L'agrégat des vidéos d'un résultat, dans l'ordre face, profil, dos — pour la
#: lecture du bilan. Une sous-requête AGRÉGÉE, jamais une jointure : joindre
#: multiplierait les lignes du résultat par ses vidéos.
SQL_VIDEOS_DU_RESULTAT = """
    COALESCE((SELECT json_agg(json_build_object(
                'id', v.id, 'vue', v.vue, 'taille', v.taille,
                'envoyee_le', v.envoyee_le)
              ORDER BY array_position(ARRAY['face', 'profil', 'dos'], v.vue))
              FROM bilan_resultat_videos v WHERE v.resultat_id = r.id), '[]')
"""


def video_lue(v) -> dict:
    return {
        "id": str(v["id"]),
        "vue": v["vue"],
        "envoyeeLe": v["envoyee_le"],
        "taille": v["taille"],
    }


def liste_lue(videos) -> list[dict]:
    return [video_lue(v) for v in (videos or [])]


def video_ou_404(session, video_id: str, resultat_id: str):
    """
    Raises:
        ErreurMetier: `video_introuvable` (404).
    """
    video = session.execute(text(
        "SELECT id, vue, chemin, taille, envoyee_le FROM bilan_resultat_videos "
        "WHERE id = CAST(:vid AS uuid) AND resultat_id = CAST(:rid AS uuid)"),
        {"vid": video_id, "rid": resultat_id}).mappings().first()
    if video is None:
        raise ErreurMetier("video_introuvable", status.HTTP_404_NOT_FOUND,
                           "vidéo introuvable sur ce résultat")
    return video


def chemin_de_la_vue(session, resultat_id: str, vue: str) -> str | None:
    """Le chemin de la vidéo qui occupe déjà cet angle, s'il y en a une."""
    return session.execute(text(
        "SELECT chemin FROM bilan_resultat_videos "
        "WHERE resultat_id = CAST(:rid AS uuid) AND vue = :vue"),
        {"rid": resultat_id, "vue": vue}).scalar()


def poser_la_video(session, *, resultat_id: str, vue: str, chemin: str,
                   content_type: str, uid: str):
    """Annonce une vidéo sur cet angle, À LA PLACE de celle qui l'occupait.

    ⚠️ Un seul ordre : la contrainte `une_par_vue` fait le remplacement, et la
    ligne repart « en cours » (taille et date d'arrivée effacées).
    """
    return session.execute(text(
        """
        INSERT INTO bilan_resultat_videos (resultat_id, vue, chemin, content_type, cree_par)
        VALUES (CAST(:rid AS uuid), :vue, :chemin, :ct, :uid)
        ON CONFLICT ON CONSTRAINT bilan_resultat_videos_une_par_vue DO UPDATE
            SET chemin = EXCLUDED.chemin, content_type = EXCLUDED.content_type,
                cree_par = EXCLUDED.cree_par, cree_le = now(),
                taille = NULL, envoyee_le = NULL
        RETURNING id, vue, chemin, taille, envoyee_le
        """),
        {"rid": resultat_id, "vue": vue, "chemin": chemin, "ct": content_type,
         "uid": uid}).mappings().first()


def constater_l_arrivee(session, video_id: str, taille: int):
    return session.execute(text(
        "UPDATE bilan_resultat_videos SET taille = :taille, envoyee_le = now() "
        "WHERE id = CAST(:vid AS uuid) RETURNING id, vue, chemin, taille, envoyee_le"),
        {"vid": video_id, "taille": taille}).mappings().first()


def supprimer_la_video(session, video_id: str) -> None:
    session.execute(text(
        "DELETE FROM bilan_resultat_videos WHERE id = CAST(:vid AS uuid)"),
        {"vid": video_id})


def chemins_du_bilan(session, bilan_id: str) -> list[str]:
    """Tous les objets du seau que ce bilan porte — à relever AVANT de le supprimer."""
    return list(session.execute(text(
        "SELECT v.chemin FROM bilan_resultat_videos v "
        "JOIN bilan_resultats r ON r.id = v.resultat_id "
        "WHERE r.bilan_id = CAST(:bid AS uuid)"), {"bid": bilan_id}).scalars())

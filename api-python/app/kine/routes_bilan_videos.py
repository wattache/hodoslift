"""Les vidéos de l'athlète sur un résultat de bilan : une par angle demandé.

⚠️ Autz `owner_or_kine`, comme le bilan : LE COACH EST EXCLU. Une vidéo montre le
corps de l'athlète en test — une donnée de santé, pas de la donnée d'entraînement.
⚠️ Le fichier ne passe PAS par ici : la route d'annonce rend une adresse d'envoi,
le navigateur y dépose le fichier, puis signale l'arrivée — que brokkr VÉRIFIE
dans le seau (`videotheque.taille_ou_none`).
⚠️ Un bilan FINALISÉ ne reçoit ni ne perd de vidéo. Constater une arrivée reste
permis : c'est un fait, pas une modification.
⚠️ Le chemin dans le seau ne sort jamais : la lecture rend une adresse signée.
"""

import uuid
from typing import NoReturn

from fastapi import APIRouter, Depends, Request, status

from app.kine import metier_bilan_videos as metier_videos
from app.kine import metier_bilans as metier
from app.kine import videotheque
from app.kine.schemas_bilan import EnvoiOuvert, LectureVideo, VideoCree, VideoLue
from app.socle.audit import log_write
from app.socle.authz import AthleteAccess, require_athlete_access
from app.socle.db import get_session
from app.socle.erreurs import ErreurMetier, UuidDeChemin, erreurs

router = APIRouter(
    prefix="/athletes/{athlete_id}/bilans/{bilan_id}/resultats/{resultat_id}/videos",
    tags=["bilans"])

# L'athlète ou son kiné — jamais le coach.
_ACCES = require_athlete_access("owner_or_kine")


def _lever_indisponible(cause: Exception) -> NoReturn:
    """Tout échec du stockage sort en 503, sous le même code.

    ⚠️ La fonction LÈVE elle-même, elle ne rend pas l'erreur à lever : le relevé
    des codes (`erreurs.py`) lit les `raise`, et ne verrait pas le 503 autrement.

    Raises:
        ErreurMetier: `videotheque_indisponible` (503).
    """
    raise ErreurMetier("videotheque_indisponible", status.HTTP_503_SERVICE_UNAVAILABLE,
                       f"le stockage des vidéos ne répond pas : {cause}") from cause


def _refuser_si_finalise(bilan) -> None:
    """
    Raises:
        ErreurMetier: `bilan_deja_finalise` (409).
    """
    if bilan["statut"] == "finalise":
        raise ErreurMetier("bilan_deja_finalise", status.HTTP_409_CONFLICT,
                           "ce bilan est finalisé : ses vidéos ne changent plus")


@router.post("", status_code=status.HTTP_201_CREATED, response_model=EnvoiOuvert,
             responses=erreurs(401, 403, 404, 409, 503))
def annoncer_une_video(athlete_id: str, bilan_id: UuidDeChemin,
                       resultat_id: UuidDeChemin, payload: VideoCree, request: Request,
                       access: AthleteAccess = Depends(_ACCES)) -> dict:
    """Annonce une vidéo sur un angle et rend l'adresse où déposer le fichier.

    ⚠️ L'angle doit être DEMANDÉ par le test, et c'est l'INSTANTANÉ du résultat
    qui en décide (`vues`), pas le modèle courant.
    ⚠️ Annoncer sur un angle occupé REMPLACE : l'ancienne vidéo part du seau une
    fois la nouvelle annoncée. La session d'envoi s'ouvre AVANT d'écrire : si le
    stockage ne répond pas, rien n'a bougé.

    Raises:
        ErreurMetier: `bilan_deja_finalise` (409), `resultat_introuvable` (404),
            `vue_non_demandee` (422), `videotheque_indisponible` (503).
    """
    uid = access.claims["uid"]
    with get_session() as session:
        aid = metier.uuid_athlete(session, athlete_id)
        _refuser_si_finalise(metier.bilan_a_ecrire(session, bilan_id, aid))
        resultat = metier.resultat_ou_404(session, resultat_id, bilan_id)
        if payload.vue not in (resultat["vues"] or []):
            raise ErreurMetier("vue_non_demandee", status.HTTP_422_UNPROCESSABLE_CONTENT,
                               f"ce test ne demande pas de vidéo de {payload.vue}")

    # Le chemin est FABRIQUÉ ici, jamais reçu : un nom fourni par le client
    # pourrait viser n'importe quel objet du seau.
    chemin = f"athletes/{aid}/bilans/{bilan_id}/{uuid.uuid4()}"
    try:
        url = videotheque.ouvrir_un_envoi(chemin, payload.contentType,
                                          request.headers.get("origin"))
    except Exception as cause:  # noqa: BLE001 — tout échec du stockage est un 503
        _lever_indisponible(cause)

    with get_session() as session:
        # ⚠️ RELU ICI : le stockage répond en secondes, et le bilan a pu être
        # finalisé, ou l'angle repris, depuis la première lecture.
        _refuser_si_finalise(metier.bilan_a_ecrire(session, bilan_id, aid))
        ancien = metier_videos.chemin_de_la_vue(session, resultat_id, payload.vue)
        video = metier_videos.poser_la_video(
            session, resultat_id=resultat_id, vue=payload.vue, chemin=chemin,
            content_type=payload.contentType, uid=uid)
    if ancien:
        videotheque.effacer_sans_bruit([ancien])

    log_write(uid=uid, resource="bilan_video",
              doc_path=f"athletes/{athlete_id}/bilans/{bilan_id}/resultats/{resultat_id}"
                       f"/videos/{video['id']}", fields=["create", payload.vue])
    return {"video": metier_videos.video_lue(video), "urlEnvoi": url}


@router.post("/{video_id}/arrivee", response_model=VideoLue,
             responses=erreurs(401, 403, 404, 409, 503))
def constater_l_arrivee(athlete_id: str, bilan_id: UuidDeChemin,
                        resultat_id: UuidDeChemin, video_id: UuidDeChemin,
                        access: AthleteAccess = Depends(_ACCES)) -> dict:
    """Le navigateur dit que l'envoi est fini ; le SEAU dit si c'est vrai.

    ⚠️ La taille enregistrée est celle LUE dans le seau. Sans objet, l'envoi n'a
    pas abouti, quoi que dise le client.

    Raises:
        ErreurMetier: `video_introuvable` (404), `video_pas_arrivee` (409),
            `videotheque_indisponible` (503).
    """
    with get_session() as session:
        aid = metier.uuid_athlete(session, athlete_id)
        metier.bilan_ou_404(session, bilan_id, aid)
        metier.resultat_ou_404(session, resultat_id, bilan_id)
        video = metier_videos.video_ou_404(session, video_id, resultat_id)

    try:
        taille = videotheque.taille_ou_none(video["chemin"])
    except Exception as cause:  # noqa: BLE001 — tout échec du stockage est un 503
        _lever_indisponible(cause)
    if taille is None:
        raise ErreurMetier("video_pas_arrivee", status.HTTP_409_CONFLICT,
                           "le fichier n'est pas dans le stockage : l'envoi n'a pas abouti")

    with get_session() as session:
        video = metier_videos.constater_l_arrivee(session, video_id, taille)
    # ⚠️ Remplacée ou retirée pendant l'envoi : la ligne a disparu entre les deux
    # transactions, il n'y a plus rien à constater.
    if video is None:
        raise ErreurMetier("video_introuvable", status.HTTP_404_NOT_FOUND,
                           "vidéo introuvable sur ce résultat")
    return metier_videos.video_lue(video)


@router.get("/{video_id}/lecture", response_model=LectureVideo,
            responses=erreurs(401, 403, 404, 409, 503))
def lire_une_video(athlete_id: str, bilan_id: UuidDeChemin,
                   resultat_id: UuidDeChemin, video_id: UuidDeChemin,
                   access: AthleteAccess = Depends(_ACCES)) -> dict:
    """Une adresse de lecture, signée et courte, pour CETTE vidéo.

    Raises:
        ErreurMetier: `video_introuvable` (404), `video_pas_arrivee` (409),
            `videotheque_indisponible` (503).
    """
    with get_session() as session:
        aid = metier.uuid_athlete(session, athlete_id)
        metier.bilan_ou_404(session, bilan_id, aid)
        metier.resultat_ou_404(session, resultat_id, bilan_id)
        video = metier_videos.video_ou_404(session, video_id, resultat_id)
    if video["envoyee_le"] is None:
        raise ErreurMetier("video_pas_arrivee", status.HTTP_409_CONFLICT,
                           "cette vidéo n'est pas encore arrivée")
    try:
        url = videotheque.url_de_lecture(video["chemin"])
    except Exception as cause:  # noqa: BLE001 — tout échec du stockage est un 503
        _lever_indisponible(cause)
    log_write(uid=access.claims["uid"], resource="bilan_video",
              doc_path=f"athletes/{athlete_id}/bilans/{bilan_id}/resultats/{resultat_id}"
                       f"/videos/{video_id}", fields=["lecture"])
    return {"url": url}


@router.delete("/{video_id}", status_code=status.HTTP_204_NO_CONTENT,
               responses=erreurs(401, 403, 404, 409))
def retirer_une_video(athlete_id: str, bilan_id: UuidDeChemin,
                      resultat_id: UuidDeChemin, video_id: UuidDeChemin,
                      access: AthleteAccess = Depends(_ACCES)) -> None:
    """Retire une vidéo d'un bilan EN COURS, et son fichier du seau.

    Raises:
        ErreurMetier: `bilan_deja_finalise` (409), `video_introuvable` (404).
    """
    with get_session() as session:
        aid = metier.uuid_athlete(session, athlete_id)
        _refuser_si_finalise(metier.bilan_a_ecrire(session, bilan_id, aid))
        metier.resultat_ou_404(session, resultat_id, bilan_id)
        video = metier_videos.video_ou_404(session, video_id, resultat_id)
        metier_videos.supprimer_la_video(session, video_id)
    videotheque.effacer_sans_bruit([video["chemin"]])
    log_write(uid=access.claims["uid"], resource="bilan_video",
              doc_path=f"athletes/{athlete_id}/bilans/{bilan_id}/resultats/{resultat_id}"
                       f"/videos/{video_id}", fields=[], status="deleted")

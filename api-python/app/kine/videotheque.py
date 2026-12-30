"""Le stockage des vidéos d'athlète : un seau GCS PRIVÉ.

⚠️ UNE DONNÉE DE SANTÉ NOMINATIVE — le corps de l'athlète en test. Seau séparé
de celui des images de démonstration (`mediatheque`), qui ne sont sensibles en rien.
⚠️ LE FICHIER NE TRAVERSE PAS BROKKR. Aucune limite de taille n'est posée sur une
vidéo, et Cloud Run plafonne une requête à 32 Mo : brokkr ouvre une session
d'envoi et rend son adresse, le navigateur y dépose le fichier. Brokkr ne peut
donc rien vérifier AVANT que le fichier existe : il constate après (`taille_ou_none`).
⚠️ LA LECTURE SE SIGNE À LA DEMANDE, une vidéo à la fois. Sur Cloud Run il n'y a
pas de clé privée : la signature passe par l'API IAM, donc un appel réseau par
adresse — d'où une route de lecture par vidéo, et aucune URL dans le bilan.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from functools import lru_cache

from app.socle.config import settings

logger = logging.getLogger(__name__)

# Assez pour regarder une vidéo au ralenti et y revenir pendant une consultation ;
# une adresse retrouvée dans un journal le lendemain ne vaut plus rien.
DUREE_LECTURE = timedelta(hours=2)


class VideothequeIndisponible(RuntimeError):
    """Aucun seau de vidéos configuré (`BILAN_VIDEOS_BUCKET`).

    ⚠️ Sans nom de seau, la bibliothèque échouerait à l'appel par une erreur
    illisible. Lever tout de suite dit ce qui manque.
    """


@lru_cache(maxsize=1)
def _seau():
    """Le seau, construit une fois.

    ⚠️ Import PARESSEUX de google-cloud-storage : ni l'application ni les tests ne
    paient son chargement au démarrage. Les tests remplacent les fonctions de ce
    module plutôt que de parler au réseau.

    Raises:
        VideothequeIndisponible: aucun seau configuré.
    """
    if not settings.bilan_videos_bucket:
        raise VideothequeIndisponible(
            "BILAN_VIDEOS_BUCKET absent — le stockage des vidéos n'est pas configuré")
    from google.cloud import storage  # import paresseux — cf. docstring

    return storage.Client(project=settings.project_id).bucket(settings.bilan_videos_bucket)


def ouvrir_un_envoi(chemin: str, content_type: str, origine: str | None) -> str:
    """Ouvre une session d'envoi vers `chemin` et rend son adresse.

    ⚠️ L'ADRESSE RENDUE EST LE SECRET, et le seul : qui la tient dépose dans CET
    objet. Elle ne se donne donc qu'à qui a passé la garde du bilan.
    ⚠️ `origine` DOIT ÊTRE CELLE DU NAVIGATEUR QUI DÉPOSERA. Le seau répond à
    toutes les origines pendant l'envoi, mais sa DERNIÈRE réponse n'est lisible
    que depuis celle-ci : sans elle, ou avec une autre, le fichier arrive et le
    navigateur croit à un échec (mesuré sur le seau, depuis un navigateur).
    ⚠️ Aucune taille n'est annoncée : la session accepte un fichier de n'importe
    quel poids, et se reprend après une coupure.
    """
    return _seau().blob(chemin).create_resumable_upload_session(
        content_type=content_type, origin=origine)


def taille_ou_none(chemin: str) -> int | None:
    """Le poids de l'objet arrivé, ou `None` s'il n'existe pas (encore).

    ⚠️ C'est LA preuve de l'arrivée : le client dit « j'ai fini », le seau dit si
    c'est vrai. Un envoi interrompu ne laisse aucun objet.
    """
    objet = _seau().get_blob(chemin)
    return None if objet is None else objet.size


def url_de_lecture(chemin: str) -> str:
    """Une adresse de lecture signée, valable `DUREE_LECTURE`.

    ⚠️ Signée par l'API IAM avec le jeton du service (`serviceAccountTokenCreator`
    sur lui-même, posé par l'infra) : Cloud Run n'a pas de clé privée à lire.
    """
    import google.auth  # imports paresseux — cf. `_seau`
    from google.auth.transport import requests as transport

    identite, _ = google.auth.default()
    identite.refresh(transport.Request())
    return _seau().blob(chemin).generate_signed_url(
        version="v4", expiration=DUREE_LECTURE, method="GET",
        service_account_email=identite.service_account_email,
        access_token=identite.token)


def effacer(chemin: str) -> None:
    """Retire l'objet du seau. Un objet déjà absent n'est pas une erreur."""
    from google.api_core.exceptions import NotFound  # import paresseux

    try:
        _seau().blob(chemin).delete()
    except NotFound:
        pass


def chemins_du_seau() -> list[str]:
    """Tous les objets du seau — pour chercher ceux que plus aucune ligne ne nomme."""
    return [objet.name for objet in _seau().list_blobs()]


def effacer_sans_bruit(chemins: list[str]) -> None:
    """Retire des objets du seau APRÈS que la base a validé leur disparition.

    ⚠️ Un échec ici ne défait rien : la ligne n'existe plus, l'objet est orphelin.
    Il se JOURNALISE en erreur — une vidéo d'athlète qui traîne dans le seau sans
    que plus rien n'y mène doit se voir, pas se taire.
    """
    for chemin in chemins:
        try:
            effacer(chemin)
        except Exception:  # noqa: BLE001 — tout échec du stockage se journalise
            logger.exception("vidéo orpheline dans le seau : %s", chemin)

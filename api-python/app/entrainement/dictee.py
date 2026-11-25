"""La dictée : la voix du coach devient du texte, par Speech-to-Text de Google (Chirp 3).

Les noms de la bibliothèque du programme partent avec l'audio, comme vocabulaire à
reconnaître : « dips » plutôt que « deep ». C'est ce que la reconnaissance du
navigateur ne sait pas faire.

⚠️ CE QUI PART CHEZ GOOGLE : l'enregistrement et les noms de la bibliothèque,
traités dans la région multi-pays `eu`. Rien n'est gardé, ni l'audio ni le texte.
"""

from __future__ import annotations

import base64
import functools
import logging
from typing import Any

import google.auth
import google.auth.exceptions
import requests
from fastapi import status
from google.auth.transport.requests import AuthorizedSession

from app.socle.config import settings
from app.socle.erreurs import ErreurMetier

logger = logging.getLogger(__name__)

#: `chirp_3` n'est servi que par un point régional ; `eu` porte fr-FR et en-US.
REGION = "eu"
MODELE = "chirp_3"

#: Google refuse tout envoi au-delà de 60 secondes. Le front coupe l'écoute avant,
#: et envoie un WAV 16 kHz mono 16 bits : 60 s pèsent 1,92 Mo.
AUDIO_MAX = 2_000_000

#: Au-delà, Google rend `INVALID_ARGUMENT`. Chirp 3 ignore le `boost` : le
#: vocabulaire oriente la lecture, il ne se pondère pas.
PHRASES_MAX = 1000

#: Les mots du coach qui ne sont pas des exercices, par langue.
_MOTS_DU_COACH = {
    "fr-FR": ["incrément", "primaire", "secondaire", "tertiaire", "RPE"],
}


def phrases(vocabulaire: dict[str, list[str]], langue: str) -> list[str]:
    """Les mots à reconnaître : les noms de la bibliothèque, puis ceux du coach."""
    noms = sorted({nom for noms in vocabulaire.values() for nom in noms})
    return (noms + _MOTS_DU_COACH.get(langue, []))[:PHRASES_MAX]


@functools.lru_cache(maxsize=1)
def _session() -> AuthorizedSession:
    """La session HTTP du compte de service de brokkr, construite une fois : elle
    garde et renouvelle son jeton."""
    identifiants, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    return AuthorizedSession(identifiants)


def _reconnaitre(corps: dict[str, Any]) -> dict[str, Any]:
    """UN appel à Speech-to-Text. La seule fonction qui sort sur le réseau : les tests la remplacent."""
    url = (f"https://{REGION}-speech.googleapis.com/v2/projects/{settings.project_id}"
           f"/locations/{REGION}/recognizers/_:recognize")
    reponse = _session().post(url, json=corps, timeout=30)
    if not reponse.ok:
        # Le message de Google, jamais l'audio : c'est lui qui dit quoi corriger.
        logger.warning("speech-to-text %s : %s", reponse.status_code, reponse.text[:500])
    reponse.raise_for_status()
    return reponse.json()


def transcrire(audio: bytes, langue: str, vocabulaire: dict[str, list[str]]) -> str:
    """Le texte dit dans `audio`, vide s'il n'y a eu que du silence.

    Raises:
        ErreurMetier: `dictee_indisponible` (503) quand Google ne répond pas ou refuse.
    """
    corps = {
        "config": {
            "autoDecodingConfig": {},
            "languageCodes": [langue],
            "model": MODELE,
            "adaptation": {"phraseSets": [{"inlinePhraseSet": {
                "phrases": [{"value": p} for p in phrases(vocabulaire, langue)]}}]},
        },
        "content": base64.b64encode(audio).decode("ascii"),
    }
    try:
        reponse = _reconnaitre(corps)
    except (requests.RequestException, google.auth.exceptions.GoogleAuthError) as erreur:
        logger.warning("dictée indisponible : %s", type(erreur).__name__)
        raise ErreurMetier("dictee_indisponible", status.HTTP_503_SERVICE_UNAVAILABLE,
                           "La dictée ne répond pas pour le moment.") from erreur
    morceaux = (r["alternatives"][0].get("transcript", "").strip()
                for r in reponse.get("results", []) if r.get("alternatives"))
    return " ".join(m for m in morceaux if m)

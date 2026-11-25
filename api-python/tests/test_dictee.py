"""La dictée : l'audio du coach part chez Google avec le vocabulaire du programme.

L'appel réseau (`dictee._reconnaitre`) est remplacé : rien ne sort d'ici.
"""

from __future__ import annotations

import base64

import pytest
import requests

from app.entrainement import dictee
from app.socle.erreurs import ErreurMetier
from tests.test_generation_semaine import _AUTH, _P, _client

_SON = b"RIFF....WAVEfmt "


@pytest.fixture
def google(monkeypatch):
    """Remplace Google ; rend la liste des corps reçus."""
    recus: list[dict] = []

    def poser(reponse):
        def faux(corps):
            recus.append(corps)
            if isinstance(reponse, Exception):
                raise reponse
            return reponse
        monkeypatch.setattr(dictee, "_reconnaitre", faux)
        return recus
    return poser


def _dit(*morceaux: str) -> dict:
    return {"results": [{"alternatives": [{"transcript": m}]} for m in morceaux]}


def test_le_vocabulaire_du_programme_part_avec_l_audio(google):
    """MUTATION QUI ROUGIT : l'appel sans `adaptation` — Google lit « deep »
    là où le coach a dit « dips »."""
    recus = google(_dit("des dips en primaire"))
    texte = dictee.transcrire(_SON, "fr-FR", {"exercices": ["DIPS", "SQUAT"], "variantes": ["COMP", "DIPS"]})
    assert texte == "des dips en primaire"
    config = recus[0]["config"]
    assert config["model"] == "chirp_3" and config["languageCodes"] == ["fr-FR"]
    phrases = [p["value"] for p in config["adaptation"]["phraseSets"][0]["inlinePhraseSet"]["phrases"]]
    assert phrases[:3] == ["COMP", "DIPS", "SQUAT"]
    assert "incrément" in phrases
    assert base64.b64decode(recus[0]["content"]) == _SON


def test_les_mots_du_coach_suivent_la_langue_et_le_plafond_tient():
    assert "incrément" not in dictee.phrases({"exercices": ["DIPS"]}, "en-US")
    enorme = {"exercices": [f"EXERCICE {i:04}" for i in range(dictee.PHRASES_MAX + 50)]}
    assert len(dictee.phrases(enorme, "fr-FR")) == dictee.PHRASES_MAX


def test_les_morceaux_se_suivent_et_le_silence_rend_un_texte_vide(google):
    google(_dit("mardi tu ajoutes", " ", "trois fois huit"))
    assert dictee.transcrire(_SON, "fr-FR", {}) == "mardi tu ajoutes trois fois huit"
    google({})
    assert dictee.transcrire(_SON, "fr-FR", {}) == ""


def test_google_qui_refuse_est_une_dictee_indisponible(google):
    google(requests.HTTPError("400 INVALID_ARGUMENT"))
    with pytest.raises(ErreurMetier) as refus:
        dictee.transcrire(_SON, "fr-FR", {})
    assert refus.value.code == "dictee_indisponible" and refus.value.status_code == 503


def _dicter(monde, son: bytes = _SON, langue: str = "fr-FR"):
    return _client().post(f"/programs/{_P}/blocks/{monde['bloc']}/base/dictation?lang={langue}",
                          headers=_AUTH, files={"audio": ("dictee.wav", son, "audio/wav")})


def test_la_route_rend_le_texte_avec_la_bibliotheque_du_programme(monde, google):
    recus = google(_dit("des dips en primaire"))
    r = _dicter(monde)
    assert r.status_code == 200, r.text[:400]
    assert r.json() == {"text": "des dips en primaire"}
    phrases = [p["value"] for p in recus[0]["config"]["adaptation"]["phraseSets"][0]["inlinePhraseSet"]["phrases"]]
    assert "DIPS" in phrases


def test_une_dictee_trop_longue_ne_part_pas(monde, google):
    """MUTATION QUI ROUGIT : la garde de taille retirée — l'audio part chez Google."""
    recus = google(_dit("rien"))
    r = _dicter(monde, b"x" * (dictee.AUDIO_MAX + 1))
    assert r.status_code == 413 and r.json()["code"] == "dictee_trop_longue"
    assert recus == []


def test_une_langue_hors_liste_est_refusee(monde, google):
    recus = google(_dit("rien"))
    assert _dicter(monde, langue="de-DE").status_code == 422
    assert recus == []

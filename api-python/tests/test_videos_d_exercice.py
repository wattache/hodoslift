"""La vidéo de démonstration d'un exercice : une par couple (exercice, variantes).

Ce que ces specs gardent :

  1. LE COUPLE EXACT. La vidéo d'un exercice nu ne se lit pas sur une ligne à
     variante, et l'ordre ou la casse des variantes ne font pas deux couples.
  2. YOUTUBE SEUL, sous une seule forme en base, quelle que soit celle collée.
  3. Elle se pose, se remplace et se retire depuis la bibliothèque, par le staff
     de la structure ; une ligne la LIT, elle ne l'écrit pas.
"""

from sqlalchemy import text

from tests import test_natures_de_ligne as decor
from tests.conftest import AUTH, client_de
from tests.test_natures_de_ligne import _COACH, _KINE

#: Le même décor que les specs de nature : un programme, son coach, son kiné, son athlète.
arbre = decor.arbre

_ID = "dQw4w9WgXcQ"
_CANONIQUE = f"https://www.youtube.com/watch?v={_ID}"


def _entree(conn, nom: str, categorie: str = "exercices") -> str:
    return str(conn.execute(text(
        "SELECT id FROM library_entries WHERE name = :n AND category = CAST(:c AS library_category)"),
        {"n": nom, "c": categorie}).scalar())


def _poser(uid: str, entree: str, **corps):
    return client_de(uid).put(f"/library/entries/{entree}/video", headers=AUTH, json=corps)


def _videos_de(uid: str, nom: str) -> list[dict]:
    lue = client_de(uid).get("/library", headers=AUTH).json()
    return next(e for e in lue["exercices"] if e["name"] == nom).get("videos", [])


def _lignes(uid: str = _COACH) -> dict[str, dict]:
    """nom → ligne, telles que l'arbre les rend."""
    lu = client_de(uid).get("/programs/p1/training", headers=AUTH).json()
    return {l["name"]: l for m in lu["macros"] for b in m["blocks"] for w in b["weeks"]
            for s in w["sessions"] for l in s["exercises"]}


def test_une_video_se_pose_sous_une_seule_forme_et_se_lit_dans_la_bibliotheque(arbre):
    """Le kiné colle un lien court ; la base garde la forme canonique, et les
    variantes en clé — majuscules, triées.

    MUTATIONS QUI ROUGISSENT : l'adresse écrite telle quelle ; les variantes
    écrites telles quelles (deux couples pour une même combinaison)."""
    dips = _entree(arbre, "DIPS")
    r = _poser(_KINE, dips, url=f"https://youtu.be/{_ID}?t=12", variantes=["pause", "DS", "Pause "])
    assert r.status_code == 200, r.text[:300]
    assert _videos_de(_KINE, "DIPS") == [{"variantes": ["DS", "PAUSE"], "url": _CANONIQUE}]

    # La même combinaison, dans un autre ordre : c'est la MÊME vidéo, remplacée.
    autre = "https://www.youtube.com/watch?v=aaaaaaaaaaa"
    assert _poser(_COACH, dips, url="https://www.youtube.com/shorts/aaaaaaaaaaa", variantes=["DS", "PAUSE"]).status_code == 200
    assert _videos_de(_COACH, "DIPS") == [{"variantes": ["DS", "PAUSE"], "url": autre}]

    # `null` la retire.
    assert _poser(_COACH, dips, url=None, variantes=["pause", "ds"]).status_code == 200
    assert _videos_de(_COACH, "DIPS") == []


def test_une_ligne_lit_la_video_de_SON_couple_et_d_aucun_autre(arbre):
    """DIPS sans variante a sa vidéo ; une ligne « DIPS · PAUSE » ne la lit pas —
    la vidéo de l'exercice nu ne montre pas la variante.

    MUTATIONS QUI ROUGISSENT : la vidéo retrouvée par le nom seul ; la clé des
    variantes non calculée à la lecture (une ligne « PAUSE + DS » ne retrouve
    pas la vidéo de « DS + PAUSE »)."""
    dips = _entree(arbre, "DIPS")
    assert _poser(_COACH, dips, url=_CANONIQUE).status_code == 200
    assert _lignes()["DIPS"]["video"] == _CANONIQUE

    # Deux variantes, dans l'ordre où le coach les a cochées — pas celui de la clé.
    arbre.execute(text("UPDATE training_exercises SET variant = ARRAY['PAUSE', 'DS'] WHERE name = 'DIPS'"))
    assert _lignes()["DIPS"]["video"] is None

    assert _poser(_COACH, dips, url="https://youtu.be/bbbbbbbbbbb", variantes=["DS", "PAUSE"]).status_code == 200
    assert _lignes()["DIPS"]["video"] == "https://www.youtube.com/watch?v=bbbbbbbbbbb"
    # L'athlète la lit aussi : c'est pour lui qu'elle est là.
    assert _lignes("ath-1")["DIPS"]["video"] == "https://www.youtube.com/watch?v=bbbbbbbbbbb"


def test_seul_youtube_est_accepte(arbre):
    """MUTATION QUI ROUGIT : `adresse_youtube` qui laisse passer toute adresse."""
    dips = _entree(arbre, "DIPS")
    for adresse in ("https://vimeo.com/123456789", "https://www.youtube.com/@chaine", "pas une adresse",
                    "https://evil.example/watch?v=dQw4w9WgXcQ"):
        assert _poser(_COACH, dips, url=adresse).status_code == 422, adresse
    assert _videos_de(_COACH, "DIPS") == []


def test_une_video_ne_se_pose_que_sur_un_exercice_et_par_le_staff(arbre):
    """MUTATIONS QUI ROUGISSENT : le refus hors exercices retiré (la clé
    étrangère lève, en 500) ; `require_staff` retiré de la route."""
    arbre.execute(text("INSERT INTO library_entries (category, name) VALUES ('variantes', 'PAUSE')"))
    r = _poser(_COACH, _entree(arbre, "PAUSE", "variantes"), url=_CANONIQUE)
    assert r.status_code == 422, r.text[:300]
    assert r.json()["code"] == "video_hors_exercices"

    r = _poser("ath-1", _entree(arbre, "DIPS"), url=_CANONIQUE)
    assert r.status_code == 403, r.text[:300]


def test_renommer_l_exercice_emmene_ses_videos(arbre):
    """La vidéo tient à l'exercice par la clé étrangère de la bibliothèque : le
    renommer ne la laisse pas derrière.

    MUTATION QUI ROUGIT : la clé étrangère sans `ON UPDATE CASCADE` (le
    renommage est refusé, ou la vidéo reste sous l'ancien nom)."""
    dips = _entree(arbre, "DIPS")
    assert _poser(_COACH, dips, url=_CANONIQUE).status_code == 200
    r = client_de(_COACH).patch(f"/library/entries/{dips}", headers=AUTH, json={"name": "DIPS LESTES"})
    assert r.status_code == 200, r.text[:300]
    assert _videos_de(_COACH, "DIPS LESTES") == [{"variantes": [], "url": _CANONIQUE}]
    assert _lignes()["DIPS LESTES"]["video"] == _CANONIQUE

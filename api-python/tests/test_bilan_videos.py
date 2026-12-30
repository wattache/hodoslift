"""Les VIDÉOS de l'athlète sur un résultat de bilan — `docs/bilan-kine.md` §3.10.

⚠️ AUCUN OCTET NE PART SUR LE RÉSEAU : les fonctions de `videotheque` sont
remplacées. Une suite qui parlerait à un vrai seau y déposerait de vrais objets.

⚠️ CE QUE CES SPECS GARDENT, dans cet ordre :

  1. LA FRONTIÈRE D'ACCÈS. Une vidéo montre le corps de l'athlète en test : le
     coach en est exclu, comme du bilan — sur TOUTES les routes, lecture comprise.
  2. LE SEAU DIT VRAI, PAS LE CLIENT. Une vidéo n'est « arrivée » que si l'objet
     existe ; sa taille est celle du seau.
  3. RIEN NE TRAÎNE. Remplacer, retirer, supprimer le bilan : l'objet part du
     seau avec sa ligne.
  4. LE CHEMIN NE SORT JAMAIS. Ni dans le bilan, ni dans l'annonce.
"""

import pytest
from sqlalchemy import text

from app.kine import videotheque
from tests.conftest import AUTH

_AUTH = AUTH
_ATH = "aaaaaaaa-1111-1111-1111-111111111111"
_AUTRE = "bbbbbbbb-2222-2222-2222-222222222222"
_ORIGINE = "https://app.hodoslift.com"


@pytest.fixture
def monde(pg):
    """Un athlète, son coach, son kiné, un intrus, un second athlète — et un
    modèle à deux tests : l'un demande face et profil, l'autre ne demande rien."""
    pg.execute(text("INSERT INTO users (uid, email) VALUES "
                    "('coach-1','c@x.fr'), ('kine-1','k@x.fr'), "
                    "('uid-1','a@x.fr'), ('uid-2','b@x.fr'), ('intrus','i@x.fr')"))
    pg.execute(text("INSERT INTO coaches (uid) VALUES ('coach-1')"))
    pg.execute(text("INSERT INTO kines (uid) VALUES ('kine-1')"))
    pg.execute(text(
        "INSERT INTO athletes (id, legacy_id, coach_uid, kine_uid, user_uid, first_name) "
        "VALUES (CAST(:a AS uuid),'a1','coach-1','kine-1','uid-1','A'), "
        "       (CAST(:b AS uuid),'a2','coach-1','kine-1','uid-2','B')"),
        {"a": _ATH, "b": _AUTRE})
    mid = pg.execute(text(
        "INSERT INTO bilan_modeles (nom) VALUES ('Bilan test') RETURNING id")).scalar()
    rid = pg.execute(text(
        "INSERT INTO bilan_rubriques (modele_id, libelle, ordre) "
        "VALUES (:m, 'Tests généraux', 0) RETURNING id"), {"m": mid}).scalar()
    for ordre, (libelle, vues) in enumerate([("Squat overhead", ["face", "profil"]),
                                             ("Sans vidéo", [])]):
        pg.execute(text(
            "INSERT INTO bilan_tests (rubrique_id, libelle, vues, ordre) "
            "VALUES (:r, :l, :v, :o)"), {"r": rid, "l": libelle, "v": vues, "o": ordre})
    return {"pg": pg, "modele": str(mid)}


@pytest.fixture
def seau(monkeypatch):
    """Le seau remplacé : il note ce qu'on lui demande, et « contient » ce que le
    test y dépose (`seau["objets"][chemin] = taille`)."""
    etat = {"envois": [], "objets": {}, "effaces": [], "signes": []}

    def ouvrir(chemin, content_type, origine):
        etat["envois"].append({"chemin": chemin, "type": content_type, "origine": origine})
        return f"https://envoi.test/{chemin}"

    def effacer(chemin):
        etat["effaces"].append(chemin)
        etat["objets"].pop(chemin, None)

    def signer(chemin):
        etat["signes"].append(chemin)
        return f"https://lecture.test/{chemin}?signature=x"

    monkeypatch.setattr(videotheque, "ouvrir_un_envoi", ouvrir)
    monkeypatch.setattr(videotheque, "taille_ou_none", lambda chemin: etat["objets"].get(chemin))
    monkeypatch.setattr(videotheque, "url_de_lecture", signer)
    monkeypatch.setattr(videotheque, "effacer", effacer)
    return etat


def _bilan(client, monde, athlete="a1") -> dict:
    r = client.post(f"/athletes/{athlete}/bilans", headers=_AUTH,
                    json={"date": "2026-11-29", "modeleId": monde["modele"]})
    assert r.status_code == 201, r.text[:300]
    return r.json()


def _resultat(bilan: dict, libelle: str = "Squat overhead") -> dict:
    return next(r for r in bilan["resultats"] if r["testLibelle"] == libelle)


def _base(bilan: dict, resultat: dict, athlete="a1") -> str:
    return f"/athletes/{athlete}/bilans/{bilan['id']}/resultats/{resultat['id']}/videos"


def _annoncer(client, bilan, resultat, vue="face", type_="video/mp4", **entetes):
    return client.post(_base(bilan, resultat), headers={**_AUTH, **entetes},
                       json={"vue": vue, "contentType": type_})


def _arrivee(client, seau, bilan, resultat, video, taille=18_000_000) -> dict:
    """Dépose l'objet dans le seau, puis fait constater l'arrivée."""
    seau["objets"][seau["envois"][-1]["chemin"]] = taille
    r = client.post(f"{_base(bilan, resultat)}/{video['id']}/arrivee", headers=_AUTH)
    assert r.status_code == 200, r.text[:300]
    return r.json()


def _lignes(monde) -> list:
    return monde["pg"].execute(text(
        "SELECT id, vue, chemin, taille, envoyee_le FROM bilan_resultat_videos "
        "ORDER BY cree_le")).mappings().all()


# --------------------------------------------------------------------------- #
# LA FRONTIÈRE D'ACCÈS
# --------------------------------------------------------------------------- #

_NB_OPERATIONS = 4


def _operations(bilan, resultat, video) -> list:
    base = _base(bilan, resultat)
    return [
        ("post", base, {"vue": "profil", "contentType": "video/mp4"}),
        ("post", f"{base}/{video['id']}/arrivee", None),
        ("get", f"{base}/{video['id']}/lecture", None),
        ("delete", f"{base}/{video['id']}", None),
    ]


@pytest.mark.parametrize("uid", ["coach-1", "intrus"])
@pytest.mark.parametrize("i", range(_NB_OPERATIONS))
def test_NI_LE_COACH_NI_UN_INTRUS_sur_AUCUNE_route(auth_as, monde, seau, uid, i):
    """⚠️ `coach-1` gère cet athlète : il lit sa prog et son suivi. Il ne voit pas
    ses vidéos de bilan — ni ne les annonce, ni ne les retire.

    Une vraie vidéo ARRIVÉE existe avant l'appel : sans elle, la route rendrait
    404 ou 409 avant d'atteindre l'autorisation, et le test passerait pour une
    raison qui n'a rien à voir."""
    athlete = auth_as(uid="uid-1")
    bilan = _bilan(athlete, monde)
    resultat = _resultat(bilan)
    video = _annoncer(athlete, bilan, resultat).json()["video"]
    _arrivee(athlete, seau, bilan, resultat, video)
    assert len(_operations(bilan, resultat, video)) == _NB_OPERATIONS
    signes_avant = len(seau["signes"])

    client = auth_as(uid=uid)
    methode, url, corps = _operations(bilan, resultat, video)[i]
    r = client.request(methode, url, headers=_AUTH, json=corps)
    assert r.status_code == 403, f"{methode} {url} → {r.status_code}"
    assert len(_lignes(monde)) == 1 and seau["effaces"] == []
    assert len(seau["signes"]) == signes_avant, "aucune adresse n'a été signée pour lui"


@pytest.mark.parametrize("uid", ["uid-1", "kine-1"])
def test_L_ATHLÈTE_et_SON_KINÉ_envoient_et_regardent(auth_as, monde, seau, uid):
    client = auth_as(uid=uid)
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    video = _annoncer(client, bilan, resultat).json()["video"]
    _arrivee(client, seau, bilan, resultat, video)
    r = client.get(f"{_base(bilan, resultat)}/{video['id']}/lecture", headers=_AUTH)
    assert r.status_code == 200, r.text[:200]
    assert r.json() == {"url": f"https://lecture.test/{seau['envois'][0]['chemin']}?signature=x"}


def test_la_vidéo_d_un_AUTRE_athlète_est_introuvable(auth_as, monde, seau):
    """⚠️ L'appartenance fait partie de la RECHERCHE : `uid-2` passe la garde sur
    SON adresse, et n'y trouve pas le bilan de `a1`."""
    athlete = auth_as(uid="uid-1")
    bilan = _bilan(athlete, monde)
    resultat = _resultat(bilan)
    video = _annoncer(athlete, bilan, resultat).json()["video"]
    _arrivee(athlete, seau, bilan, resultat, video)

    autre = auth_as(uid="uid-2")
    r = autre.get(f"{_base(bilan, resultat, athlete='a2')}/{video['id']}/lecture", headers=_AUTH)
    assert r.status_code == 404 and r.json()["code"] == "bilan_introuvable"
    assert seau["signes"] == []


def test_une_vidéo_ne_se_lit_PAS_par_un_autre_résultat(auth_as, monde, seau):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat, voisin = _resultat(bilan), _resultat(bilan, "Sans vidéo")
    video = _annoncer(client, bilan, resultat).json()["video"]
    _arrivee(client, seau, bilan, resultat, video)

    r = client.get(f"{_base(bilan, voisin)}/{video['id']}/lecture", headers=_AUTH)
    assert r.status_code == 404 and r.json()["code"] == "video_introuvable"
    r = client.delete(f"{_base(bilan, voisin)}/{video['id']}", headers=_AUTH)
    assert r.status_code == 404
    assert len(_lignes(monde)) == 1 and seau["effaces"] == []


# --------------------------------------------------------------------------- #
# L'ANNONCE
# --------------------------------------------------------------------------- #

def test_ANNONCER_rend_une_adresse_d_envoi_et_PAS_le_chemin(auth_as, monde, seau):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    r = _annoncer(client, bilan, resultat, type_="video/quicktime")
    assert r.status_code == 201, r.text[:300]
    corps = r.json()
    assert set(corps) == {"video", "urlEnvoi"}
    assert set(corps["video"]) == {"id", "vue", "envoyeeLe", "taille"}
    assert corps["video"] == {"id": corps["video"]["id"], "vue": "face",
                              "envoyeeLe": None, "taille": None}

    envoi = seau["envois"][0]
    assert corps["urlEnvoi"] == f"https://envoi.test/{envoi['chemin']}"
    assert envoi["type"] == "video/quicktime"
    # Le chemin est FABRIQUÉ par le serveur, rangé sous l'athlète et le bilan.
    assert envoi["chemin"].startswith(f"athletes/{_ATH}/bilans/{bilan['id']}/")

    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH)
    assert _resultat(relu.json())["videos"] == [corps["video"]]
    assert envoi["chemin"] not in relu.text and "chemin" not in relu.text


@pytest.mark.parametrize("libelle, vue", [("Squat overhead", "dos"), ("Sans vidéo", "face")])
def test_un_angle_NON_DEMANDÉ_est_refusé(auth_as, monde, seau, libelle, vue):
    """C'est l'INSTANTANÉ du résultat qui dit les angles demandés."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    r = _annoncer(client, bilan, _resultat(bilan, libelle), vue=vue)
    assert r.status_code == 422 and r.json()["code"] == "vue_non_demandee"
    assert seau["envois"] == [] and _lignes(monde) == []


@pytest.mark.parametrize("type_", ["image/png", "application/pdf", "video/", "text/html"])
def test_seule_une_VIDÉO_s_annonce(auth_as, monde, seau, type_):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    r = _annoncer(client, bilan, _resultat(bilan), type_=type_)
    assert r.status_code == 422
    assert seau["envois"] == [] and _lignes(monde) == []


def test_l_origine_du_navigateur_ACCOMPAGNE_l_ouverture_de_la_session(auth_as, monde, seau):
    """⚠️ SANS ELLE, L'ENVOI ABOUTIT ET LE NAVIGATEUR CROIT À UN ÉCHEC. Le seau ne
    rend sa dernière réponse lisible que depuis l'origine donnée à l'ouverture de
    la session (mesuré sur le vrai seau). C'est donc celle de la requête qui
    part au stockage, telle quelle — et rien quand il n'y en a pas."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    assert _annoncer(client, bilan, resultat, vue="face", Origin=_ORIGINE).status_code == 201
    assert _annoncer(client, bilan, resultat, vue="profil").status_code == 201
    assert [e["origine"] for e in seau["envois"]] == [_ORIGINE, None]


def test_PLUSIEURS_envois_en_même_temps_sur_des_angles_différents(auth_as, monde, seau):
    """Deux annonces sans attendre la fin de la première : deux lignes « en cours »,
    rendues dans l'ordre face, profil, quel que soit l'ordre d'annonce."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    profil = _annoncer(client, bilan, resultat, vue="profil").json()["video"]
    face = _annoncer(client, bilan, resultat, vue="face").json()["video"]
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert _resultat(relu)["videos"] == [face, profil]
    assert seau["effaces"] == []


# --------------------------------------------------------------------------- #
# L'ARRIVÉE — le seau dit vrai, pas le client
# --------------------------------------------------------------------------- #

def test_une_vidéo_n_est_ARRIVÉE_que_si_le_seau_la_porte(auth_as, monde, seau):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    video = _annoncer(client, bilan, resultat).json()["video"]
    base = f"{_base(bilan, resultat)}/{video['id']}"

    r = client.post(f"{base}/arrivee", headers=_AUTH)
    assert r.status_code == 409 and r.json()["code"] == "video_pas_arrivee"
    assert _lignes(monde)[0]["envoyee_le"] is None
    # Et tant qu'elle n'est pas arrivée, elle ne se lit pas.
    r = client.get(f"{base}/lecture", headers=_AUTH)
    assert r.status_code == 409 and r.json()["code"] == "video_pas_arrivee"
    assert seau["signes"] == []

    arrivee = _arrivee(client, seau, bilan, resultat, video, taille=412_000_000)
    assert arrivee["taille"] == 412_000_000, "la taille LUE dans le seau"
    assert arrivee["envoyeeLe"] is not None and arrivee["id"] == video["id"]
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert _resultat(relu)["videos"] == [arrivee]


# --------------------------------------------------------------------------- #
# RIEN NE TRAÎNE DANS LE SEAU
# --------------------------------------------------------------------------- #

def test_REMPLACER_un_angle_efface_l_ancienne_vidéo_du_seau(auth_as, monde, seau):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    premiere = _annoncer(client, bilan, resultat).json()["video"]
    _arrivee(client, seau, bilan, resultat, premiere)
    ancien = seau["envois"][0]["chemin"]

    seconde = _annoncer(client, bilan, resultat).json()["video"]
    lignes = _lignes(monde)
    assert len(lignes) == 1, "un angle ne porte qu'une vidéo"
    assert lignes[0]["chemin"] == seau["envois"][1]["chemin"] != ancien
    assert seau["effaces"] == [ancien]
    # Elle repart « en cours » : la taille de l'ancienne ne lui est pas prêtée.
    assert seconde["envoyeeLe"] is None and seconde["taille"] is None


def test_RETIRER_une_vidéo_efface_sa_ligne_ET_son_fichier(auth_as, monde, seau):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    video = _annoncer(client, bilan, resultat).json()["video"]
    _arrivee(client, seau, bilan, resultat, video)

    r = client.delete(f"{_base(bilan, resultat)}/{video['id']}", headers=_AUTH)
    assert r.status_code == 204
    assert _lignes(monde) == [] and seau["effaces"] == [seau["envois"][0]["chemin"]]
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert _resultat(relu)["videos"] == []


def test_SUPPRIMER_le_bilan_efface_ses_vidéos_du_seau(auth_as, monde, seau):
    """⚠️ Les lignes tombent par cascade, mais le seau n'en sait rien : sans ce
    geste, des vidéos d'athlète resteraient dans le seau sans que rien n'y mène."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    for vue in ("face", "profil"):
        _arrivee(client, seau, bilan, resultat,
                 _annoncer(client, bilan, resultat, vue=vue).json()["video"])
    # Un SECOND bilan garde les siennes : seules celles du bilan supprimé partent.
    autre = _bilan(client, monde)
    _annoncer(client, autre, _resultat(autre))

    assert client.delete(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).status_code == 200
    assert sorted(seau["effaces"]) == sorted(e["chemin"] for e in seau["envois"][:2])
    assert [l["chemin"] for l in _lignes(monde)] == [seau["envois"][2]["chemin"]]


def test_un_fichier_qui_ne_s_efface_pas_ne_fait_PAS_tomber_le_geste(
        auth_as, monde, seau, monkeypatch, caplog):
    """La ligne est déjà partie : l'échec du seau se JOURNALISE en erreur, il ne
    se transforme pas en 500 sur un geste qui a réussi en base."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    video = _annoncer(client, bilan, resultat).json()["video"]

    def panne(chemin):
        raise RuntimeError("seau injoignable")
    monkeypatch.setattr(videotheque, "effacer", panne)

    r = client.delete(f"{_base(bilan, resultat)}/{video['id']}", headers=_AUTH)
    assert r.status_code == 204 and _lignes(monde) == []
    orphelines = [e for e in caplog.records
                  if e.levelname == "ERROR" and "orpheline" in e.getMessage()]
    assert len(orphelines) == 1 and seau["envois"][0]["chemin"] in orphelines[0].getMessage()


# --------------------------------------------------------------------------- #
# UN BILAN FINALISÉ NE BOUGE PLUS
# --------------------------------------------------------------------------- #

def _finaliser(client, bilan) -> None:
    for resultat in bilan["resultats"]:
        assert client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{resultat['id']}",
                            headers=_AUTH, json={"ressenti": "ras"}).status_code == 200
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH,
                     json={"statut": "finalise"})
    assert r.status_code == 200, r.text[:200]


def test_un_bilan_FINALISÉ_ne_reçoit_ni_ne_perd_de_vidéo(auth_as, monde, seau):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    video = _annoncer(client, bilan, resultat).json()["video"]
    _arrivee(client, seau, bilan, resultat, video)
    _finaliser(client, bilan)

    for r in (_annoncer(client, bilan, resultat, vue="profil"),
              _annoncer(client, bilan, resultat, vue="face"),
              client.delete(f"{_base(bilan, resultat)}/{video['id']}", headers=_AUTH)):
        assert r.status_code == 409 and r.json()["code"] == "bilan_deja_finalise"
    assert len(seau["envois"]) == 1 and seau["effaces"] == [] and len(_lignes(monde)) == 1
    # Elle se regarde toujours.
    assert client.get(f"{_base(bilan, resultat)}/{video['id']}/lecture",
                      headers=_AUTH).status_code == 200


def test_une_arrivée_se_constate_même_APRÈS_la_finalisation(auth_as, monde, seau):
    """Un envoi lancé avant la finalisation peut finir après : constater est un
    fait, pas une modification."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    video = _annoncer(client, bilan, resultat).json()["video"]
    _finaliser(client, bilan)
    assert _arrivee(client, seau, bilan, resultat, video)["envoyeeLe"] is not None


# --------------------------------------------------------------------------- #
# LE STOCKAGE QUI NE RÉPOND PAS
# --------------------------------------------------------------------------- #

def test_sans_seau_configuré_l_annonce_rend_503_et_n_écrit_RIEN(auth_as, monde):
    """Sans la fixture `seau` : en tests comme en local, aucun seau n'est nommé.
    L'annonce ne doit pas laisser une ligne « en cours » que rien ne remplira."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    r = _annoncer(client, bilan, _resultat(bilan))
    assert r.status_code == 503 and r.json()["code"] == "videotheque_indisponible"
    assert _lignes(monde) == []


def test_un_remplacement_qui_échoue_GARDE_l_ancienne_vidéo(auth_as, monde, seau, monkeypatch):
    """⚠️ La session s'ouvre AVANT d'écrire : si le stockage tombe au moment de
    remplacer, l'athlète garde la vidéo qu'il avait."""
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    video = _annoncer(client, bilan, resultat).json()["video"]
    arrivee = _arrivee(client, seau, bilan, resultat, video)

    def panne(*_):
        raise RuntimeError("seau injoignable")
    monkeypatch.setattr(videotheque, "ouvrir_un_envoi", panne)

    assert _annoncer(client, bilan, resultat).status_code == 503
    assert seau["effaces"] == []
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert _resultat(relu)["videos"] == [arrivee]


# --------------------------------------------------------------------------- #
# ENTRE L'OUVERTURE DE L'ENVOI ET L'ÉCRITURE — le stockage répond en secondes
# --------------------------------------------------------------------------- #

def _pendant_l_ouverture(monkeypatch, geste) -> None:
    """Joue `geste` une fois, pendant que le stockage ouvre l'envoi."""
    ouvrir, restants = videotheque.ouvrir_un_envoi, [geste]

    def ouvrir_puis(*args):
        while restants:
            restants.pop()()
        return ouvrir(*args)

    monkeypatch.setattr(videotheque, "ouvrir_un_envoi", ouvrir_puis)


def test_finalisé_PENDANT_l_ouverture_le_bilan_garde_sa_vidéo(auth_as, monde, seau, monkeypatch):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    _annoncer(client, bilan, resultat)
    _pendant_l_ouverture(monkeypatch, lambda: _finaliser(client, bilan))
    r = _annoncer(client, bilan, resultat)
    assert (r.status_code, r.json()["code"]) == (409, "bilan_deja_finalise")
    assert [ligne["chemin"] for ligne in _lignes(monde)] == [seau["envois"][0]["chemin"]]
    assert seau["effaces"] == []


def test_deux_remplacements_croisés_ne_laissent_aucun_fichier_orphelin(auth_as, monde, seau, monkeypatch):
    client = auth_as(uid="uid-1")
    bilan = _bilan(client, monde)
    resultat = _resultat(bilan)
    _pendant_l_ouverture(monkeypatch, lambda: _annoncer(client, bilan, resultat))
    assert _annoncer(client, bilan, resultat).status_code == 201
    [garde] = [ligne["chemin"] for ligne in _lignes(monde)]
    assert sorted(seau["effaces"] + [garde]) == sorted(e["chemin"] for e in seau["envois"])

"""LES NOTIFICATIONS PUSH — « me prévenir quand mon coach génère une semaine » (28/09).

Ce que ces specs gardent :
  1. L'abonnement de l'appelant s'enregistre et se retire, par navigateur.
  2. Générer une semaine PRÉVIENT l'athlète du programme — et personne d'autre,
     et jamais l'auteur lui-même (le coach-athlète qui se programme).
  3. Un effet, pas l'acte : un service de push qui refuse ne fait pas échouer la
     génération, et un endpoint parti (410) est retiré.
  4. Sans clés VAPID, rien ne part et rien ne casse.
"""
import json
import threading
import time

import pytest
from fastapi.testclient import TestClient
from pywebpush import WebPushException
from sqlalchemy import text

from app.notifications import metier_push
from app.socle.config import settings
from tests.test_generation_semaine import _base, _generer, _poser_la_base, _principe
from tests.conftest import client_de, AUTH

_AUTH = AUTH
_ENDPOINT = "https://push.example.test/abonnement/1"
_ABONNEMENT = {"endpoint": _ENDPOINT, "keys": {"p256dh": "clef-p256dh", "auth": "clef-auth"}}


def _client(uid: str) -> TestClient:
    return client_de(uid, email=f"{uid}@x.fr")


def _abonnements(pg, uid: str) -> list[str]:
    return [r[0] for r in pg.execute(text("SELECT endpoint FROM push_subscriptions WHERE uid = :u"), {"u": uid})]


@pytest.fixture
def vapid(monkeypatch):
    """Des clés posées, et un envoi capturé — jamais de réseau ici."""
    monkeypatch.setattr(settings, "vapid_private_key", "privee")
    monkeypatch.setattr(settings, "vapid_public_key", "publique")
    envois: list[dict] = []
    monkeypatch.setattr(metier_push, "_envoyer", lambda **kw: envois.append(kw))
    return envois


# --------------------------------------------------------------------------- #
# L'ABONNEMENT
# --------------------------------------------------------------------------- #

def test_s_abonner_puis_se_retirer(pg):
    c = _client("laura")
    assert c.post("/users/me/push", json=_ABONNEMENT, headers=_AUTH).status_code == 200
    assert _abonnements(pg, "laura") == [_ENDPOINT]
    # Idempotent : le même navigateur qui se réabonne ne crée pas de doublon.
    assert c.post("/users/me/push", json=_ABONNEMENT, headers=_AUTH).status_code == 200
    assert _abonnements(pg, "laura") == [_ENDPOINT]

    assert c.post("/users/me/push/retrait", json={"endpoint": _ENDPOINT}, headers=_AUTH).status_code == 200
    assert _abonnements(pg, "laura") == []


def test_le_meme_appareil_sous_un_autre_compte_change_de_main(pg):
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _client("nico").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    assert _abonnements(pg, "laura") == []
    assert _abonnements(pg, "nico") == [_ENDPOINT]


def test_un_abonnement_sans_cles_est_refuse(pg):
    r = _client("laura").post("/users/me/push", json={"endpoint": _ENDPOINT, "keys": {"p256dh": "x"}}, headers=_AUTH)
    assert r.status_code == 422


def test_la_cle_publique_est_nulle_sans_configuration(pg, monkeypatch):
    monkeypatch.setattr(settings, "vapid_public_key", "")
    assert _client("laura").get("/push/vapid", headers=_AUTH).json() == {"clePublique": None}
    monkeypatch.setattr(settings, "vapid_public_key", "publique")
    assert _client("laura").get("/push/vapid", headers=_AUTH).json() == {"clePublique": "publique"}


# --------------------------------------------------------------------------- #
# LA GÉNÉRATION PRÉVIENT L'ATHLÈTE
# --------------------------------------------------------------------------- #

def _lier_un_compte(pg, uid: str) -> None:
    pg.execute(text("INSERT INTO users (uid, email) VALUES (:u, :e) ON CONFLICT (uid) DO NOTHING"), {"u": uid, "e": f"{uid}@x.fr"})
    pg.execute(text("UPDATE athletes SET user_uid = :u WHERE id = '11111111-1111-1111-1111-111111111111'"), {"u": uid})


def test_generer_une_semaine_previent_l_athlete_du_programme(monde, vapid):
    """MUTATION QUI ROUGIT : retirer l'appel à `notifier_nouvelle_semaine` de
    `generate_week` — la semaine se génère, personne n'est prévenu."""
    _lier_un_compte(monde["pg"], "laura")
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))

    assert _generer(monde).status_code == 201
    assert len(vapid) == 1
    assert vapid[0]["subscription_info"]["endpoint"] == _ENDPOINT
    assert vapid[0]["vapid_private_key"] == "privee"
    assert "semaine 1" in vapid[0]["data"]


def test_la_semaine_ne_s_annonce_qu_une_fois_quand_le_coach_et_le_kine_la_generent(monde, vapid):
    """Chacun génère ses lignes dans la semaine 1 ; elle ne NAÎT qu'une fois, à la
    première génération. La seconde y ajoute des lignes sans réveiller l'athlète.

    MUTATION QUI ROUGIT : `notifier_nouvelle_semaine` appelé à chaque génération."""
    pg = monde["pg"]
    _lier_un_compte(pg, "laura")
    pg.execute(text("INSERT INTO users (uid, email) VALUES ('kine-1','k@x.fr')"))
    pg.execute(text("INSERT INTO kines (uid) VALUES ('kine-1')"))
    pg.execute(text("UPDATE athletes SET kine_uid = 'kine-1'"))
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(daySplit=[{"day": "J1", "tiers": {"SQUAT": 1}}], selectedPrincipaux=["SQUAT"],
                                principles=[_principe("SQUAT", 1)]))
    # ⚠️ `_client` pose l'identité pour TOUS les clients : on le rappelle avant chaque appel.
    assert _client("kine-1").put(f"/programs/p1/blocks/{monde['bloc']}/base", headers=_AUTH, json={"base": _base(
        accessories=[{**_principe("LEG CURL", 1), "day": "J1", "groupId": "", "kind": "rehab"}])}).status_code == 200

    assert _generer(monde).status_code == 201
    assert _client("kine-1").post(f"/programs/p1/blocks/{monde['bloc']}/generate-week",
                                  headers=_AUTH).status_code == 201
    assert pg.execute(text("SELECT count(*) FROM training_exercises")).scalar() == 2
    assert len(vapid) == 1


def test_l_athlete_est_prevenu_dans_sa_langue(monde, vapid):
    """FRE-228 : la langue choisie dans l'app (`preferences.langue`) est celle du
    push. MUTATION QUI ROUGIT : envoyer le français à tout le monde."""
    _lier_un_compte(monde["pg"], "laura")
    monde["pg"].execute(text("UPDATE users SET preferences = '{\"langue\": \"pl\"}' WHERE uid = 'laura'"))
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))

    assert _generer(monde).status_code == 201
    assert json.loads(vapid[0]["data"]) == {"titre": "Nowy tydzień", "corps": "Twój trener właśnie przygotował tydzień 1.", "url": "/training"}


def test_la_semaine_suivante_previent_aussi_avec_son_numero(monde, vapid):
    _lier_un_compte(monde["pg"], "laura")
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))
    assert _generer(monde).status_code == 201
    r = _client("coach-1").post(f"/programs/p1/blocks/{monde['bloc']}/next-week", headers=_AUTH)
    assert r.status_code == 201, r.text[:200]
    assert [e["data"] for e in vapid][-1].count("semaine 2") == 1


def test_le_coach_athlete_qui_se_programme_n_est_pas_prevenu(monde, vapid):
    """Le rôle combiné : William est coach ET athlète. Générer SA semaine ne le
    notifie pas de ce qu'il vient de faire."""
    _lier_un_compte(monde["pg"], "coach-1")
    _client("coach-1").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))
    assert _generer(monde).status_code == 201
    assert vapid == []


def test_un_athlete_sans_compte_ou_sans_abonnement_ne_recoit_rien_et_rien_ne_casse(monde, vapid):
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))
    assert _generer(monde).status_code == 201
    assert vapid == []


# --------------------------------------------------------------------------- #
# UN EFFET, PAS L'ACTE
# --------------------------------------------------------------------------- #

class _Reponse:
    def __init__(self, status_code: int) -> None:
        self.status_code = status_code


def test_un_service_de_push_qui_refuse_ne_fait_pas_echouer_la_generation(monde, monkeypatch):
    monkeypatch.setattr(settings, "vapid_private_key", "privee")
    monkeypatch.setattr(settings, "vapid_public_key", "publique")

    def refuse(**kw):
        raise WebPushException("boom", response=_Reponse(500))
    monkeypatch.setattr(metier_push, "_envoyer", refuse)
    _lier_un_compte(monde["pg"], "laura")
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))

    assert _generer(monde).status_code == 201
    # L'abonnement reste : un 500 n'est pas un endpoint parti.
    assert _abonnements(monde["pg"], "laura") == [_ENDPOINT]


def test_un_endpoint_parti_est_retire(monde, monkeypatch):
    """MUTATION QUI ROUGIT : ne pas distinguer 410 des autres refus."""
    monkeypatch.setattr(settings, "vapid_private_key", "privee")
    monkeypatch.setattr(settings, "vapid_public_key", "publique")

    def parti(**kw):
        raise WebPushException("gone", response=_Reponse(410))
    monkeypatch.setattr(metier_push, "_envoyer", parti)
    _lier_un_compte(monde["pg"], "laura")
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))

    assert _generer(monde).status_code == 201
    assert _abonnements(monde["pg"], "laura") == []


def test_chaque_envoi_a_une_echeance(monde, vapid):
    """L'envoi part avant la réponse au coach : sans échéance, un service de push
    qui ne répond pas fige « semaine suivante », et le coach qui reclique crée une
    seconde semaine. MUTATION QUI ROUGIT : appeler `webpush` sans `timeout`."""
    _lier_un_compte(monde["pg"], "laura")
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))

    assert _generer(monde).status_code == 201
    assert 0 < vapid[0].get("timeout", 0) <= 10


def test_un_appareil_injoignable_n_empeche_pas_les_autres(monde, monkeypatch):
    """Une échéance dépassée lève `requests.Timeout`, pas `WebPushException`.
    MUTATION QUI ROUGIT : ne rattraper que `WebPushException` — le premier
    appareil muet prive tous les suivants de leur notification."""
    import requests

    monkeypatch.setattr(settings, "vapid_private_key", "privee")
    monkeypatch.setattr(settings, "vapid_public_key", "publique")
    recus: list[str] = []

    def envoyer(**kw):
        if kw["subscription_info"]["endpoint"] == _ENDPOINT:
            raise requests.Timeout("muet")
        recus.append(kw["subscription_info"]["endpoint"])
    monkeypatch.setattr(metier_push, "_envoyer", envoyer)
    _lier_un_compte(monde["pg"], "laura")
    autre = {**_ABONNEMENT, "endpoint": "https://push.example.test/abonnement/2"}
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _client("laura").post("/users/me/push", json=autre, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))

    assert _generer(monde).status_code == 201
    assert recus == [autre["endpoint"]]
    # Muet n'est pas parti : l'abonnement reste.
    assert set(_abonnements(monde["pg"], "laura")) == {_ENDPOINT, autre["endpoint"]}


def _abonner(pg, uid: str, n: int) -> None:
    pg.execute(text("INSERT INTO users (uid, email) VALUES (:u, :u || '@x.fr') ON CONFLICT DO NOTHING"), {"u": uid})
    pg.execute(text("INSERT INTO push_subscriptions (endpoint, uid, p256dh, auth, created_at) "
                    "SELECT 'https://push.example.test/' || i, :u, 'c', 'a', now() + i * interval '1 second' "
                    "  FROM generate_series(1, :n) i"), {"u": uid, "n": n})


def test_des_cles_illisibles_n_empechent_pas_les_autres_appareils(pg, monkeypatch, vapid):
    """`pywebpush` lève une `ValueError` nue sur une clé mal formée.
    MUTATION QUI ROUGIT : ne rattraper que les erreurs de réseau et de service."""
    recus: list[str] = []

    def envoyer(**kw):
        if kw["subscription_info"]["endpoint"].endswith("/1"):
            raise ValueError("Incorrect padding")
        recus.append(kw["subscription_info"]["endpoint"])
    monkeypatch.setattr(metier_push, "_envoyer", envoyer)
    _abonner(pg, "laura", 2)

    assert metier_push.envoyer("laura", titre="t", corps="c", url="/") == 1
    assert recus == ["https://push.example.test/2"]


def test_l_envoi_entier_a_une_echeance_quel_que_soit_le_nombre_d_appareils(pg, monkeypatch, vapid):
    """Le coach attend la réponse : dix appareils muets ne coûtent pas dix
    échéances. MUTATION QUI ROUGIT : envoyer l'un après l'autre."""
    fin = threading.Event()
    monkeypatch.setattr(metier_push, "_envoyer", lambda **kw: fin.wait(5))
    monkeypatch.setattr(metier_push, "_ECHEANCE_TOTALE_S", 0.3)
    _abonner(pg, "laura", 4)

    depart = time.monotonic()
    try:
        assert metier_push.envoyer("laura", titre="t", corps="c", url="/") == 0
        assert time.monotonic() - depart < 2
    finally:
        fin.set()


def test_on_ne_pousse_qu_aux_appareils_les_plus_recents(pg, vapid):
    """Un compte qui accumule des abonnements ne multiplie pas les envois."""
    _abonner(pg, "laura", metier_push._APPAREILS_MAX + 5)
    metier_push.envoyer("laura", titre="t", corps="c", url="/")
    touches = {e["subscription_info"]["endpoint"].rsplit("/", 1)[1] for e in vapid}
    assert touches == {str(i) for i in range(6, metier_push._APPAREILS_MAX + 6)}


def test_sans_cles_vapid_rien_ne_part(monde, monkeypatch):
    monkeypatch.setattr(settings, "vapid_private_key", "")
    monkeypatch.setattr(settings, "vapid_public_key", "")
    envois: list[dict] = []
    monkeypatch.setattr(metier_push, "_envoyer", lambda **kw: envois.append(kw))
    _lier_un_compte(monde["pg"], "laura")
    _client("laura").post("/users/me/push", json=_ABONNEMENT, headers=_AUTH)
    _poser_la_base(monde, _base(principles=[_principe("SQUAT", 1)]))

    assert _generer(monde).status_code == 201
    assert envois == []

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.socle import auth


def test_whoami_sans_header():
    client = TestClient(app)
    response = client.get("/whoami")
    assert response.status_code == 401


def test_whoami_token_valide(monkeypatch):
    monkeypatch.setattr(
        "app.socle.auth.firebase_auth.verify_id_token",
        lambda token: {"uid": "u1", "email": "a@b.c", "email_verified": True},
    )
    client = TestClient(app)
    response = client.get("/whoami", headers={"Authorization": "Bearer x"})
    assert response.status_code == 200
    assert response.json() == {"uid": "u1", "email": "a@b.c"}


def test_whoami_token_invalide(monkeypatch):
    def _raise(token):
        raise Exception("invalid")

    monkeypatch.setattr("app.socle.auth.firebase_auth.verify_id_token", _raise)
    client = TestClient(app)
    response = client.get("/whoami", headers={"Authorization": "Bearer x"})
    assert response.status_code == 401


def test_les_certificats_de_google_ont_une_echeance_courte(monkeypatch):
    """Sans échéance, le SDK attend 120 s les clés publiques de Google : à
    froid, ou à leur expiration, chaque requête restait pendue deux minutes.
    Le SDK est neutralisé ici (conftest) : on lit ce que le module lui DEMANDE,
    `httpTimeout`, que le SDK applique à la lecture des clés.
    MUTATION QUI ROUGIT : retirer `httpTimeout` de l'initialisation."""
    import importlib

    import firebase_admin

    import app.socle.firebase_admin_app as module

    vus: list[dict] = []
    monkeypatch.setattr(firebase_admin, "_apps", {})
    monkeypatch.setattr(firebase_admin, "initialize_app",
                        lambda cred, options=None: vus.append(options or {}))
    importlib.reload(module)
    assert 0 < vus[0].get("httpTimeout", 0) <= 10


@pytest.mark.parametrize("claims", [{"email_verified": False}, {}])
def test_un_email_NON_VERIFIE_n_entre_nulle_part(monkeypatch, claims):
    """⚠️ UN RÔLE SE DONNE À UNE ADRESSE (`compte_a_cette_adresse`) : un compte créé
    avec celle d'un autre le recevrait à sa place. « Absent » ne se lit pas « prouvé ».

    MUTATION QUI ROUGIT : rendre les claims sans regarder `email_verified`."""
    monkeypatch.setattr(auth.firebase_auth, "verify_id_token",
                        lambda _: {"uid": "pirate", "email": "futur-coach@x.fr", **claims})
    r = TestClient(app).get("/whoami", headers={"Authorization": "Bearer x"})
    assert (r.status_code, r.json()["code"]) == (403, "email_non_verifie")


def test_un_email_verifie_entre(monkeypatch):
    monkeypatch.setattr(auth.firebase_auth, "verify_id_token",
                        lambda _: {"uid": "u", "email": "a@x.fr", "email_verified": True})
    assert TestClient(app).get("/whoami", headers={"Authorization": "Bearer x"}).status_code == 200

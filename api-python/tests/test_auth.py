from fastapi.testclient import TestClient

from app.main import app


def test_whoami_sans_header():
    client = TestClient(app)
    response = client.get("/whoami")
    assert response.status_code == 401


def test_whoami_token_valide(monkeypatch):
    monkeypatch.setattr(
        "app.socle.auth.firebase_auth.verify_id_token",
        lambda token: {"uid": "u1", "email": "a@b.c"},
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

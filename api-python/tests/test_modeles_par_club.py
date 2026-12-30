"""UN MODÈLE DE BILAN APPARTIENT À UN CLUB, et n'existe pas pour les autres.

Le monde : Inès est kinée chez French Forge, Kenza chez SCAPPULIFT, Paul dans les
deux. Marc est coach ; un athlète l'a choisi comme kiné, il n'est déclaré nulle part.
"""

import pytest
from sqlalchemy import text

from app.kine import mediatheque
from tests.conftest import AUTH

_FF, _SC = "french-forge", "scappulift"
_PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32


@pytest.fixture
def clubs(pg, monkeypatch):
    monkeypatch.setattr(mediatheque, "televerser", lambda *a: None)
    pg.execute(text("INSERT INTO users (uid, email) VALUES ('ines','i@x.fr'), ('kenza','k@x.fr'), "
                    "('paul','p@x.fr'), ('marc','m@x.fr'), ('lea','l@x.fr'), ('theo','t@x.fr')"))
    pg.execute(text("INSERT INTO coaches (uid, structure) VALUES ('marc','french-forge')"))
    pg.execute(text("INSERT INTO coachs_de_structure VALUES ('marc','scappulift')"))
    pg.execute(text("INSERT INTO kines (uid, structure) VALUES ('ines','french-forge'), "
                    "('kenza','scappulift'), ('paul','french-forge'), ('marc', NULL)"))
    pg.execute(text("INSERT INTO kines_de_structure VALUES ('paul','scappulift')"))
    pg.execute(text(
        "INSERT INTO athletes (legacy_id, first_name, coach_uid, kine_uid, user_uid, structure) VALUES "
        "('lea','Léa','marc','marc','lea','french-forge'), ('theo','Théo','marc','kenza','theo','scappulift')"))
    return pg


@pytest.fixture
def appel(auth_as, clubs):
    def _(uid, methode, url, **kw):
        return auth_as(uid=uid).request(methode, url, headers=AUTH, **kw)
    return _


def _modele(appel, uid, nom, **corps) -> dict:
    """Un modèle d'un test, prêt à ouvrir un bilan."""
    r = appel(uid, "POST", "/bilan-modeles", json={"nom": nom, **corps})
    assert r.status_code == 201, r.text[:300]
    mid = r.json()["id"]
    if "dupliquerDe" not in corps:
        rid = appel(uid, "POST", f"/bilan-modeles/{mid}/rubriques", json={"libelle": "Force"}).json()["rubriques"][0]["id"]
        assert appel(uid, "POST", f"/bilan-modeles/{mid}/rubriques/{rid}/tests", json={"libelle": "Grip"}).status_code == 201
    return appel(uid, "GET", f"/bilan-modeles/{mid}").json()


def _noms(r) -> list[str]:
    assert r.status_code == 200, r.text[:300]
    corps = r.json()
    return sorted(m["nom"] for m in (corps["modeles"] if isinstance(corps, dict) else corps))


def test_chaque_club_ne_voit_que_les_siens(appel):
    _modele(appel, "ines", "Bilan FF")
    _modele(appel, "kenza", "Bilan SC")
    assert _noms(appel("ines", "GET", "/bilan-modeles")) == ["Bilan FF"]
    assert _noms(appel("kenza", "GET", "/bilan-modeles")) == ["Bilan SC"]
    # Paul exerce dans les deux : les siens, et ceux du club qu'il regarde.
    assert _noms(appel("paul", "GET", "/bilan-modeles")) == ["Bilan FF", "Bilan SC"]
    assert _noms(appel("paul", "GET", f"/bilan-modeles?structure={_SC}")) == ["Bilan SC"]
    # ⚠️ Nommer un club n'ouvre rien : le filtre borne, il n'autorise pas.
    assert _noms(appel("kenza", "GET", f"/bilan-modeles?structure={_FF}")) == []


def test_AUCUNE_route_n_ouvre_le_modele_d_un_autre_club(appel, clubs):
    """MUTATION QUI ROUGIT : oublier le club dans `modele_ou_404`."""
    m = _modele(appel, "ines", "Bilan FF")
    mid, rub = m["id"], m["rubriques"][0]
    rid, tid = rub["id"], rub["tests"][0]["id"]
    for methode, url, corps in [
        ("GET", "", None), ("PATCH", "", {"nom": "Volé"}), ("DELETE", "", None),
        ("POST", "/rubriques", {"libelle": "X"}), ("PATCH", f"/rubriques/{rid}", {"libelle": "X"}),
        ("DELETE", f"/rubriques/{rid}", None), ("POST", f"/rubriques/{rid}/tests", {"libelle": "X"}),
        ("PATCH", f"/tests/{tid}", {"libelle": "X"}), ("DELETE", f"/tests/{tid}", None),
    ]:
        r = appel("kenza", methode, f"/bilan-modeles/{mid}{url}", **({"json": corps} if corps else {}))
        assert (r.status_code, r.json().get("code")) == (404, "modele_introuvable"), (methode, url)
    r = appel("kenza", "POST", "/bilan-modeles", json={"nom": "Copie", "dupliquerDe": mid})
    assert (r.status_code, r.json()["code"]) == (404, "modele_introuvable")
    assert clubs.execute(text("SELECT count(*) FROM bilan_modeles WHERE nom = 'Copie'")).scalar() == 0
    assert appel("ines", "GET", f"/bilan-modeles/{mid}").json() == m


def test_un_modele_nait_dans_le_club_regarde(appel, clubs):
    _modele(appel, "paul", "Défaut")
    _modele(appel, "paul", "Nommé", structure=_SC)
    assert dict(clubs.execute(text("SELECT nom, structure FROM bilan_modeles")).all()) == {"Défaut": _FF, "Nommé": _SC}
    r = appel("kenza", "POST", "/bilan-modeles", json={"nom": "Ailleurs", "structure": _FF})
    assert (r.status_code, r.json()["code"]) == (403, "reserve_aux_kines")


def test_le_coach_CHOISI_comme_kine_ne_compose_pas_et_conduit_le_bilan(appel):
    """MUTATION QUI ROUGIT : `require_kine` qui se contente d'une ligne de `kines`."""
    m = _modele(appel, "ines", "Bilan FF")
    for url in ("/bilan-modeles", f"/bilan-modeles/{m['id']}", "/bilan-medias-demo"):
        r = appel("marc", "GET", url)
        assert (r.status_code, r.json()["code"]) == (403, "reserve_aux_kines"), url
    assert _noms(appel("marc", "GET", "/athletes/lea/bilans/modeles")) == ["Bilan FF"]
    r = appel("marc", "POST", "/athletes/lea/bilans", json={"date": "2026-12-01", "modeleId": m["id"]})
    assert r.status_code == 201, r.text[:300]


def test_un_bilan_part_d_un_modele_du_club_de_l_athlete_ou_de_son_kine(appel, clubs):
    """⚠️ LE KINÉ SUIT AUSSI HORS DE SON CLUB : sans les siens, il n'aurait aucun
    modèle pour cet athlète. MUTATION QUI ROUGIT : ne borner que la liste."""
    ff, sc = _modele(appel, "ines", "Bilan FF"), _modele(appel, "kenza", "Bilan SC")
    assert _noms(appel("theo", "GET", "/athletes/theo/bilans/modeles")) == ["Bilan SC"]
    r = appel("theo", "POST", "/athletes/theo/bilans", json={"date": "2026-12-01", "modeleId": ff["id"]})
    assert (r.status_code, r.json()["code"]) == (404, "modele_introuvable")

    clubs.execute(text("UPDATE athletes SET kine_uid = 'ines' WHERE legacy_id = 'theo'"))
    assert _noms(appel("ines", "GET", "/athletes/theo/bilans/modeles")) == ["Bilan FF", "Bilan SC"]
    for m in (ff, sc):
        r = appel("ines", "POST", "/athletes/theo/bilans", json={"date": "2026-12-01", "modeleId": m["id"]})
        assert r.status_code == 201, r.text[:300]


def test_les_photos_restent_dans_leur_club(appel):
    def deposer(uid, q=""):
        return appel(uid, "POST", f"/bilan-medias-demo{q}", files={"file": ("a.png", _PNG, "image/png")})
    photo, sienne = deposer("ines").json(), deposer("paul", f"?structure={_SC}").json()
    assert [p["id"] for p in appel("ines", "GET", "/bilan-medias-demo").json()] == [photo["id"]]
    assert [p["id"] for p in appel("kenza", "GET", "/bilan-medias-demo").json()] == [sienne["id"]]
    assert deposer("kenza", f"?structure={_FF}").status_code == 403

    # Rattacher : celle d'un autre club n'existe pas, et rien n'est détaché.
    m = _modele(appel, "kenza", "Bilan SC")
    url = f"/bilan-modeles/{m['id']}/tests/{m['rubriques'][0]['tests'][0]['id']}"
    assert appel("kenza", "PATCH", url, json={"mediaIds": [sienne["id"]]}).status_code == 200
    r = appel("kenza", "PATCH", url, json={"mediaIds": [sienne["id"], photo["id"]]})
    assert (r.status_code, r.json()["code"]) == (404, "media_introuvable")
    lu = appel("kenza", "GET", f"/bilan-modeles/{m['id']}").json()["rubriques"][0]["tests"][0]
    assert [p["id"] for p in lu["medias"]] == [sienne["id"]]


def test_une_copie_d_un_club_a_l_autre_garde_ses_photos_modifiables(appel):
    """⚠️ Paul copie de French Forge vers SCAPPULIFT : la photo suit le test, et
    Kenza doit pouvoir réordonner la liste sans qu'elle soit refusée."""
    photo = appel("ines", "POST", "/bilan-medias-demo", files={"file": ("a.png", _PNG, "image/png")}).json()["id"]
    m = _modele(appel, "ines", "Bilan FF")
    test = m["rubriques"][0]["tests"][0]["id"]
    appel("ines", "PATCH", f"/bilan-modeles/{m['id']}/tests/{test}", json={"mediaIds": [photo]})
    copie = _modele(appel, "paul", "Copie", structure=_SC, dupliquerDe=m["id"])
    t = copie["rubriques"][0]["tests"][0]
    assert [p["id"] for p in t["medias"]] == [photo]
    assert appel("kenza", "PATCH", f"/bilan-modeles/{copie['id']}/tests/{t['id']}",
                 json={"mediaIds": [photo]}).status_code == 200


def test_le_profil_dit_ou_l_on_compose(appel, clubs):
    """`isKine` vaut aussi pour qui SUIT un athlète sans exercer dans le club : le
    front ne peut pas en déduire l'accès aux modèles."""
    def composes(uid):
        moi = appel(uid, "GET", "/users/me").json()
        return moi["composeLesBilans"], {s["slug"]: s["composeLesBilans"] for s in moi["structures"]}
    assert composes("ines") == (True, {_FF: True})
    assert composes("marc") == (False, {_FF: False, _SC: False})
    clubs.execute(text("UPDATE athletes SET kine_uid = 'ines' WHERE legacy_id = 'theo'"))
    assert composes("ines") == (True, {_FF: True, _SC: False})

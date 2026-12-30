"""Ce qui part chez Sentry — et surtout ce qui n'en part pas.

⚠️ CES SPECS PROTÈGENT UNE FRONTIÈRE EXTERNE. Tout ce qui traverse `before_send`
quitte l'infrastructure et atterrit chez un tiers. Une régression ici ne casse
aucun écran et ne fait échouer aucun test métier : elle fuite, en silence.

L'organisation Sentry est dans l'UE, ce qui règle le transfert. Ça ne règle pas
l'hébergement de données de santé — Sentry n'est pas certifié HDS. D'où la règle
tenue ici : rien de sensible ne doit y arriver, la localisation n'étant qu'une
ceinture de plus.
"""

import pytest
from fastapi import HTTPException

from app.socle.observabilite import _est_un_incident, _masquer, _nettoyer


def _evenement(message: str) -> dict:
    return {"message": message, "exception": {"values": [{"value": message}]}}


# --------------------------------------------------------------------------- #
# CE QUI N'EST PAS UN INCIDENT
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize("statut", [400, 401, 403, 404, 409, 422])
def test_un_4xx_n_est_PAS_un_incident(statut):
    """⚠️ Un 4xx est le fonctionnement NORMAL de l'autorisation et de la
    validation — de loin les erreurs les plus fréquentes. Les envoyer noierait le
    signal et brûlerait le quota pour des événements dont personne n'a rien à
    faire."""
    assert _est_un_incident(HTTPException(statut, "peu importe")) is False


@pytest.mark.parametrize("statut", [500, 502, 503])
def test_un_5xx_EST_un_incident(statut):
    """Là, c'est brokkr qui a échoué. C'est exactement ce qu'on veut voir."""
    assert _est_un_incident(HTTPException(statut, "boum")) is True


def test_une_exception_INATTENDUE_est_un_incident():
    """Le cas nominal : ce qui n'a pas été prévu du tout."""
    assert _est_un_incident(ZeroDivisionError("division par zéro")) is True


def test_un_evenement_de_4xx_est_JETÉ_avant_l_envoi():
    indice = {"exc_info": (HTTPException, HTTPException(404, "athlète introuvable"), None)}
    assert _nettoyer(_evenement("athlète introuvable"), indice) is None


# --------------------------------------------------------------------------- #
# CE QUI DOIT ÊTRE MASQUÉ
# --------------------------------------------------------------------------- #


def test_le_contenu_entre_guillemets_est_masqué():
    """Les messages de brokkr mettent en avant la valeur fautive — un nom de
    mouvement, une catégorie de poids. C'est utile à qui débogue en local, ça n'a
    rien à faire chez un tiers."""
    assert "SQUAT" not in _masquer("mouvement « SQUAT » : doit être un lift de compétition")


def test_le_genre_d_un_participant_est_masqué():
    assert "F" not in _masquer("catégorie « -63 » invalide pour le genre F").replace("«…»", "")


def test_une_date_de_passage_est_masquée():
    assert "2026-03-01" not in _masquer("2026-03-01 n'est pas un jour de cette compétition")


def test_un_identifiant_d_athlète_est_masqué_DANS_l_url():
    masqué = _masquer("GET /athletes/4UsjDzSJkaLS1fMBk5ck/daily-logs")
    assert "4UsjDzSJkaLS1fMBk5ck" not in masqué
    assert "/athletes/{id}/daily-logs" in masqué


def test_l_identifiant_masqué_garde_le_REGROUPEMENT_intact():
    """⚠️ LA RAISON DU JETON STABLE, et pas d'un masquage aléatoire. Sentry
    regroupe les événements par leur texte : si chaque athlète produisait son
    propre identifiant, une panne unique ressemblerait à cinquante-huit erreurs
    distinctes, et aucune alerte de seuil ne se déclencherait."""
    a = _masquer("GET /athletes/4UsjDzSJkaLS1fMBk5ck/daily-logs")
    b = _masquer("GET /athletes/yNSrYedFmXbQYGooNcec/daily-logs")
    assert a == b


def test_les_fils_d_ariane_sont_masqués_AUSSI():
    """⚠️ LE PIÈGE DISCRET. Les fils d'Ariane rejouent les requêtes qui ont
    précédé l'incident : masquer le seul message laisserait passer les mêmes
    identifiants une ligne plus bas."""
    evenement = {
        "message": "boum",
        "breadcrumbs": {"values": [
            {"message": "GET /athletes/4UsjDzSJkaLS1fMBk5ck/tracking"},
        ]},
    }
    nettoyé = _nettoyer(evenement, {"exc_info": (RuntimeError, RuntimeError("boum"), None)})
    assert "4UsjDzSJkaLS1fMBk5ck" not in nettoyé["breadcrumbs"]["values"][0]["message"]


def test_l_url_de_la_requête_est_masquée():
    evenement = {"message": "boum",
                 "request": {"url": "https://api/athletes/4UsjDzSJkaLS1fMBk5ck/prs"}}
    nettoyé = _nettoyer(evenement, {"exc_info": (RuntimeError, RuntimeError("boum"), None)})
    assert "4UsjDzSJkaLS1fMBk5ck" not in nettoyé["request"]["url"]


# --------------------------------------------------------------------------- #
# L'INTERRUPTEUR
# --------------------------------------------------------------------------- #


def test_sans_DSN_rien_n_est_branché(monkeypatch, caplog):
    """⚠️ CE QUI GARDE LES TESTS ET LE HARNAIS E2E MUETS. Sans cette porte, chaque
    campagne locale enverrait ses erreurs en production Sentry — et le quota
    partirait en bruit de développement."""
    import app.socle.observabilite as obs

    monkeypatch.setattr(obs.settings, "sentry_dsn", "")
    with caplog.at_level("INFO"):
        obs.installer()
    assert "non configuré" in caplog.text


def test_l_evenement_porte_le_requestId_pour_retrouver_le_LOG():
    """⚠️ SANS CE FIL, LE MASQUAGE SERAIT UNE PERTE SÈCHE.

    Les valeurs retirées avant l'envoi ne sont pas détruites : elles restent dans
    Cloud Logging, à l'intérieur de GCP. Mais y revenir suppose de savoir QUELLE
    ligne lire. Ce jeton est celui que `logging_config` pose sur chacune — une
    alerte Sentry devient donc une requête `jsonPayload.requestId="…"`.

    Le cas qui l'a motivé : « catégorie « -63 » invalide pour le genre F ». Si la
    cause est une ligne manquante du référentiel, savoir laquelle est exactement
    ce qu'il faut, et le code seul ne le dit pas."""
    from app.socle.logging_config import request_id_var

    jeton = request_id_var.set("abc-123")
    try:
        nettoyé = _nettoyer(_evenement("boum"),
                            {"exc_info": (RuntimeError, RuntimeError("boum"), None)})
    finally:
        request_id_var.reset(jeton)

    assert nettoyé["tags"]["requestId"] == "abc-123"


def test_la_version_deployee_prefere_le_SHA_a_la_revision(monkeypatch):
    """⚠️ SANS VERSION, PAS DE « DEPUIS QUAND ? ». L'image est taguée `:latest` et
    `pyproject` dit `0.1.0` depuis toujours : rien ne distinguait deux
    déploiements, donc Sentry ne pouvait ni situer une erreur dans le temps ni
    détecter une régression.

    Le SHA d'abord parce qu'il mène au COMMIT ; `K_REVISION`, que Cloud Run pose
    tout seul, est le repli — moins parlant, mais il change à chaque déploiement."""
    from app.socle.config import settings

    monkeypatch.setattr(settings, "git_sha", "a1b2c3d")
    monkeypatch.setattr(settings, "k_revision", "brokkr-00042-xyz")
    assert settings.version_deployee == "a1b2c3d"

    monkeypatch.setattr(settings, "git_sha", "")
    assert settings.version_deployee == "brokkr-00042-xyz"

    monkeypatch.setattr(settings, "k_revision", "")
    assert settings.version_deployee is None


def test_sentry_n_emporte_PAS_les_variables_locales(monkeypatch):
    """Une écriture de santé qui lève porte dans ses frames le texte du bilan ou
    de la note (FRE-258) — Sentry n'est pas un hébergeur de santé.
    MUTATION QUI ROUGIT : retirer `include_local_variables=False`."""
    import sentry_sdk
    import app.socle.observabilite as obs
    recu = {}
    monkeypatch.setattr(sentry_sdk, "init", lambda **k: recu.update(k))
    monkeypatch.setattr(obs.settings, "sentry_dsn", "https://cle@exemple.invalid/1")
    obs.installer()
    assert recu.get("include_local_variables") is False


# --------------------------------------------------------------------------- #
# CE QUI PART VRAIMENT — le vrai SDK, avec un transport qui garde tout
# --------------------------------------------------------------------------- #

_SECRET = "hernie discale L5"


@pytest.fixture
def envois(monkeypatch):
    """Les enveloppes telles que Sentry les recevrait, en texte."""
    import sentry_sdk
    from sentry_sdk.transport import Transport

    import app.socle.observabilite as obs
    recus: list[str] = []

    class Garde(Transport):
        def capture_envelope(self, envelope):
            recus.append(envelope.serialize().decode())

    init = sentry_sdk.init
    monkeypatch.setattr(sentry_sdk, "init", lambda **k: init(
        **{**k, "transport": Garde, "traces_sample_rate": 1.0}))
    monkeypatch.setattr(obs.settings, "sentry_dsn", "https://cle@exemple.invalid/1")
    obs.installer()
    sentry_sdk.get_isolation_scope().clear()
    yield recus
    sentry_sdk.get_isolation_scope().clear()
    sentry_sdk.get_global_scope().set_client(None)


def _erreur_postgres() -> Exception:
    import psycopg
    from sqlalchemy.exc import IntegrityError
    return IntegrityError("INSERT INTO douleurs", {}, psycopg.errors.CheckViolation(
        f"new row violates check constraint\nDETAIL:  Failing row contains ({_SECRET})."))


def _erreur_de_validation() -> Exception:
    from pydantic import TypeAdapter, ValidationError
    try:
        TypeAdapter(int).validate_python(_SECRET)
    except ValidationError as exc:
        return exc


def _enveloppee() -> Exception:
    """Un texte de Postgres qu'aucun motif ne reconnaît, cité par une autre erreur :
    seule la CHAÎNE dit qu'il recopie une valeur."""
    import psycopg
    cause = psycopg.errors.DatetimeFieldOverflow(f'date/time field value out of range: "{_SECRET}"')
    try:
        raise RuntimeError(f"écriture ratée : {cause}") from cause
    except RuntimeError as exc:
        return exc


@pytest.mark.parametrize("fabriquer", [_erreur_postgres, _erreur_de_validation, _enveloppee])
def test_une_ecriture_ratée_n_emporte_pas_la_LIGNE(envois, fabriquer):
    """⚠️ L'ERREUR PART DEUX FOIS : l'exception, et la ligne de log qui la raconte.
    MUTATION QUI ROUGIT : ne plus nettoyer `logentry` dans `_nettoyer`."""
    import logging
    try:
        raise fabriquer()
    except Exception as exc:  # noqa: BLE001
        logging.getLogger("app").exception("erreur imprévue : %s", exc)
    assert envois, "rien n'est parti : la spec ne prouve rien"
    assert _SECRET not in "".join(envois)


def test_la_ligne_de_log_ne_revient_pas_en_FIL_D_ARIANE(envois):
    """L'incident d'après rejoue les lignes d'avant. MUTATION QUI ROUGIT : garder
    le `data` des miettes, ou le texte après « DETAIL »."""
    import logging
    journal = logging.getLogger("app")
    journal.warning("écriture ratée : %s", _erreur_postgres())
    journal.warning("donnée refusée : %s", _erreur_de_validation())
    journal.info("audit", extra={"audit_fields": {"docPath": "athletes/4UsjDzSJkaLS1fMBk5ck", "note": _SECRET}})
    journal.error("autre chose")
    parti = "".join(envois)
    assert "autre chose" in parti
    assert _SECRET not in parti and "4UsjDzSJkaLS1fMBk5ck" not in parti


def test_une_MESURE_ne_dit_pas_de_quel_athlète_il_s_agit(envois):
    """Une requête sur dix part en mesure de performance, réussie ou non.
    MUTATION QUI ROUGIT : retirer `before_send_transaction`."""
    import sentry_sdk
    url = "https://api/athletes/4UsjDzSJkaLS1fMBk5ck/douleurs"
    with sentry_sdk.start_transaction(
            op="http.server", name="/athletes/{athlete_id}/douleurs", source="route") as mesure:
        mesure.set_data("url", url)
        sentry_sdk.get_isolation_scope().add_event_processor(
            lambda e, _: {**e, "request": {"url": url, "query_string": "jour=2026-03-01"}})
        with sentry_sdk.start_span(op="http.client", name=f"GET {url}") as etape:
            etape.set_data("url", url)
            etape.set_data("http.query", f"zone={_SECRET}")
    parti = "".join(envois)
    assert "/athletes/{id}/douleurs" in parti
    assert "4UsjDzSJkaLS1fMBk5ck" not in parti and "2026-03-01" not in parti and _SECRET not in parti

"""La rédaction assistée : la boucle qui joue les gestes du modèle, et la route qui la sert.

⚠️ AUCUN APPEL RÉSEAU : `redacteur._demander` — le seul point de sortie — est
remplacé par un faux qui rend des tours écrits d'avance. Ce que le VRAI modèle
fait d'une description s'éprouve ailleurs, contre l'API (`scripts/eprouver_redacteur.py`).
"""

from __future__ import annotations

import copy
from types import SimpleNamespace

import anthropic
import httpx2
import pytest

from app.entrainement import redacteur
from app.entrainement.generation_semaine import generer_semaine
from app.socle.config import settings
from app.socle.erreurs import ErreurMetier
from tests.cas_du_23_novembre import GESTES, base_apres, base_avant, trame_complete
from tests.test_generation_semaine import _AUTH, _P, _accessoire, _base, _client, _principe

_BIBLIOTHEQUE = {"exercices": ["PULLOVER", "HORIZONTAL ROW", "SHRUG", "PECTORAL FLY", "REAR DELT FLY"],
                 "variantes": ["ORIENTAL"], "tempos": ["3203"], "formats": ["EMOM"]}


def _gestes(*gestes: tuple[str, dict]) -> SimpleNamespace:
    """Un tour où le modèle appelle des outils."""
    return SimpleNamespace(stop_reason="tool_use", content=[
        SimpleNamespace(type="tool_use", id=f"outil-{i}", name=nom, input=copy.deepcopy(arguments))
        for i, (nom, arguments) in enumerate(gestes)])


def _fin(texte: str = "Rien à signaler.") -> SimpleNamespace:
    return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=texte)])


@pytest.fixture(autouse=True)
def _sans_la_cli(monkeypatch):
    """⚠️ Le `.env` d'un poste de développeur allume souvent `REDACTEUR_PAR_LA_CLI` :
    sans ce réglage forcé, « sans clé, la brique est éteinte » passe au rouge chez
    lui et au vert ailleurs. Le test de la CLI le rallume lui-même."""
    monkeypatch.setattr(settings, "redacteur_par_la_cli", False)


@pytest.fixture(autouse=True)
def _quota_neuf():
    redacteur._demandes.clear()


@pytest.fixture
def modele(monkeypatch):
    """Allume la brique et remplace le modèle par une file de tours. Rend ce qu'il a reçu."""
    monkeypatch.setattr(settings, "anthropic_api_key", "cle-de-test")
    recu: list[dict] = []

    def installer(*tours):
        file = list(tours)

        def faux(systeme, messages):
            recu.append({"systeme": systeme, "messages": copy.deepcopy(messages)})
            tour = file.pop(0)
            if isinstance(tour, Exception):
                raise tour
            return tour

        monkeypatch.setattr(redacteur, "_demander", faux)
        return recu

    return installer


def test_les_gestes_du_modele_donnent_la_trame_d_apres(modele):
    modele(_gestes(*GESTES), _fin())
    rendu = redacteur.proposer(base_avant(), "la retouche du 23 novembre", _BIBLIOTHEQUE)
    assert trame_complete(rendu["base"]) == trame_complete(base_apres())
    assert rendu["remarks"] == [] and rendu["operations"] == len(GESTES)
    assert rendu["unknownMovements"] == [
        {"name": "SCAPULAR FLY", "suggestions": ["PECTORAL FLY", "REAR DELT FLY"]}]


def test_un_geste_refuse_revient_au_modele_et_ne_touche_rien(modele):
    recu = modele(
        _gestes(("modifier_ligne", {"etiquette": "A7", "champs": {"rest": "90"}}),
                ("modifier_ligne", {"etiquette": "Z9", "champs": {"rest": "60"}}),
                ("modifier_ligne", {"etiquette": "A4", "champs": {"repos": "60"}}),
                ("placer_mouvement", {"mouvement": "DIPS"})),
        _fin("Je n'ai pas trouvé la ligne Z9."))
    rendu = redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE)

    resultats = recu[1]["messages"][-1]["content"]
    assert [r["tool_use_id"] for r in resultats] == ["outil-0", "outil-1", "outil-2", "outil-3"]
    assert [r["is_error"] for r in resultats] == [False, True, True, True]
    assert "Z9" in resultats[1]["content"] and "repos" in resultats[2]["content"]
    # Seul le premier geste a porté : tout le reste de la trame est intact.
    attendue = base_avant()
    attendue["accessories"][7]["rest"] = "90"
    assert rendu["base"] == attendue
    assert rendu["operations"] == 1
    assert rendu["remarks"] == ["Je n'ai pas trouvé la ligne Z9."]


def test_la_requete_ne_porte_que_la_trame_le_vocabulaire_et_le_texte(modele):
    recu = modele(_fin())
    redacteur.proposer(base_avant(), "mets les dips au lundi", _BIBLIOTHEQUE)
    (premier,) = recu
    assert [m["role"] for m in premier["messages"]] == ["user"]
    contenu = premier["messages"][0]["content"]
    assert contenu.startswith("LA TRAME\nORDRE DES MOUVEMENTS : MUSCLE UP, PULL UP, DIPS")
    assert contenu.endswith("CE QUE LE COACH DEMANDE\nmets les dips au lundi")
    assert "P7 DIPS · tier 1 · 4 × 8 · charge 35 · incrément 5 kg" in contenu
    # La partie stable — consigne puis vocabulaire — ne porte ni la trame ni le texte.
    stable = "\n".join(bloc["text"] for bloc in premier["systeme"])
    assert "EXERCICES : PULLOVER, HORIZONTAL ROW" in stable and "VARIANTES : ORIENTAL" in stable
    assert "dips au lundi" not in stable and "P7" not in stable
    assert premier["systeme"][-1]["cache_control"] == {"type": "ephemeral"}


@pytest.mark.parametrize("arret", ["refusal", "max_tokens"])
def test_un_modele_qui_ne_conclut_pas_est_une_proposition_inapplicable(modele, arret):
    modele(SimpleNamespace(stop_reason=arret, content=[]))
    with pytest.raises(ErreurMetier) as refus:
        redacteur.proposer(base_avant(), "n'importe quoi", _BIBLIOTHEQUE)
    assert refus.value.code == "proposition_inapplicable" and refus.value.status_code == 422


def test_la_boucle_s_arrete_au_plafond_de_tours(modele):
    tour = _gestes(("modifier_ligne", {"etiquette": "A7", "champs": {"rest": "90"}}))
    recu = modele(*[tour] * (redacteur.TOURS_MAX + 3))
    with pytest.raises(ErreurMetier) as refus:
        redacteur.proposer(base_avant(), "sans fin", _BIBLIOTHEQUE)
    assert refus.value.code == "proposition_inapplicable"
    assert len(recu) == redacteur.TOURS_MAX


def test_un_echange_trop_long_s_arrete_a_l_echeance(modele, monkeypatch):
    """Chaque tour peut durer deux minutes (délai du client, plus une reprise),
    et il y en a `TOURS_MAX`. Sans échéance d'ensemble, la boucle tourne encore
    après que Cloud Run a coupé la requête, et consomme pour personne.
    MUTATION QUI ROUGIT : retirer le contrôle de l'échéance dans la boucle."""
    horloge = [0.0]
    monkeypatch.setattr(redacteur.time, "monotonic", lambda: horloge[0])
    lent = _gestes(("modifier_ligne", {"etiquette": "A7", "champs": {"rest": "90"}}))

    recu = modele(*[lent] * redacteur.TOURS_MAX)
    repondre = redacteur._demander

    def en_50_s(systeme, messages):
        horloge[0] += 50
        return repondre(systeme, messages)

    monkeypatch.setattr(redacteur, "_demander", en_50_s)
    with pytest.raises(ErreurMetier) as refus:
        redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE)
    assert refus.value.code == "redacteur_indisponible" and refus.value.status_code == 503
    assert len(recu) < redacteur.TOURS_MAX


def test_un_service_qui_ne_repond_pas_est_un_redacteur_indisponible(modele):
    modele(anthropic.APIConnectionError(request=httpx2.Request("POST", "https://api.anthropic.com/v1/messages")))
    with pytest.raises(ErreurMetier) as refus:
        redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE)
    assert refus.value.code == "redacteur_indisponible" and refus.value.status_code == 503


def test_sans_cle_la_brique_est_eteinte_et_rien_ne_sort(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    monkeypatch.setattr(redacteur, "_demander", lambda *a: pytest.fail("le modèle a été appelé sans clé"))
    assert redacteur.configure() is False
    with pytest.raises(ErreurMetier) as refus:
        redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE)
    assert refus.value.code == "redacteur_indisponible"


@pytest.fixture
def client_construit(monkeypatch):
    """Remplace `anthropic.Anthropic` par un témoin, et rend ce avec quoi le client a été construit."""
    construits: list[dict] = []
    monkeypatch.setattr(anthropic, "Anthropic", lambda **arguments: construits.append(arguments) or object())
    for reglage in ("anthropic_api_key", "anthropic_federation_rule_id", "anthropic_organization_id",
                    "anthropic_service_account_id", "anthropic_workspace_id"):
        monkeypatch.setattr(settings, reglage, "")
    redacteur._client.cache_clear()
    yield construits
    redacteur._client.cache_clear()


def test_la_federation_d_identite_allume_la_brique_sans_aucune_cle(client_construit, monkeypatch):
    """La production n'a pas de clé : brokkr présente le jeton Google de son compte de service."""
    assert redacteur.configure() is False
    monkeypatch.setattr(settings, "anthropic_federation_rule_id", "fdrl_test")
    # La règle sans l'organisation ne suffit pas : l'échange exige les deux.
    assert redacteur.configure() is False
    monkeypatch.setattr(settings, "anthropic_organization_id", "00000000-0000-0000-0000-000000000000")
    monkeypatch.setattr(settings, "anthropic_service_account_id", "svac_test")
    assert redacteur.configure() is True

    redacteur._client()
    (arguments,) = client_construit
    assert "api_key" not in arguments
    identite = arguments["credentials"]
    assert isinstance(identite, anthropic.WorkloadIdentityCredentials)
    # Le client est construit UNE fois : l'échange du jeton lui appartient.
    redacteur._client()
    assert len(client_construit) == 1


def test_une_cle_l_emporte_sur_la_federation(client_construit, monkeypatch):
    """Comme dans le SDK : une clé présente masque la fédération, elle ne s'y ajoute pas."""
    monkeypatch.setattr(settings, "anthropic_federation_rule_id", "fdrl_test")
    monkeypatch.setattr(settings, "anthropic_organization_id", "00000000-0000-0000-0000-000000000000")
    monkeypatch.setattr(settings, "anthropic_api_key", "cle-de-test")
    redacteur._client()
    (arguments,) = client_construit
    assert arguments["api_key"] == "cle-de-test" and "credentials" not in arguments


def test_en_local_la_connexion_de_la_cli_allume_la_brique(client_construit, monkeypatch):
    """Un poste de développeur n'a ni clé ni jeton Google : le SDK prend la connexion `ant`."""
    monkeypatch.setattr(settings, "redacteur_par_la_cli", False)
    assert redacteur.configure() is False
    monkeypatch.setattr(settings, "redacteur_par_la_cli", True)
    assert redacteur.configure() is True
    redacteur._client()
    (arguments,) = client_construit
    # Ni clé ni identité fédérée : c'est ce qui laisse le SDK chercher le profil de la CLI.
    assert arguments["api_key"] is None and "credentials" not in arguments


def test_un_jeton_google_introuvable_est_un_redacteur_indisponible(modele):
    import google.auth.exceptions
    modele(google.auth.exceptions.DefaultCredentialsError("pas d'identité Google ici"))
    with pytest.raises(ErreurMetier) as refus:
        redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE)
    assert refus.value.code == "redacteur_indisponible" and refus.value.status_code == 503


def test_un_echange_de_federation_refuse_est_un_redacteur_indisponible(modele):
    """Vu pour de vrai le 23/11, avec un identifiant de règle faux : l'échange refusé
    n'est pas une `APIStatusError`, et sortait en 500."""
    modele(anthropic.WorkloadIdentityError("Token exchange failed (HTTP 401)", status_code=401))
    with pytest.raises(ErreurMetier) as refus:
        redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE)
    assert refus.value.code == "redacteur_indisponible" and refus.value.status_code == 503


def test_chaque_outil_est_une_operation_du_brouillon_aux_memes_arguments():
    """Un outil annoncé au modèle que le brouillon ne sait pas jouer finirait en « outil inconnu »."""
    import inspect

    from app.entrainement.operations_de_trame import Brouillon

    for outil in redacteur.OUTILS:
        signature = inspect.signature(getattr(Brouillon, outil["name"]))
        arguments = [p for p in signature.parameters if p != "self"]
        assert sorted(outil["input_schema"]["properties"]) == sorted(arguments), outil["name"]
        obligatoires = [n for n, p in signature.parameters.items()
                        if n != "self" and p.default is inspect.Parameter.empty]
        assert sorted(outil["input_schema"]["required"]) == sorted(obligatoires), outil["name"]


# --------------------------------------------------------------------------- #
# La route
# --------------------------------------------------------------------------- #

def _trame() -> dict:
    return _base(
        daySplit=[{"day": "J1", "tiers": {"DIPS": 1}}],
        principles=[_principe("DIPS", 1, sets="4", reps="8", weight="35", increment="5")],
        accessories=[_accessoire("CURL", "J1", rest="150")],
    )


def _proposer(monde, texte: str = "ajoute un shrug et un exercice inconnu"):
    return _client().post(f"/programs/{_P}/blocks/{monde['bloc']}/base/proposal", headers=_AUTH,
                          json={"text": texte, "base": _trame()})


def test_la_route_rend_une_trame_au_contrat_et_n_ecrit_rien(monde, modele):
    modele(_gestes(("ajouter_accessoire", {"jour": "J1", "nom": "shrug", "champs": {"sets": "3", "reps": "10"}}),
                   ("ajouter_accessoire", {"jour": "J1", "nom": "SCAPULAR FLY", "champs": {"sets": "3"}})),
           _fin())
    r = _proposer(monde)
    assert r.status_code == 200, r.text[:400]
    proposition = r.json()
    # Le nom prend la graphie de la bibliothèque du programme ; l'inconnu est gardé et signalé.
    assert [a["name"] for a in proposition["base"]["accessories"]] == ["CURL", "SHRUG", "SCAPULAR FLY"]
    assert [m["name"] for m in proposition["unknownMovements"]] == ["SCAPULAR FLY"]
    # Une ligne neuve n'a pas d'identité, et le champ de calcul du front n'est pas rendu.
    assert proposition["base"]["accessories"][1]["id"] == ""
    assert "incrementRef" not in proposition["base"]["principles"][0]
    assert proposition["base"]["principles"][0]["increment"] == "5"
    # La proposition génère une semaine, comme n'importe quel brouillon.
    assert [l["name"] for l in generer_semaine(proposition["base"])["sessions"][0]["exercises"]] == [
        "DIPS", "CURL", "SHRUG", "SCAPULAR FLY"]
    # Rien n'a été écrit : le bloc n'a toujours aucune ligne de trame.
    from sqlalchemy import text
    assert monde["pg"].execute(text(
        "SELECT (SELECT count(*) FROM training_base_principles) + (SELECT count(*) FROM training_base_accessories)"
    )).scalar() == 0


def test_un_coach_ne_demande_pas_sans_fin(monde, modele, monkeypatch):
    """Chaque échange coûte. Au-delà du quota, 429 et le modèle n'est pas appelé ;
    l'heure passée, le coach redemande. MUTATION QUI ROUGIT : `compter_la_demande`
    retiré de la route."""
    monkeypatch.setattr(redacteur, "DEMANDES_PAR_HEURE", 2)
    horloge = [1000.0]
    monkeypatch.setattr(redacteur, "_maintenant", lambda: horloge[0])
    modele(_fin(), _fin(), _fin())
    assert [_proposer(monde).status_code for _ in range(2)] == [200, 200]
    r = _proposer(monde)
    assert (r.status_code, r.json()["code"]) == (429, "trop_de_propositions")
    horloge[0] += 3601
    assert _proposer(monde).status_code == 200


def test_la_route_dit_quand_la_brique_est_eteinte(monde, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    r = _proposer(monde)
    assert r.status_code == 503 and r.json()["code"] == "redacteur_indisponible"
    diff = _client().post(f"/programs/{_P}/blocks/{monde['bloc']}/base/week-diff", headers=_AUTH,
                          json={"base": _trame()}).json()
    assert diff["canPropose"] is False


def test_week_diff_annonce_la_brique_allumee(monde, modele):
    modele()
    diff = _client().post(f"/programs/{_P}/blocks/{monde['bloc']}/base/week-diff", headers=_AUTH,
                          json={"base": _trame()}).json()
    assert diff["canPropose"] is True


def test_un_texte_vide_ou_trop_long_est_refuse_avant_le_modele(monde, modele):
    recu = modele()
    assert _proposer(monde, "").status_code == 422
    assert _proposer(monde, "x" * 2001).status_code == 422
    assert recu == []


# ------------------------------------------------------------- l'échange

_TOURS = [{"text": "ajoute du pullover le mardi, 3×8", "remarks": []},
          {"text": "et du squat le lundi", "remarks": ["En quel tier ? Les tiers 1 et 2 sont pris."]}]


def test_un_echange_part_avec_la_demande_et_la_trame_deja_retouchee(modele):
    """La suite d'un échange : la trame reçue EST la proposition d'avant, et le
    modèle lit ce qui s'est dit — sa question comprise — avant la réponse du coach."""
    recu = modele(_fin())
    proposee = base_avant()
    proposee["accessories"].append({**proposee["accessories"][0], "name": "PULLOVER", "day": "J2"})
    redacteur.proposer(proposee, "en tertiaire", _BIBLIOTHEQUE, _TOURS)
    contenu = recu[0]["messages"][0]["content"]
    trame, _, suite = contenu.partition("\n\nL'ÉCHANGE JUSQU'ICI (déjà appliqué à la trame ci-dessus)\n")
    assert "PULLOVER" in trame
    assert suite == ("Coach : ajoute du pullover le mardi, 3×8\n"
                     "Toi : (fait, rien à signaler)\n"
                     "Coach : et du squat le lundi\n"
                     "Toi : En quel tier ? Les tiers 1 et 2 sont pris.\n\n"
                     "CE QUE LE COACH DEMANDE\nen tertiaire")
    # Un seul message : les tours d'avant ne sont pas rendus au modèle comme les siens.
    assert [m["role"] for m in recu[0]["messages"]] == ["user"]
    # La partie mise en cache ne porte rien de l'échange.
    assert "pullover le mardi" not in "\n".join(bloc["text"] for bloc in recu[0]["systeme"])


def test_sans_echange_la_requete_est_celle_d_une_premiere_demande(modele):
    recu = modele(_fin(), _fin())
    redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE)
    redacteur.proposer(base_avant(), "repos plus courts", _BIBLIOTHEQUE, [])
    assert recu[0]["messages"] == recu[1]["messages"]
    assert "ÉCHANGE" not in recu[0]["messages"][0]["content"]


def test_la_route_transmet_l_echange_et_en_borne_la_taille(monde, modele):
    recu = modele(_fin())
    appel = lambda corps: _client().post(  # noqa: E731
        f"/programs/{_P}/blocks/{monde['bloc']}/base/proposal", headers=_AUTH, json=corps)
    r = appel({"text": "en tertiaire", "base": _trame(), "previous": _TOURS})
    assert r.status_code == 200, r.text[:400]
    assert "Coach : et du squat le lundi\nToi : En quel tier ?" in recu[0]["messages"][0]["content"]
    # Bornés avant le modèle : le nombre de tours, et la longueur de chacun.
    assert appel({"text": "x", "base": _trame(), "previous": [_TOURS[0]] * 11}).status_code == 422
    assert appel({"text": "x", "base": _trame(), "previous": [{"text": "y" * 2001}]}).status_code == 422
    assert appel({"text": "x", "base": _trame(), "previous": [{"text": "y", "auteur": "z"}]}).status_code == 422
    assert len(recu) == 1


def test_une_reponse_longue_se_renvoie_au_tour_suivant(monde, modele):
    """Le front renvoie chaque réponse avec le message suivant. MUTATION QUI
    ROUGIT : la réponse rendue entière — le second tour part en 422 et l'échange
    est bloqué."""
    modele(_fin("Fait. " + "détail " * 400), _fin())
    appel = lambda corps: _client().post(  # noqa: E731
        f"/programs/{_P}/blocks/{monde['bloc']}/base/proposal", headers=_AUTH, json=corps)
    premier = appel({"text": "ajoute du pullover", "base": _trame()})
    assert premier.status_code == 200, premier.text[:400]
    reponse = premier.json()["remarks"]
    assert len(reponse[0]) <= 2000 and reponse[0].endswith("…")
    suite = appel({"text": "plutôt 4 séries", "base": premier.json()["base"],
                   "previous": [{"text": "ajoute du pullover", "remarks": reponse}]})
    assert suite.status_code == 200, suite.text[:400]

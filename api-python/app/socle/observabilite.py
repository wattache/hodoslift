"""Envoi des incidents à Sentry — et surtout, de ce qui n'y part PAS.

Ce module existe pour ses deux garde-fous : ce qui n'est pas un incident (4xx),
et ce qui doit être masqué avant de partir chez un tiers.

⚠️ `send_default_pii` reste à `False`, ÉCRIT plutôt qu'omis — l'extrait
d'onboarding de Sentry propose `True`, qui ferait partir en-têtes, adresse IP et
identité. L'application porte des données d'athlètes réels : poids, blessures,
suivi kiné.

⚠️ Sentry est hébergé dans l'UE (`ingest.de.sentry.io`) mais n'est pas certifié
HDS : la règle n'est pas « c'est en Europe », c'est « rien de sensible n'y arrive ».
"""

import logging
import re

from fastapi import HTTPException

from app.socle.config import settings
from app.socle.logging_config import request_id_var

logger = logging.getLogger(__name__)

# --------------------------------------------------------------------------- #
# GARDE-FOU 1 — ce qui n'est PAS un incident
# --------------------------------------------------------------------------- #

# ⚠️ Un 4xx est un fonctionnement NORMAL, pas une panne : un 403 est
# l'autorisation qui fait son travail. Les envoyer noierait le signal et
# brûlerait le quota. Seuls les 5xx sont des incidents : là, brokkr a échoué.
#
# Le 409 aussi reste ici : sa fréquence dit quelque chose, mais elle appelle une
# métrique, pas une alerte.
_STATUTS_ATTENDUS = range(400, 500)


def _est_un_incident(exc: BaseException | None) -> bool:
    if isinstance(exc, HTTPException):
        return exc.status_code not in _STATUTS_ATTENDUS
    return True


# --------------------------------------------------------------------------- #
# GARDE-FOU 2 — ce qui doit être masqué
# --------------------------------------------------------------------------- #

# ⚠️ Les `detail` de brokkr sont écrits pour un humain qui débogue (FRE-40), et
# certains interpolent de vraies valeurs :
#
#   f"{p['name']} : la catégorie de poids exige le genre du participant"
#   f"{wc} : catégorie « {wc} » invalide pour le genre {gender}"
#   f"{payload.day} n'est pas un jour de cette compétition"
#   f"mouvement « {mv} » : doit être un lift de compétition"
#
# Un nom, un genre, une catégorie de poids — qui corrèle avec le poids corporel.
# Rien de cela n'a à arriver chez un tiers.
#
# ⚠️ Le motif du masquage est la CONFIDENTIALITÉ, pas l'inutilité : la valeur
# masquée peut être exactement ce qu'il faut (une ligne manquante du
# référentiel). Elle reste dans Cloud Logging ; le `requestId` posé plus bas est
# ce qui permet d'y revenir. Le `code` d'erreur, lui, part : il dit quelle règle
# a cédé, et permet de regrouper.
_A_MASQUER = re.compile(
    r"""
      «\s*[^»]*\s*»          # tout ce qui est mis en avant par des guillemets
    | \bgenre\s+[MF]\b       # le genre d'un participant
    | \b\d{4}-\d{2}-\d{2}\b  # une date de passage
    | \binput_value=.*?(?=,\ input_type=|$)  # la donnée que Pydantic refuse
    | (?<=invalid\ input\ syntax\ for\ ).*  # « … type date: "<la valeur>" »
    | \bDETAIL:.*           # ce que Postgres recopie : « Failing row contains (…) »
    """,
    re.VERBOSE | re.DOTALL,
)

# Les segments de chemin qui sont des identifiants. Pseudonymes, mais ils
# désignent une personne, et une URL suffit à recouper. Remplacés par un jeton
# STABLE pour que le regroupement de Sentry tienne : sinon chaque athlète produit
# sa propre « erreur », et une panne unique en paraît autant qu'il y a d'athlètes.
_SEGMENT_IDENTIFIANT = re.compile(r"\b(athletes|programs|competitions|events|users)/[A-Za-z0-9_-]{6,}")


def _masquer(texte: str) -> str:
    texte = _A_MASQUER.sub("«…»", texte)
    return _SEGMENT_IDENTIFIANT.sub(r"\1/{id}", texte)


def _texte_de_rechange(exc: BaseException | None) -> str | None:
    """Ce qui part à la place du texte d'une erreur qui recopie des VALEURS, ou
    `None` si elle n'en recopie pas.

    ⚠️ LE TEXTE D'UNE ERREUR POSTGRES RECOPIE LES VALEURS (FRE-258) : « invalid
    input syntax … : "<la valeur>" », « Failing row contains (<toute la
    ligne>) ». `hide_parameters` ne masque que la liste de SQLAlchemy ; ce texte,
    lui, vient du serveur. Il ne part donc jamais : seul le code reste.
    Pydantic fait de même avec la donnée qu'il refuse.

    ⚠️ TOUTE LA CHAÎNE : Sentry envoie aussi les causes, et l'erreur qui enveloppe
    cite souvent celle qu'elle enveloppe."""
    import psycopg
    from fastapi.exceptions import ValidationException
    from pydantic import ValidationError
    from sqlalchemy.exc import SQLAlchemyError
    vues: set[int] = set()
    while exc is not None and id(exc) not in vues:
        vues.add(id(exc))
        if isinstance(exc, (SQLAlchemyError, psycopg.Error)):
            code = getattr(getattr(exc, "orig", None) or exc, "sqlstate", None) or "sans code"
            return f"erreur de base de données (SQLSTATE {code}) — détail dans Cloud Logging par requestId"
        if isinstance(exc, (ValidationError, ValidationException)):
            return "donnée refusée à la validation — détail dans Cloud Logging par requestId"
        exc = exc.__cause__ or exc.__context__
    return None


def _masquer_les_textes(objet):
    """Le même objet, tous ses textes masqués, à toute profondeur."""
    if isinstance(objet, str):
        return _masquer(objet)
    if isinstance(objet, dict):
        return {cle: _masquer_les_textes(v) for cle, v in objet.items() if not str(cle).endswith("query")}
    if isinstance(objet, (list, tuple)):
        return [_masquer_les_textes(v) for v in objet]
    return objet


# ⚠️ UNE LISTE BLANCHE : le reste d'une miette vient de `extra=`, donc de l'audit —
# qui a écrit quoi, chez quel athlète.
_DONNEES_D_UNE_MIETTE = {"url", "http.method", "method", "status_code", "reason"}


def _nettoyer_le_contexte(evenement: dict) -> None:
    """La requête, les fils d'Ariane et les données jointes — ce qu'un incident et
    une mesure de performance ont en commun."""
    evenement.pop("extra", None)
    requete = evenement.get("request")
    if isinstance(requete, dict):
        requete.pop("query_string", None)
        if isinstance(requete.get("url"), str):
            requete["url"] = _masquer(requete["url"])
    # ⚠️ Les fils d'Ariane rejouent les logs et les requêtes qui ont précédé
    # l'erreur, donc les chemins et leurs identifiants.
    miettes = evenement.get("breadcrumbs") or {}
    for miette in miettes.get("values", []) if isinstance(miettes, dict) else miettes:
        if isinstance(miette.get("message"), str):
            miette["message"] = _masquer(miette["message"])
        if isinstance(miette.get("data"), dict):
            miette["data"] = _masquer_les_textes(
                {c: v for c, v in miette["data"].items() if c in _DONNEES_D_UNE_MIETTE})


def _nettoyer_une_mesure(evenement: dict, indice: dict) -> dict:
    """`before_send_transaction` — une requête sur dix part mesurée, réussie ou
    non, avec son adresse et celle de chaque appel qu'elle a fait."""
    _nettoyer_le_contexte(evenement)
    if isinstance(evenement.get("transaction"), str):
        evenement["transaction"] = _masquer(evenement["transaction"])
    trace = evenement.get("contexts", {}).get("trace")
    for etape in [*evenement.get("spans", []), *([trace] if isinstance(trace, dict) else [])]:
        for cle in ("description", "data"):
            if cle in etape:
                etape[cle] = _masquer_les_textes(etape[cle])
    return evenement


def _nettoyer(evenement: dict, indice: dict) -> dict | None:
    """`before_send` — le dernier point de passage avant l'envoi.

    Rend `None` pour jeter l'événement. Tout ce qui sort d'ici part chez un
    tiers : dans le doute, on jette."""
    exc = (indice or {}).get("exc_info", (None, None, None))[1]
    if not _est_un_incident(exc):
        return None

    # ⚠️ Le fil entre Sentry et Cloud Logging : sans lui, le masquage est une
    # PERTE au lieu d'un déplacement. Ce jeton est celui que `logging_config` pose
    # sur CHAQUE ligne : une alerte Sentry devient une requête
    # `jsonPayload.requestId="…"` dans Cloud Logging, qui rend le détail complet.
    identifiant = request_id_var.get()
    if identifiant:
        evenement.setdefault("tags", {})["requestId"] = identifiant

    # ⚠️ LE MÊME TEXTE PART À TROIS ENDROITS : le message, la valeur de l'exception,
    # et `logentry` — la ligne de log que le SDK joint, avec ses paramètres BRUTS.
    rechange = _texte_de_rechange(exc)
    journal = evenement.get("logentry") or {}
    journal.pop("params", None)
    for porteur, cles in ((evenement, ("message",)), (journal, ("message", "formatted")),
                          *((v, ("value",)) for v in evenement.get("exception", {}).get("values", []))):
        for cle in cles:
            if isinstance(porteur.get(cle), str):
                porteur[cle] = rechange or _masquer(porteur[cle])

    _nettoyer_le_contexte(evenement)
    return evenement


def installer() -> None:
    """Branche Sentry, si un DSN est fourni.

    Sans DSN, ne fait rien — c'est ce qui garde les tests, `make dev` et le
    harnais e2e silencieux."""
    if not settings.sentry_dsn:
        logger.info("Sentry non configuré (SENTRY_DSN vide) — aucun envoi")
        return

    import sentry_sdk

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.sentry_environment,
        # ⚠️ Sans `release`, Sentry ne situe pas une erreur dans le temps : ni
        # « depuis quel déploiement », ni détection de régression. Aucun jeton
        # requis côté Python — il ne sert qu'aux source maps du front.
        release=settings.version_deployee,
        # ⚠️ EXPLICITEMENT FAUX — voir l'en-tête du module.
        send_default_pii=False,
        # Les corps de requête ne partent jamais : ils portent le poids, les
        # blessures, les notes du kiné.
        max_request_body_size="never",
        # Ni les variables locales des frames (FRE-258) : une écriture de santé
        # qui lève les porte toutes — le texte du bilan, la note, la douleur.
        include_local_variables=False,
        # Échantillonné : c'est le tracing qui consomme le quota, pas les
        # incidents, et une fraction suffit à voir une route se dégrader.
        traces_sample_rate=0.1,
        before_send=_nettoyer,
        before_send_transaction=_nettoyer_une_mesure,
    )
    logger.info("Sentry actif (environnement %s)", settings.sentry_environment)

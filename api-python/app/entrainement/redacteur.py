"""La rédaction assistée : un coach DÉCRIT ses retouches, un modèle les traduit en gestes.

Le modèle n'écrit jamais la trame. Il appelle les opérations de
`operations_de_trame.Brouillon`, que ce module exécute sur une copie en mémoire ;
chaque refus lui revient, il se corrige. Rien n'est écrit en base : la route rend
une proposition que le coach lit dans la grille avant de l'appliquer.

Un échange se poursuit sans mémoire côté serveur : l'appelant renvoie la trame
PROPOSÉE et les tours déjà joués, et le modèle retouche la proposition.

⚠️ CE QUI PART CHEZ ANTHROPIC : la trame étiquetée, le vocabulaire de la
bibliothèque et les textes de l'échange — ceux du coach, et les réponses déjà
rendues. Jamais un nom d'athlète, du réalisé ni un bilan — ce module ne les
reçoit pas.
"""

from __future__ import annotations

import functools
import logging
import threading
import time
from collections import defaultdict, deque
from typing import Any

import anthropic
import google.auth.exceptions
from fastapi import status

from app.entrainement.operations_de_trame import Brouillon, OperationRefusee
from app.entrainement.prescription import BOOLEENS
from app.entrainement.schemas_training_lecture import AccessoireDeBase, PrincipeDeBase
from app.entrainement.schemas_training_structure import MESSAGE_MAX
from app.socle.config import settings
from app.socle.erreurs import ErreurMetier

logger = logging.getLogger(__name__)

#: Au-delà, la description n'est pas une retouche : c'est une trame à écrire.
#: Une retouche de dix-sept gestes en demande neuf au modèle réglé, conclusion
#: comprise (`scripts/eprouver_redacteur.py`).
TOURS_MAX = 12
#: Secondes au-delà desquelles l'échange n'entame plus de tour. Un tour peut durer
#: jusqu'à deux minutes (délai du client et une reprise) : l'échéance plus un tour
#: tiennent sous les 300 s où Cloud Run coupe la requête — au-delà, la boucle
#: tournerait pour personne.
ECHEANCE_S = 120
#: Échanges par compte et par heure : bien au-delà d'une séance de travail, bien en
#: deçà d'une boucle. ⚠️ Compté PAR INSTANCE du service, en mémoire : c'est un
#: garde-fou de coût, pas une facturation.
DEMANDES_PAR_HEURE = 30

_demandes: dict[str, deque[float]] = defaultdict(deque)
_verrou_des_demandes = threading.Lock()
_maintenant = time.monotonic

_CONSIGNE = """\
Tu aides un coach de force à retoucher la TRAME d'un bloc d'entraînement.

La trame décrit une semaine type :
- les PRINCIPES sont les lignes des mouvements principaux, chacune avec un tier \
(1, 2 ou 3). Un principe ne porte pas de jour : c'est la GRILLE qui place \
« mouvement + tier » sur un jour, et toutes les lignes de ce mouvement et de ce \
tier tombent alors ce jour-là. Faire passer un principal d'un jour à un autre, \
c'est donc changer la grille (placer_mouvement), pas modifier ses lignes ;
- les ACCESSOIRES tombent chacun un jour donné, dans l'ordre où ils sont listés, \
après les principaux ;
- l'ORDRE DES MOUVEMENTS fixe l'ordre des principaux dans chaque séance.
Chaque ligne porte une étiquette (P3, A7) qui la désigne du début à la fin, même \
après des retraits et des ajouts.

Le vocabulaire du coach :
- un jour se dit par son nom ou par sa clé : « lundi » est le jour que la liste \
JOURS note « J1 (Lundi) ». Les outils acceptent l'un comme l'autre ;
- « primaire » veut dire tier 1, « secondaire » tier 2, « tertiaire » tier 3 ; \
« T1 », « T2 », « T3 » aussi. Le tier vient du MOT du coach, jamais d'une ligne \
existante qui ressemble à ce qu'il décrit.

Le coach décrit ses changements en langage courant. Traduis-les en appels \
d'outils, puis termine par une réponse courte.

- Ne touche que ce que le coach demande. Une ligne dont il ne parle pas reste \
telle quelle : ne corrige de ta propre initiative ni charge, ni incrément, ni \
RPE, ni note.
- Pour une ligne ajoutée, n'écris que ce que le coach a dit (séries, \
répétitions, tempo, repos, note). N'invente ni charge, ni RPE, ni incrément.
- Les repos s'écrivent en secondes : 90 pour 1'30.
- Prends le nom exact de la bibliothèque quand l'exercice y est. S'il n'y est \
pas, garde le nom du coach : l'outil le signale, et c'est le coach qui décidera \
de le créer ou de le remplacer.
- Un mouvement de l'ORDRE DES MOUVEMENTS est un principal : il s'ajoute en \
principe (ajouter_principe), jamais en accessoire, même si le coach ne dit pas \
de tier.
- Mettre un principal un jour, c'est le placer sur ce jour (placer_mouvement), \
puis ajouter sa ligne (ajouter_principe) si elle n'existe pas encore. Qu'il ne \
soit pas encore placé ce jour-là n'est pas un obstacle : le placer est le geste \
demandé.
- Si le coach ne dit pas le tier d'une ligne neuve, prends le plus petit tier où \
ce mouvement n'a encore aucune ligne, et dis lequel dans ta réponse. Si les trois \
sont pris, ne fais pas ce geste et demande le tier.
- Les variantes vont dans `variant`, pas dans le nom : SHRUG avec la variante \
ORIENTAL, et non « SHRUG ORIENTAL ».
- Un avertissement ⚠ rendu par un outil signale une trame incohérente (un \
placement sans ligne, une ligne placée nulle part). Corrige-le avant de finir, \
sauf si c'est exactement ce que le coach demande. Un ⚠ que tes gestes suivants \
ont résolu ne se mentionne pas.
- Si une demande est ambiguë ou impossible, ne devine pas : fais le reste.
- Quand un ÉCHANGE précède la demande, la trame porte DÉJÀ ce que tes réponses \
précédentes ont fait : ne rejoue aucun de ces gestes. La demande du coach \
corrige, complète, ou répond à ta dernière question — lis-la à la lumière de \
l'échange (« plutôt 4 séries » parle de la ligne dont il vient d'être question).

Chaque outil rend l'état du jour après ton geste, dans l'ordre de la séance : \
fie-toi à lui plutôt que de refaire un geste déjà passé. Regroupe dans un même \
tour tous les gestes qui ne dépendent pas les uns des autres.

Ta réponse finale s'adresse au coach, en français. Ne récapitule pas tes \
gestes : il les lit dans la grille, en vert et en rouge. Si tout est fait, \
réponds exactement « Rien à signaler. » et rien d'autre. Sinon, dis en une ou \
deux phrases ce que tu n'as pas pu faire ou ce qui demande son avis."""

_CHAMPS = {
    "type": "object",
    "description": "Les champs à écrire ; ceux qu'on ne nomme pas ne changent pas. "
                   "Une chaîne vide efface le champ.",
    "additionalProperties": False,
    "properties": {
        "sets": {"type": "string", "description": "Nombre de séries, ex. « 3 »."},
        "reps": {"type": "string", "description": "Répétitions, ex. « 8 », « 10/12 », « 8-10 »."},
        "repsUnit": {"type": "string", "enum": ["count", "sec"],
                     "description": "« sec » quand les répétitions sont une durée en secondes."},
        "weight": {"type": "string", "description": "Charge en kilos, ex. « 35 »."},
        "tempo": {"type": "string", "description": "Tempo, ex. « 3203 », « 1CT PAUSE », « DS »."},
        "rest": {"type": "string", "description": "Repos en SECONDES, en chiffres : « 90 »."},
        "aimedRPE": {"type": "string", "description": "RPE visé, ex. « 6.5 »."},
        "coachNote": {"type": "string", "description": "Consigne du coach pour cette ligne."},
        "variant": {"type": "array", "items": {"type": "string"},
                    "description": "Variantes cumulées, ex. [\"CABLE\", \"UNILATERAL\"]."},
        "format": {"type": "string", "description": "EMOM, AMRAP ou CLUSTER."},
        "clusterMode": {"type": "string", "description": "Durée du format, en secondes."},
        "clusterRest": {"type": "string", "description": "Repos entre les blocs d'un cluster."},
        "assistance": {"type": "string", "description": "Élastique d'assistance."},
        "increment": {"type": "string", "description": "Progression d'une semaine à l'autre."},
        "incrementUnit": {"type": "string", "enum": ["kg", "reps", "rpe", "sets"]},
        "weightLocked": {"type": "boolean", "description": "La charge ne progresse pas."},
        "kind": {"type": "string", "enum": ["training", "warmup", "rehab"]},
        "unbroken": {"type": "boolean",
                     "description": "Accessoire d'un groupe : sans lâcher jusqu'à la ligne suivante."},
    },
}
_ETIQUETTE = {"type": "string", "description": "L'étiquette de la ligne, ex. « A7 »."}
_JOUR = {"type": "string", "description": "Le jour de la grille : sa clé (« J1 ») ou son nom (« Lundi »)."}
_APRES = {"type": "string", "description": "Étiquette de la ligne APRÈS laquelle se placer."}
_AVANT = {"type": "string", "description": "Étiquette de la ligne AVANT laquelle se placer."}


def _outil(nom: str, description: str, proprietes: dict[str, Any], requis: list[str]) -> dict[str, Any]:
    return {"name": nom, "description": description,
            "input_schema": {"type": "object", "additionalProperties": False,
                             "properties": proprietes, "required": requis}}


#: Un outil par méthode publique de `Brouillon`, sous le même nom et avec les mêmes arguments.
OUTILS: list[dict[str, Any]] = [
    _outil("placer_mouvement",
           "Place un mouvement principal sur un jour à un tier, ou l'en retire (tier 0). "
           "C'est ainsi qu'un principal change de jour. Un jour porte UN SEUL tier par "
           "mouvement : le nouveau tier remplace celui que ce mouvement avait ce jour-là.",
           {"mouvement": {"type": "string"}, "jour": _JOUR,
            "tier": {"type": "integer", "enum": [0, 1, 2, 3]}}, ["mouvement", "jour", "tier"]),
    _outil("ordonner_mouvements",
           "Fixe l'ordre des mouvements principaux dans toutes les séances. "
           "Reprendre tous les mouvements de l'ordre actuel, une fois chacun. Ne déplace que le "
           "mouvement dont le coach parle : « X avant Y » met X juste avant Y, et le reste de "
           "l'ordre ne change pas.",
           {"ordre": {"type": "array", "items": {"type": "string"}}}, ["ordre"]),
    _outil("modifier_ligne", "Écrit les champs nommés d'une ligne, principe ou accessoire.",
           {"etiquette": _ETIQUETTE, "champs": _CHAMPS}, ["etiquette", "champs"]),
    _outil("retirer_ligne",
           "Retire une ligne de la trame, principe ou accessoire. Le rescapé d'un groupe de deux "
           "est délié de lui-même.",
           {"etiquette": _ETIQUETTE}, ["etiquette"]),
    _outil("ajouter_accessoire",
           "Ajoute un accessoire un jour donné : en fin de jour, ou après / avant une ligne de ce jour.",
           {"jour": _JOUR, "nom": {"type": "string", "description": "Le nom de l'exercice, sans variante."},
            "champs": _CHAMPS, "apres": _APRES, "avant": _AVANT}, ["jour", "nom", "champs"]),
    _outil("deplacer_accessoire",
           "Change un accessoire de jour ou de rang ; sans repère, il passe en fin de jour. "
           "Son groupe entier le suit.",
           {"etiquette": _ETIQUETTE, "jour": _JOUR, "apres": _APRES, "avant": _AVANT}, ["etiquette"]),
    _outil("ajouter_principe",
           "Ajoute une ligne à un mouvement principal, à un tier. Elle ne tombe un jour que si "
           "la grille y place ce mouvement à ce tier.",
           {"mouvement": {"type": "string"}, "tier": {"type": "integer", "enum": [1, 2, 3]},
            "champs": _CHAMPS, "apres": _APRES}, ["mouvement", "tier", "champs"]),
    _outil("lier", "Lie des accessoires d'un même jour en un groupe, dans l'ordre donné.",
           {"etiquettes": {"type": "array", "items": {"type": "string"}},
            "nature": {"type": "string", "enum": ["biset", "dropset", "circuit", "emom", "amrap"]}},
           ["etiquettes"]),
    _outil("delier", "Sort une ligne de son groupe.", {"etiquette": _ETIQUETTE}, ["etiquette"]),
]
_NOMS_DES_OUTILS = frozenset(o["name"] for o in OUTILS)


#: Ce qu'Anthropic exige comme audience du jeton Google présenté à l'échange.
_AUDIENCE = "https://api.anthropic.com"


def _fede() -> bool:
    return bool(settings.anthropic_federation_rule_id and settings.anthropic_organization_id)


def configure() -> bool:
    """La brique est-elle allumée ? Sans clé, ni fédération, ni CLI en local, la route
    refuse et le front ne propose rien."""
    return bool(settings.anthropic_api_key) or _fede() or settings.redacteur_par_la_cli


def _jeton_google() -> str:
    """Le jeton d'identité du compte de service de brokkr, pour l'audience d'Anthropic.

    Sur Cloud Run il vient du serveur de métadonnées ; en local, du fichier de
    `GOOGLE_APPLICATION_CREDENTIALS`. Il vit une heure : le SDK rappelle cette
    fonction avant l'expiration, on ne le garde donc nulle part."""
    import google.auth.transport.requests
    import google.oauth2.id_token

    return google.oauth2.id_token.fetch_id_token(google.auth.transport.requests.Request(), _AUDIENCE)


@functools.lru_cache(maxsize=1)
def _client() -> anthropic.Anthropic:
    """Le client Anthropic, construit une fois.

    ⚠️ UNE FOIS, et c'est ce qui rend la fédération tenable : l'échange du jeton
    Google contre un accès Anthropic appartient au client, qui le garde et le
    renouvelle. Un client par appel referait l'échange à chaque tour de modèle.

    ⚠️ La CLÉ l'emporte sur la fédération, comme dans le SDK. Sans l'une ni
    l'autre, `api_key=None` laisse le SDK chercher ailleurs (le profil de la CLI
    `ant`) : seul le script d'épreuve arrive là, la route est fermée par `configure()`.
    """
    if not settings.anthropic_api_key and _fede():
        return anthropic.Anthropic(
            credentials=anthropic.WorkloadIdentityCredentials(
                identity_token_provider=_jeton_google,
                federation_rule_id=settings.anthropic_federation_rule_id,
                organization_id=settings.anthropic_organization_id,
                service_account_id=settings.anthropic_service_account_id or None,
                workspace_id=settings.anthropic_workspace_id or None,
            ),
            timeout=60.0, max_retries=1)
    return anthropic.Anthropic(api_key=settings.anthropic_api_key or None, timeout=60.0, max_retries=1)


def _demander(systeme: list[dict[str, Any]], messages: list[dict[str, Any]]) -> Any:
    """UN tour de modèle. La seule fonction qui sort sur le réseau : les tests la remplacent.

    Lève les erreurs du SDK telles quelles ; `proposer` les traduit."""
    return _client().messages.create(
        model=settings.redacteur_modele,
        max_tokens=8000,
        system=systeme,
        tools=OUTILS,
        messages=messages,
        thinking={"type": "adaptive"},
        output_config={"effort": "medium"},
    )


def _systeme(vocabulaire: dict[str, list[str]]) -> list[dict[str, Any]]:
    """La partie STABLE de la requête : la consigne, puis le vocabulaire.

    ⚠️ Rien de variable ici — ni trame, ni texte du coach : le cache d'invite est
    un préfixe, et un octet qui change avant le repère le fait manquer."""
    listes = "\n".join(f"{titre} : {', '.join(vocabulaire.get(cle) or []) or '(aucun)'}"
                       for titre, cle in (("EXERCICES", "exercices"), ("VARIANTES", "variantes"),
                                          ("TEMPOS", "tempos"), ("FORMATS", "formats")))
    return [{"type": "text", "text": _CONSIGNE},
            {"type": "text", "text": "LA BIBLIOTHÈQUE\n" + listes, "cache_control": {"type": "ephemeral"}}]


def _executer(brouillon: Brouillon, nom: str, entree: Any) -> tuple[str, bool]:
    """Joue UNE opération. Rend son résultat et s'il est une erreur à corriger."""
    if nom not in _NOMS_DES_OUTILS or not isinstance(entree, dict):
        return f"outil inconnu : {nom}", True
    try:
        return getattr(brouillon, nom)(**entree), False
    except OperationRefusee as refus:
        return f"Refusé, rien n'a été modifié : {refus}", True
    except TypeError as defaut:
        # Un argument manquant ou en trop : le schéma n'est pas imposé au modèle.
        return f"Arguments invalides, rien n'a été modifié : {defaut}", True


def _ligne_au_contrat(ligne: dict[str, Any], modele: type) -> dict[str, Any]:
    """Une ligne de trame réduite aux champs du contrat de lecture.

    ⚠️ Le brouillon reçu est un dictionnaire LIBRE : le front y laisse des champs
    de calcul (`incrementRef`) que le modèle de lecture refuse. Une ligne neuve
    n'a pas d'identité : `''`, comme celles que l'éditeur crée."""
    sortie: dict[str, Any] = {}
    for champ in modele.model_fields:
        valeur = ligne.get(champ)
        if champ == "id":
            valeur = valeur or ""
        elif champ in ("variant", "weekRules"):
            # ⚠️ Les règles par semaine (FRE-272) traversent : le rédacteur ne sait
            # pas en poser, il ne doit pas en effacer.
            valeur = list(valeur or [])
        elif champ in BOOLEENS:
            valeur = bool(valeur)
        elif isinstance(valeur, str) and not valeur.strip():
            valeur = None
        sortie[champ] = valeur
    return sortie


def base_au_contrat(base: dict[str, Any]) -> dict[str, Any]:
    """La trame proposée dans la forme que l'éditeur tient en brouillon (`BaseDuBloc`)."""
    return {
        "daySplit": [{"day": j.get("day"), "label": j.get("label") or None, "tiers": j.get("tiers") or {}}
                     for j in base.get("daySplit") or []],
        "principles": [_ligne_au_contrat(l, PrincipeDeBase) for l in base.get("principles") or []],
        "accessories": [_ligne_au_contrat(l, AccessoireDeBase) for l in base.get("accessories") or []],
        "selectedPrincipaux": base.get("selectedPrincipaux"),
        "granularity": base.get("granularity") or {},
        "s1StartDate": base.get("s1StartDate") or None,
        "s1EndDate": base.get("s1EndDate") or None,
        "weeksPlanned": base.get("weeksPlanned"),
        "autoObjectives": bool(base.get("autoObjectives")),
    }


def _echange(precedents: list[dict[str, Any]]) -> str:
    """Les tours déjà joués, en clair, à glisser entre la trame et la demande.

    ⚠️ Du TEXTE dans le message du coach, pas des tours de modèle rejoués : les
    gestes d'alors ont déjà porté sur la trame qu'on envoie, et les rendre au
    modèle comme siens l'inviterait à les refaire."""
    if not precedents:
        return ""
    lignes = []
    for tour in precedents:
        lignes.append(f"Coach : {tour['text']}")
        lignes.append("Toi : " + (" ".join(tour.get("remarks") or []) or "(fait, rien à signaler)"))
    return "L'ÉCHANGE JUSQU'ICI (déjà appliqué à la trame ci-dessus)\n" + "\n".join(lignes) + "\n\n"


def compter_la_demande(uid: str) -> None:
    """Compte un échange de ce compte, avant d'appeler le modèle.

    Raises:
        ErreurMetier: `trop_de_propositions` (429), au-delà de `DEMANDES_PAR_HEURE`."""
    maintenant = _maintenant()
    with _verrou_des_demandes:
        demandes = _demandes[uid]
        while demandes and demandes[0] <= maintenant - 3600:
            demandes.popleft()
        if len(demandes) >= DEMANDES_PAR_HEURE:
            raise ErreurMetier("trop_de_propositions", status.HTTP_429_TOO_MANY_REQUESTS,
                               f"{DEMANDES_PAR_HEURE} demandes par heure au plus")
        demandes.append(maintenant)


def proposer(base: dict[str, Any], texte: str, vocabulaire: dict[str, list[str]],
             precedents: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Rend la trame retouchée selon `texte`, sans rien écrire.

    `vocabulaire` est la bibliothèque de la structure, par catégorie.
    `precedents` sont les tours déjà joués de l'échange (`text`, `remarks`) ;
    `base` est alors la trame que le dernier a proposée.

    Raises:
        ErreurMetier: `redacteur_indisponible` (503), sans clé ni fédération, ou
            quand le service ne répond pas ou que l'échange dépasse `ECHEANCE_S` ;
            `proposition_inapplicable` (422), quand le modèle
            refuse, se coupe ou ne conclut pas en `TOURS_MAX` tours.
    """
    if not configure():
        raise ErreurMetier("redacteur_indisponible", status.HTTP_503_SERVICE_UNAVAILABLE,
                           "la rédaction assistée n'est pas configurée")
    brouillon = Brouillon(base, exercices=vocabulaire.get("exercices") or [])
    systeme = _systeme(vocabulaire)
    messages: list[dict[str, Any]] = [{
        "role": "user",
        "content": f"LA TRAME\n{brouillon.decrire()}\n\n{_echange(precedents or [])}"
                   f"CE QUE LE COACH DEMANDE\n{texte}",
    }]
    gestes = 0
    fin = time.monotonic() + ECHEANCE_S
    for _ in range(TOURS_MAX):
        if time.monotonic() >= fin:
            logger.warning("rédacteur : échéance atteinte après %d gestes", gestes)
            raise ErreurMetier("redacteur_indisponible", status.HTTP_503_SERVICE_UNAVAILABLE,
                               "la rédaction a pris trop de temps")
        try:
            reponse = _demander(systeme, messages)
        # Sous fédération, deux pannes de plus précèdent l'appel, et ce sont les
        # mêmes vues d'ici : le jeton Google introuvable (`GoogleAuthError`), et
        # l'échange refusé par Anthropic (`WorkloadIdentityError` — une règle qui
        # ne reconnaît plus le compte de service). Ni l'une ni l'autre n'est une
        # `APIStatusError`.
        except (anthropic.APIConnectionError, anthropic.APIStatusError, anthropic.WorkloadIdentityError,
                google.auth.exceptions.GoogleAuthError) as defaut:
            # ⚠️ Le TYPE seulement : le message d'une erreur du SDK peut reprendre
            # un morceau de la requête, donc du texte du coach.
            logger.warning("rédacteur injoignable : %s", type(defaut).__name__)
            raise ErreurMetier("redacteur_indisponible", status.HTTP_503_SERVICE_UNAVAILABLE,
                               "le service de rédaction ne répond pas") from None
        if reponse.stop_reason == "end_turn":
            remarque = " ".join(b.text.strip() for b in reponse.content if b.type == "text").strip()
            if len(remarque) > MESSAGE_MAX:
                remarque = remarque[:MESSAGE_MAX - 1].rstrip() + "…"
            return {
                "base": brouillon.base,
                "remarks": [] if remarque in ("", "Rien à signaler.") else [remarque],
                "unknownMovements": [{"name": nom, "suggestions": voisins}
                                     for nom, voisins in brouillon.inconnus.items()],
                "operations": gestes,
            }
        if reponse.stop_reason != "tool_use":
            # `refusal`, `max_tokens`… : le modèle n'a pas conclu.
            logger.warning("rédacteur arrêté sans conclure : %s", reponse.stop_reason)
            break
        # ⚠️ Le contenu repart TEL QUEL, blocs de réflexion compris, et tous les
        # résultats dans UN message : c'est le contrat de la boucle d'outils.
        messages.append({"role": "assistant", "content": reponse.content})
        resultats = []
        for bloc in reponse.content:
            if bloc.type != "tool_use":
                continue
            rendu, erreur = _executer(brouillon, bloc.name, bloc.input)
            gestes += 0 if erreur else 1
            resultats.append({"type": "tool_result", "tool_use_id": bloc.id,
                              "content": rendu, "is_error": erreur})
        messages.append({"role": "user", "content": resultats})
    raise ErreurMetier("proposition_inapplicable", status.HTTP_422_UNPROCESSABLE_CONTENT,
                       "la description n'a pas abouti à une retouche de la trame")

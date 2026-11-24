"""Les GESTES qui retouchent une trame — une fonction par geste, liste close.

Un `Brouillon` tient une copie de la trame et une ÉTIQUETTE par ligne (`P3`,
`A7`). Chaque opération touche ce qu'on lui NOMME et rien d'autre : c'est ce qui
permet de les confier à un modèle (`redacteur.py`), puis de montrer l'écart.

Sans base de données ni réseau. Une opération rend l'état du jour touché, ou
lève `OperationRefusee` avec un message que l'appelant peut corriger.
"""

from __future__ import annotations

import copy
import difflib
import re
import unicodedata
from typing import Any

from app.entrainement.generation_semaine import nom_du_jour
from app.entrainement.prescription import (
    BOOLEENS, CHAMPS_COPIES, CHAMPS_PRESCRIPTION, MOUVEMENTS_PRINCIPAUX, NATURE_PAR_DEFAUT,
    champs_de_groupe,
)

#: Ce qu'une retouche peut écrire sur une ligne. Le NOM n'y est pas : changer de
#: mouvement est un retrait suivi d'un ajout, que l'écart montre comme tel.
CHAMPS_MODIFIABLES: frozenset[str] = (CHAMPS_PRESCRIPTION - {"name"}) | {"kind"}

_VOCABULAIRES: dict[str, tuple[str, ...]] = {
    "repsUnit": ("count", "sec"),
    "incrementUnit": ("kg", "reps", "rpe", "sets"),
    "kind": ("training", "warmup", "rehab"),
}
_NATURES: tuple[str, ...] = ("biset", "dropset", "circuit", "emom", "amrap")
_SECONDES = re.compile(r"^[0-9]+$")


def _sans_forme(texte: Any) -> str:
    """Un nom comparé sans casse ni accents : « mercredi » désigne « Mercredi »."""
    brut = unicodedata.normalize("NFD", str(texte or ""))
    return "".join(c for c in brut if not unicodedata.combining(c)).strip().upper()


class OperationRefusee(ValueError):
    """Le geste demandé n'a pas de sens sur cette trame. Rien n'a été modifié."""


class Brouillon:
    """Une trame en cours de retouche, et les étiquettes de ses lignes.

    ⚠️ Une étiquette désigne la MÊME ligne du début à la fin, quels que soient les
    retraits et les ajouts : elle n'est pas un rang. Une ligne retirée emporte la
    sienne, une ligne neuve en reçoit une jamais servie.

    `exercices` est le vocabulaire de la bibliothèque ; `None` désactive le
    contrôle des noms.
    """

    def __init__(self, base: dict[str, Any], exercices: list[str] | None = None) -> None:
        self.base = copy.deepcopy(base)
        self.base.setdefault("daySplit", [])
        self.base.setdefault("principles", [])
        self.base.setdefault("accessories", [])
        self._exercices = exercices
        self._lignes: dict[str, dict[str, Any]] = {}
        self._rang = {"P": 0, "A": 0}
        #: Les noms proposés qui ne sont pas dans la bibliothèque, et leurs voisins.
        self.inconnus: dict[str, list[str]] = {}
        for principe in self.base["principles"]:
            self._etiqueter("P", principe)
        for accessoire in self.base["accessories"]:
            self._etiqueter("A", accessoire)

    # ------------------------------------------------------------------ lecture

    def decrire(self) -> str:
        """La trame entière, en texte : la grille, puis chaque ligne sous son étiquette."""
        selection = self.base.get("selectedPrincipaux")
        parties = ["ORDRE DES MOUVEMENTS : " + ", ".join(MOUVEMENTS_PRINCIPAUX if selection is None else selection),
                   "", "PRINCIPES (placés sur les jours par la grille)"]
        parties += [f"  {self._etiquette(l)} {self._texte(l)}" for l in self.base["principles"]]
        parties += ["", "JOURS"]
        parties += [self.etat_du_jour(jour["day"]) for jour in self.base["daySplit"]]
        return "\n".join(parties)

    def etat_du_jour(self, jour: str) -> str:
        """⚠️ Dans l'ordre de la TRAME, pas celui des étiquettes : c'est ce rendu que
        l'appelant prend pour l'ordre de la séance. Une ligne insérée en tête et
        listée en dernier, il la redéplace sans fin."""
        entree = self._jour(jour)
        jour = entree["day"]
        tiers = ", ".join(f"{m} tier {t}" for m, t in (entree.get("tiers") or {}).items()) or "aucun"
        accessoires = [f"    {self._etiquette(l)} {self._texte(l)}"
                       for l in self.base["accessories"] if l.get("day") == jour]
        nom = nom_du_jour(entree, len(self.base["daySplit"]))
        return "\n".join([f"  {jour} ({nom}) — principaux : {tiers}",
                          *(accessoires or ["    (aucun accessoire)"])])

    def anomalies(self) -> list[str]:
        """Ce que la trame porte et qui ne génère rien — à corriger avant de finir."""
        principes = {(p.get("name"), p.get("tier")) for p in self.base["principles"]}
        places = {(m, t) for jour in self.base["daySplit"] for m, t in (jour.get("tiers") or {}).items()}
        dits = [f"{jour['day']} place {m} tier {t}, mais aucune ligne {m} de tier {t} n'existe"
                for jour in self.base["daySplit"] for m, t in (jour.get("tiers") or {}).items()
                if (m, t) not in principes]
        dits += [f"la ligne {e} ({l.get('name')} tier {l.get('tier')}) n'est placée sur aucun jour"
                 for e, l in self._lignes.items()
                 if e.startswith("P") and (l.get("name"), l.get("tier")) not in places]
        return dits

    # --------------------------------------------------------------- opérations

    def placer_mouvement(self, mouvement: str, jour: str, tier: int) -> str:
        """Place un mouvement principal sur un jour, à un tier — ou l'en retire (tier 0)."""
        if tier not in (0, 1, 2, 3):
            raise OperationRefusee("le tier vaut 1, 2 ou 3 — ou 0 pour retirer le mouvement du jour")
        entree = self._jour(jour)
        jour = entree["day"]
        tiers = entree.setdefault("tiers", {})
        if tier == 0:
            if mouvement not in tiers:
                raise OperationRefusee(f"{mouvement} n'est pas placé sur {jour}")
            del tiers[mouvement]
        else:
            tiers[mouvement] = tier
            selection = self.base.get("selectedPrincipaux")
            if selection is not None and mouvement not in selection:
                selection.append(mouvement)
        return self._rendu(jour)

    def ordonner_mouvements(self, ordre: list[str]) -> str:
        """Fixe l'ordre des mouvements principaux dans toutes les séances."""
        selection = self.base.get("selectedPrincipaux")
        actuel = MOUVEMENTS_PRINCIPAUX if selection is None else selection
        if selection is not None and (sorted(ordre) != sorted(actuel) or len(set(ordre)) != len(ordre)):
            raise OperationRefusee("l'ordre doit reprendre exactement ces mouvements, une fois chacun : "
                                   + ", ".join(actuel))
        self.base["selectedPrincipaux"] = list(ordre)
        return "ordre des mouvements : " + ", ".join(ordre) + self._alertes()

    def modifier_ligne(self, etiquette: str, champs: dict[str, Any]) -> str:
        """Écrit les champs NOMMÉS d'une ligne ; les autres ne bougent pas.

        ⚠️ Un champ qui appartient au GROUPE (repos et séries d'un bi-set) s'écrit
        sur tous ses membres : à l'enregistrement, c'est la valeur du premier
        membre qui gagnerait, et la retouche d'un autre serait perdue."""
        ligne = self._ligne(etiquette)
        propres = self._champs_propres(champs, principe=etiquette.startswith("P"))
        ligne.update(propres)
        partages = [c for c in champs_de_groupe(ligne.get("groupKind")) if c in propres]
        for membre in self._membres(ligne):
            membre.update({c: propres[c] for c in partages})
        return f"{etiquette} {self._texte(ligne)}" + self._alertes()

    def retirer_ligne(self, etiquette: str) -> str:
        """Retire une ligne de la trame. Le rescapé d'un groupe de deux n'est plus lié."""
        ligne = self._ligne(etiquette)
        autres = [m for m in self._membres(ligne) if m is not ligne]
        table = self.base["principles" if etiquette.startswith("P") else "accessories"]
        table[:] = [l for l in table if l is not ligne]
        del self._lignes[etiquette]
        if len(autres) == 1:
            self._delier(autres[0])
        return (f"{etiquette} retirée" if etiquette.startswith("P")
                else self.etat_du_jour(ligne["day"])) + self._alertes()

    def ajouter_principe(self, mouvement: str, tier: int, champs: dict[str, Any],
                         apres: str | None = None) -> str:
        """Ajoute une ligne de principe. Elle ne tombe un jour que si la grille y place ce tier."""
        if tier not in (1, 2, 3):
            raise OperationRefusee("le tier d'un principe vaut 1, 2 ou 3")
        ligne = self._neuve(self._nom_connu(mouvement), champs, principe=True)
        ligne["tier"] = tier
        self._inserer(self.base["principles"], ligne, apres=apres, avant=None, prefixe="P")
        etiquette = self._etiqueter("P", ligne)
        return f"{etiquette} {self._texte(ligne)}" + self._alertes()

    def ajouter_accessoire(self, jour: str, nom: str, champs: dict[str, Any],
                           apres: str | None = None, avant: str | None = None) -> str:
        """Ajoute un accessoire un jour donné : en fin de jour, ou après / avant une ligne."""
        jour = self._jour(jour)["day"]
        ligne = self._neuve(self._nom_connu(nom), champs, principe=False)
        ligne.update(day=jour, groupId=None, groupKind=None, unbroken=False)
        self._inserer(self.base["accessories"], ligne, apres=apres, avant=avant, prefixe="A", jour=jour)
        etiquette = self._etiqueter("A", ligne)
        return f"{etiquette} ajoutée\n" + self._rendu(jour)

    def deplacer_accessoire(self, etiquette: str, jour: str | None = None,
                            apres: str | None = None, avant: str | None = None) -> str:
        """Change un accessoire de jour ou de rang. Son groupe entier le suit."""
        if not etiquette.startswith("A"):
            raise OperationRefusee("seul un accessoire se déplace ; un principe se place avec placer_mouvement")
        ligne = self._ligne(etiquette)
        cible = self._jour(jour or ligne["day"])["day"]
        deplaces = self._membres(ligne) or [ligne]
        if any(self._lignes.get(repere) in deplaces for repere in (apres, avant) if repere):
            raise OperationRefusee("le repère fait partie de ce qui se déplace")
        table = self.base["accessories"]
        table[:] = [l for l in table if all(l is not d for d in deplaces)]
        for deplace in deplaces:
            deplace["day"] = cible
        premier, *suite = deplaces
        self._inserer(table, premier, apres=apres, avant=avant, prefixe="A", jour=cible)
        rang = next(i for i, l in enumerate(table) if l is premier)
        table[rang + 1:rang + 1] = suite
        return self._rendu(cible)

    def lier(self, etiquettes: list[str], nature: str = NATURE_PAR_DEFAUT) -> str:
        """Lie des accessoires d'un même jour en un groupe, dans l'ordre donné."""
        if nature not in _NATURES:
            raise OperationRefusee("la nature d'un groupe vaut : " + ", ".join(_NATURES))
        lignes = [self._ligne(e) for e in etiquettes]
        if len(lignes) < 2 or any(not e.startswith("A") for e in etiquettes):
            raise OperationRefusee("un groupe lie au moins deux accessoires")
        if len({l["day"] for l in lignes}) != 1:
            raise OperationRefusee("les lignes d'un groupe tombent le même jour")
        if any(l.get("groupId") for l in lignes):
            raise OperationRefusee("une de ces lignes est déjà dans un groupe : la délier d'abord")
        table = self.base["accessories"]
        premier, *suite = lignes
        table[:] = [l for l in table if all(l is not s for s in suite)]
        rang = next(i for i, l in enumerate(table) if l is premier)
        table[rang + 1:rang + 1] = suite
        gid = f"g-{'-'.join(etiquettes)}"
        for ligne in lignes:
            ligne.update(groupId=gid, groupKind=nature)
        return self._rendu(premier["day"])

    def delier(self, etiquette: str) -> str:
        """Sort une ligne de son groupe. Un groupe réduit à un membre disparaît."""
        ligne = self._ligne(etiquette)
        if not ligne.get("groupId"):
            raise OperationRefusee(f"{etiquette} n'est dans aucun groupe")
        autres = [m for m in self._membres(ligne) if m is not ligne]
        self._delier(ligne)
        if len(autres) == 1:
            self._delier(autres[0])
        return self._rendu(ligne["day"])

    # ------------------------------------------------------------------ rouages

    def _etiqueter(self, prefixe: str, ligne: dict[str, Any]) -> str:
        etiquette = f"{prefixe}{self._rang[prefixe]}"
        self._rang[prefixe] += 1
        self._lignes[etiquette] = ligne
        return etiquette

    def _etiquette(self, ligne: dict[str, Any]) -> str:
        return next(e for e, l in self._lignes.items() if l is ligne)

    def _ligne(self, etiquette: str) -> dict[str, Any]:
        if etiquette not in self._lignes:
            raise OperationRefusee(f"aucune ligne ne porte l'étiquette {etiquette}")
        return self._lignes[etiquette]

    def _jour(self, jour: str) -> dict[str, Any]:
        """L'entrée de la grille que `jour` désigne : par sa clé (« J1 ») ou par
        son nom (« lundi », le libellé posé par le coach).

        ⚠️ L'appelant écrit `entree["day"]`, jamais ce qu'il a reçu : `day`
        rattache les accessoires à leur jour par égalité de chaîne, et un
        accessoire rangé sous « lundi » ne tomberait dans aucune séance."""
        grille = self.base["daySplit"]
        for entree in grille:
            if entree.get("day") == jour:
                return entree
        voulu = _sans_forme(jour)
        nommes = [e for e in grille
                  if voulu and voulu in (_sans_forme(e.get("day")), _sans_forme(nom_du_jour(e, len(grille))))]
        if len(nommes) == 1:
            return nommes[0]
        connus = ", ".join(f"{e.get('day', '')} ({nom_du_jour(e, len(grille))})" for e in grille)
        if nommes:
            raise OperationRefusee(f"plusieurs jours s'appellent {jour} : donner sa clé (jours : {connus})")
        raise OperationRefusee(f"le jour {jour} n'existe pas dans la grille (jours : {connus})")

    def _membres(self, ligne: dict[str, Any]) -> list[dict[str, Any]]:
        gid = (ligne.get("groupId") or "").strip()
        if not gid:
            return []
        return [l for l in self.base["accessories"] if l.get("groupId") == gid and l.get("day") == ligne.get("day")]

    @staticmethod
    def _delier(ligne: dict[str, Any]) -> None:
        ligne.update(groupId=None, groupKind=None, unbroken=False)

    def _nom_connu(self, nom: str) -> str:
        """Le nom tel que la bibliothèque l'écrit. Un inconnu est GARDÉ et signalé :
        c'est au coach de dire s'il le crée ou le remplace, pas au rédacteur."""
        propre = (nom or "").strip()
        if not propre:
            raise OperationRefusee("le nom de l'exercice est vide")
        if self._exercices is None or propre in self._exercices:
            return propre
        meme = next((e for e in self._exercices if e.upper() == propre.upper()), None)
        if meme is not None:
            return meme
        # Les voisins : ceux qui partagent un MOT d'abord (« FLY »), puis ceux qui
        # s'écrivent presque pareil. La ressemblance de lettres seule rate
        # « PECTORAL FLY » pour « SCAPULAR FLY ».
        par_majuscules = {e.upper(): e for e in self._exercices}
        mots = set(propre.upper().split())
        voisins = [e for e in par_majuscules if mots & set(e.split())]
        voisins += [e for e in difflib.get_close_matches(propre.upper(), list(par_majuscules), n=3, cutoff=0.6)
                    if e not in voisins]
        self.inconnus[propre] = [par_majuscules[v] for v in voisins[:4]]
        return propre

    def _champs_propres(self, champs: dict[str, Any], principe: bool) -> dict[str, Any]:
        permis = CHAMPS_MODIFIABLES | ({"tier"} if principe else {"unbroken"})
        refuses = sorted(set(champs) - permis)
        if refuses:
            raise OperationRefusee(f"champs inconnus : {', '.join(refuses)}. Champs possibles : "
                                   + ", ".join(sorted(permis)))
        propres: dict[str, Any] = {}
        for cle, valeur in champs.items():
            if cle in BOOLEENS:
                if not isinstance(valeur, bool):
                    raise OperationRefusee(f"{cle} vaut vrai ou faux")
            elif cle == "tier":
                if valeur not in (1, 2, 3):
                    raise OperationRefusee("le tier d'un principe vaut 1, 2 ou 3")
            elif cle == "variant":
                valeur = [str(v).strip() for v in (valeur or []) if str(v).strip()]
            else:
                valeur = str(valeur).strip() if valeur is not None else None
                valeur = valeur or None
                if cle in _VOCABULAIRES and valeur is not None and valeur not in _VOCABULAIRES[cle]:
                    raise OperationRefusee(f"{cle} vaut : {', '.join(_VOCABULAIRES[cle])}")
                if cle == "rest" and valeur is not None and not _SECONDES.match(valeur):
                    raise OperationRefusee("le repos s'écrit en secondes, en chiffres : 90 pour 1'30")
            propres[cle] = valeur
        return propres

    def _neuve(self, nom: str, champs: dict[str, Any], principe: bool) -> dict[str, Any]:
        ligne: dict[str, Any] = {c: (False if c in BOOLEENS else None) for c in CHAMPS_COPIES}
        ligne.update(name=nom, variant=[])
        ligne.update(self._champs_propres({c: v for c, v in champs.items() if c != "tier"}, principe))
        return ligne

    def _inserer(self, table: list[dict[str, Any]], ligne: dict[str, Any], *, apres: str | None,
                 avant: str | None, prefixe: str, jour: str | None = None) -> None:
        if apres and avant:
            raise OperationRefusee("donner « après » ou « avant », pas les deux")
        repere = apres or avant
        if repere is None:
            # En fin de jour : après le dernier accessoire de ce jour, s'il y en a un.
            derniers = [i for i, l in enumerate(table) if jour is not None and l.get("day") == jour]
            table.insert(derniers[-1] + 1 if derniers else len(table), ligne)
            return
        if not repere.startswith(prefixe):
            raise OperationRefusee(f"le repère {repere} n'est pas une ligne de la même table")
        voisine = self._ligne(repere)
        if jour is not None and voisine.get("day") != jour:
            raise OperationRefusee(f"le repère {repere} tombe {voisine.get('day')}, pas {jour}")
        if (voisine.get("groupId") or "").strip():
            # Jamais AU MILIEU d'un groupe : ses membres restent consécutifs.
            membres = self._membres(voisine)
            voisine = membres[-1] if apres else membres[0]
        rang = next(i for i, l in enumerate(table) if l is voisine)
        table.insert(rang + 1 if apres else rang, ligne)

    def _texte(self, ligne: dict[str, Any]) -> str:
        variantes = f" [{' + '.join(ligne['variant'])}]" if ligne.get("variant") else ""
        morceaux = [f"{ligne.get('name')}{variantes}"]
        if ligne.get("tier"):
            morceaux.append(f"tier {ligne['tier']}")
        morceaux.append(f"{ligne.get('sets') or '?'} × {ligne.get('reps') or '?'}"
                        + (" s" if ligne.get("repsUnit") == "sec" else ""))
        for libelle, cle in (("charge", "weight"), ("tempo", "tempo"), ("format", "format"),
                             ("durée", "clusterMode"), ("repos", "rest"), ("RPE", "aimedRPE"),
                             ("assistance", "assistance"), ("note", "coachNote")):
            if ligne.get(cle):
                morceaux.append(f"{libelle} {ligne[cle]}")
        if ligne.get("increment"):
            morceaux.append(f"incrément {ligne['increment']} {ligne.get('incrementUnit') or 'kg'}")
        if ligne.get("groupId"):
            morceaux.append(f"groupe {ligne['groupId']} ({ligne.get('groupKind') or NATURE_PAR_DEFAUT})"
                            + (", sans lâcher" if ligne.get("unbroken") else ""))
        return " · ".join(morceaux)

    def _rendu(self, jour: str) -> str:
        return self.etat_du_jour(jour) + self._alertes()

    def _alertes(self) -> str:
        dits = self.anomalies()
        return ("\n⚠ " + "\n⚠ ".join(dits)) if dits else ""

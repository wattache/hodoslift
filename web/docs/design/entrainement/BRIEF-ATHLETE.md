# Entraînement — mode athlète (téléphone)

**Fichier unique de ce chantier.** Besoin, mesures, décisions, ce qui reste ouvert. Écrit le 15/12/2026, compléments le 16/12. Codé le 16/12 en bêta par athlète, **retiré le 28/12** à la demande de William : personne ne l'avait allumé. Le code vit dans l'historique git (`web/src/components/seance-athlete/`, de 22529d9 à b838c33).

Visuels, dans ce dossier :

| Fichier | Ce qu'il montre |
|---|---|
| `athlete-phone.png` | Les cinq écrans côte à côte : arrivée, entre deux séries, série par série, historique, fin |
| `maquette-athlete-telephone.html` | La même planche, en HTML statique (les polices viennent de `web/node_modules`) |
| `athlete-phone-complements.png` | Douze écrans de plus (6 à 17) : ce que la première planche ne dessinait pas (§6) |
| `maquette-athlete-complements.html` | La même planche, générée avec les styles de la première |

⚠️ Maquette jetable : elle dit l'ordre, la hiérarchie et les couleurs, pas la façon de coder. Elle n'est pas cliquable et n'a pas été essayée au pouce sur un vrai téléphone.

---

## 0. D'où ça vient

Un athlète a demandé un lien direct de l'exercice vers les semaines précédentes : l'exercice du jour ne montre que la moyenne de RPE de la semaine passée, pas le détail par série (bench à 100 kg, trois séries, RPE 8 puis 9 puis 10). Un parcours de l'app au téléphone (375 px) avait relevé la même semaine quatre frictions sur cet écran : les champs de reps et de charge sous la ligne de flottaison, un chrono qui compte au lieu de décompter, neuf ouvertures et neuf listes déroulantes pour noter neuf lignes, une barre flottante qui recouvre le contenu.

William a demandé un revamp complet de l'écran plutôt qu'un ajout.

## 1. Le besoin

À la salle, entre deux séries, l'athlète veut savoir quoi mettre sur la barre, puis laisser une trace en un geste.

## 2. Mesures (production, lecture seule, 60 jours, relevées le 15/12/2026)

Sur 17 453 lignes programmées et 2 793 séances :

| Ce que l'athlète remplit | Part des lignes |
|---|---|
| un RPE | 70 % |
| la charge réelle | 34 % |
| les reps réelles | 20 % |
| le détail par série | 14 % |
| le repos pris | 10 % |
| un mot | 4 % |

- Le coach prescrit une charge sur 44 % des lignes, un RPE visé sur 55 %.
- Quand un RPE est visé, 96 % des saisies tombent à 1,5 point ou moins de lui.
- Une séance : 6 lignes en médiane, 8 au 90ᵉ centile, 15 au plus. La forme du jour est notée sur 47 % des séances.
- Un bloc : 4 semaines en médiane, 5 au 90ᵉ centile, 11 au plus. Une ligne détaillée : 3 séries en médiane, 4 au 90ᵉ centile, 10 au plus.

## 3. Décisions (William, 15/12)

1. **Périmètre : tout l'écran de séance en mode Athlète, au téléphone.** Le mode Coach et les autres onglets ne bougent pas.
2. **Un RPE suffit pour dire « fait ».** Le série par série reste une option, à un geste, pré-rempli avec le prévu.
3. **Passent derrière un second geste** : la gêne, un mot, le repos pris, la courbe du bloc.
4. **L'historique vit dans un volet, et seulement là** (« Volet seul »). Pas de ligne « Dernière fois » sur l'écran. Un bouton « Historique » sous la charge du jour ouvre le bloc semaine par semaine, série par série, de la plus récente à la plus ancienne ; la rangée des kilos n'apparaît que si la charge a changé d'une série à l'autre ; la courbe est au bout du volet. Il remplace « Sur ce bloc » en ligne.

## 4. Ce que la maquette propose, et que William a trouvé bien

- **Le haut de page tient en trois lignes** : la séance et son compte (`1/6`), le programme · bloc · semaine (qui s'ouvre pour changer), les onglets des séances. La forme du jour est une rangée de cinq touches, qui se réduit à « forme 4/5 » une fois notée.
- **Le premier exercice non noté est déjà ouvert.** Ouvert, il n'a pas de cadre : pleine largeur, un fond.
- **La prescription est en gros** (`3 × 5 à 102.5 kg`), la charge en or.
- **Plus de cases « réel »** : on touche un chiffre de la prescription pour le corriger. Ce qui s'écarte passe en or, avec « prévu 30 kg » dessous.
- **Sept touches de RPE centrées sur le visé** remplacent la liste déroulante ; des flèches donnent le reste de l'échelle. La touche du visé porte un filet or.
- **« repos 3' » se touche et lance un compte à rebours**, dans une barre au-dessus de la navigation (`+30 s`, fermer). Il remplace le chrono qui compte.
- **Un exercice noté se replie sur une ligne** avec son RPE dans la couleur de l'échelle ; si la charge a varié, la ligne donne la fourchette (`102.5 → 107.5 kg`).
- **Série par série** : une rangée par série (reps, charge, RPE), les touches de RPE suivent la série en cours.
- **La fin de séance est un constat** : le RPE moyen face au visé, les écarts au prévu, et « Partager la séance ».

## 5. Proposé et non contredit — à confirmer au moment de coder

- Pas de « Un mot au coach » en fin de séance : le mot reste par exercice, sans champ nouveau côté serveur.
- La carte d'identité et le panneau « Objectifs techniques » sortent de cet écran ; la pastille d'objectif reste sur l'exercice.

## 6. Compléments (16/12, à relire)

Dessinés sur `athlete-phone-complements.png`. Les cas sont choisis d'après la production (60 jours, lecture seule, relevé le 16/12) : 19 453 lignes, dont 56 % sans charge (90 % d'entre elles avec un RPE visé), 801 tenues en secondes, 239 avec élastique, des fourchettes de reps (« 10-12 », « 8/10 ») parmi les plus fréquentes ; formats de ligne EMOM 313, cluster 95, E1'30MOM 29, AMRAP 16 ; groupes bi-set 922, circuit 168, EMOM en rotation 108, aucun dropset ni AMRAP de groupe.

| Écran | Ce qu'il propose |
|---|---|
| 6 · Sans charge | la prescription en gros sans « à … kg » ; l'élastique à la place de la charge, en or ; une fourchette se corrige comme un chiffre |
| 7 · EMOM et cluster | pastille bleue pour le minuté ; « lancer l'EMOM » remplace « repos » et la barre compte les tours ; le cluster garde son motif |
| 8 · Groupes chronométrés | l'en-tête commande : durée et compteur de tours bouclés (AMRAP), MIN 1/2/3 (EMOM en rotation), tours et repos (circuit) |
| 9 · Gêne | volet : où (face, dos), combien sur 10, à quelle gêne suivie rattacher |
| 10 · Un mot | volet bas : un champ, « Enregistrer » ; un point or sur la ligne ensuite |
| 11 · Repos pris | volet bas : dix touches centrées sur le prescrit, pré-rempli par le chrono |
| 12 · Choix de semaine | volet : semaines du bloc avec dates et lignes notées, autres blocs ; la bascule Athlète / Coach y vit, comptes doubles seulement |
| 13 · Historique long | le volet monte et défile ; cinq séries ou plus passent sur deux rangées de quatre |
| 14 · Historique vide | « Première fois sur ce bloc », et le lien vers les blocs précédents s'il y en a |
| 15 · Chargement | haut de page tout de suite, lignes en gris à leur hauteur |
| 16 · Hors ligne, puis échec | le badge d'enregistrement quitte le bandeau flottant pour la ligne du titre : coche or, nuage barré or, alerte rouge ; la ligne refusée le dit sur place avec « Réessayer » |
| 17 · En anglais | l'arrivée traduite tient à 375 px |

À trancher par William :

- **La bascule Athlète / Coach dans le volet de semaine** (écran 12) : deux touchers au lieu d'un, mais plus rien ne flotte sur le contenu.
- **Le badge d'enregistrement sur la ligne du titre** (écran 16) : il remplace le bandeau collant posé le 10/12 (`3dfac26`), que ce chantier retire.
- **Le compte à rebours qui pré-remplit « Repos pris »** (écran 11) : nouveau, rien ne le fait aujourd'hui.

Toujours pas dessiné : le volet « À qui signaler » d'un athlète sans kiné (il existe déjà), le dropset (aucun en production sur 60 jours), les lignes kiné et d'échauffement dans la séance de l'athlète.

## 7. Pour coder

- L'écran est `web/src/components/training/session-table.tsx` ; la progression en ligne est dans `web/src/components/training/progression/`, nourrie par `exercise-progression-data.ts`, qui ne porte aujourd'hui qu'un RPE par semaine.
- Le détail par série existe déjà dans le contrat (`feltRPEBySet`, `repsDoneBySet`, `weightDoneBySet`) : a priori pas de changement serveur pour l'historique, à vérifier.
- Les couleurs de RPE sont celles de `rpeDotColor` (`web/src/lib/rpe.ts`).
- Sur la maquette, les boutons « repos » et « Historique » font 30 px de haut : dans l'app, le plancher du doigt est de 44 px.
- Au téléphone, une rangée ne défile pas de côté et ne cache rien : elle passe à la ligne.
- La barre flottante qui recouvre le contenu (badge d'enregistrement, bascule Athlète / Coach, rendue collante au téléphone par `3dfac26`) se retire dans ce chantier : voir les écrans 12 et 16.

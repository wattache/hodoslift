# Le bloc du kiné démarre par les dates

Plan du 17/12/2026. Rien n'est codé.

## Le défaut

Chez Sofiane, le kiné a réécrit la trame de son bloc démarré le 26/10 (macro 2 >
bloc 2), en croyant préparer la suite. Cette trame ne peut atteindre aucune semaine :

- **Sa semaine 1 est faite.** Sofiane y a noté ses RPE, et une semaine qui porte du
  réalisé ne se réécrit pas.
- **Son bloc enjambe ceux du coach.** Le bloc 3 du coach compte comme ses semaines
  5 à 8 (`semaines_lues.numero_kine`). « BASE » ouvre donc toujours la trame rangée
  à sa semaine 1, celle du 26/10 (`placeDeLaTrameDuKine`).
- **« Nouveau bloc » est refusé.** La semaine suivante se cherche dans le bloc du
  coach où vit la trame, et le coach a déjà ouvert le bloc suivant.
- **Le programme s'arrête au 13/12.** Il n'y a aucune semaine à venir où démarrer.

## La règle

> **Le kiné génère : son bloc démarre la semaine qui suit la semaine en cours, par
> les dates.**

| cas | ce qui se passe |
| -- | -- |
| la semaine d'après existe chez le coach | ses lignes y sont posées tout de suite ; elle devient sa semaine 1 |
| elle n'existe pas encore | rien n'est créé ; le bloc est **prévu** à partir de cette date, et l'athlète en voit l'aperçu |
| le coach crée ensuite la semaine qui tombe à cette date | brokkr y pose les lignes du kiné de lui-même ; l'aperçu disparaît |

- **La semaine en cours :** celle dont les dates couvrent aujourd'hui. S'il n'y en a
  pas, comme chez Sofiane après le 13/12, c'est la semaine qui commence après
  aujourd'hui, en partant du lundi.
- **Le kiné ne crée jamais de semaine.** Deux semaines aux mêmes dates restent
  impossibles, et le coach garde la main sur la structure.

## 1. brokkr : où vit un bloc prévu

**La trame ne peut pas attendre sur un bloc du coach.** Si le bloc du kiné en cours a
démarré dans le bloc du coach où se trouve l'athlète, la trame de ce bloc du coach
est déjà la sienne. La trame du bloc suivant n'a pas d'autre place où vivre.

**Recommandé : une table `blocs_kine_prevus`.** Une ligne au plus par programme :

| colonne | rôle |
| -- | -- |
| `program_id` | clé, avec la clé étrangère vers `programs` |
| `debut` | le lundi de la semaine 1 prévue |
| `trame` | jsonb : les lignes de trame `rehab`, au format `BaseAccessory` du contrat |
| `kine_uid`, `cree_le` | l'auteur et la date |

- **La migration porte son `GRANT brokkr_app`** (FRE-273).
- **Un invariant s'ajoute à `make invariants` :** aucun bloc prévu dont la semaine
  existe déjà. C'est lui qui attrape un chemin de création oublié.
- **L'alternative,** rattacher les trames du kiné à ses propres blocs plutôt qu'à
  ceux du coach, est plus juste mais refait la lecture de tout l'arbre. Elle est
  hors de ce plan.

## 2. brokkr : générer

`generate-week` pour le kiné (`natures = {rehab}`) :

1. La semaine cible devient « celle qui suit la semaine en cours, par les dates »,
   cherchée dans **tout le programme**, plus seulement dans le bloc de l'URL. Ça
   remplace la règle « après la dernière semaine commencée » de
   `semaine_du_domaine`.
2. **Si elle existe,** c'est le chemin d'aujourd'hui : copie de la trame dans la
   BASE du bloc du coach qui porte cette semaine, génération dans la semaine, et
   `debut_de_bloc_kine` posé sur elle. Le bloc du kiné en cours s'arrête donc là,
   sans que `newBlock` soit demandé.
3. **Si elle n'existe pas,** on écrit `blocs_kine_prevus` (`debut`, `trame`) et on
   répond `201 {prevu: {debut}}` au lieu d'une semaine. Le contrat change
   (`make contrat`).
4. **Un bloc déjà prévu se remplace.** Le kiné retouche sa trame dans la BASE et
   régénère : la ligne de `blocs_kine_prevus` est réécrite (date et trame). Le front
   le dit avant, par une confirmation « Remplace le bloc prévu au 21/12 ». Pas de
   route d'édition dédiée.

## 3. brokkr : poser le bloc prévu quand la semaine apparaît

Une seule fonction, `poser_le_bloc_kine_prevu(conn, program_id)`, appelée dans la
transaction de chaque chemin qui crée une semaine ou en change les dates :

| chemin | fichier |
| -- | -- |
| `POST /blocks/{b}/generate-week` | `routes_training_structure.py` (`inserer_la_semaine`) |
| `POST /blocks/{b}/next-week` | idem |
| `POST /blocks/{b}/weeks` (à la main, duplication) | `arbre_creation.creer_semaine` |
| `POST /macros`, `POST /macros/{m}/blocks`, s'ils portent des semaines | `routes_training_structure.py` |
| `PATCH /weeks/{w}` (dates) | idem |
| `PUT /blocks/{b}/base` avec `weekDates` | `metier.redater_les_semaines` |
| `PUT /weeks/{w}/content` | idem |

Ce qu'elle fait :

- elle cherche la première semaine du programme dont `start_date >= debut` ;
- si elle n'existe pas, elle ne fait rien ;
- sinon, elle copie la trame dans la BASE du bloc du coach, génère les lignes du kiné
  dans la semaine, comme le report de `generate-week`, pose `debut_de_bloc_kine`, et
  supprime la ligne de `blocs_kine_prevus`.

Elle s'exécute pour le compte du coach, mais n'écrit que des lignes `rehab`, exactement
celles de la trame du kiné. Le geste du coach (séances, ordre) ne change pas.

⚠️ **Les jours :** la trame du kiné vise des jours (J1…J5) du découpage du coach.
Si le nouveau macro découpe autrement, la règle existante s'applique : une séance
que la trame ne génère plus reste tant qu'elle porte une ligne du kiné. À vérifier
sur le cas du nouveau macro de Sofiane.

## 4. Lecture : l'aperçu pour l'athlète (et le staff)

- **La route `GET /programs/{p}/kine/apercu`** est ouverte à l'athlète et au staff
  qui lit le programme. Elle rend `{debut, semaine: SemaineLue}` : la semaine que la
  trame prévue génère (`generer_semaine`, lignes `rehab` seules), ou `null` s'il n'y
  a rien de prévu.
- **L'écran de l'athlète** (vue classique et écran bêta) affiche une carte « À venir
  avec ton kiné · à partir du lundi 21/12 ». Elle ouvre les séances en lecture : les
  noms, la prescription, les vidéos, sans rien à noter.
- **Le coach** voit la même carte, en lecture, dans son arbre : il sait ce que le kiné
  a prévu avant de créer sa semaine.
- **Le kiné** voit, dans sa BASE, que son bloc est prévu au 21/12 et attend la
  semaine du coach. Il n'y a plus de refus muet.

## 5. Le cas de Sofiane, sur demande seulement

C'est une écriture en prod, lancée **sur ordre de William**. La nouvelle trame (14
accessoires, macro 2 > bloc 2) fait foi.

1. Copier ces 14 lignes dans `blocs_kine_prevus`, avec le début que William donnera.
2. Remettre dans la BASE du bloc 2 la trame qu'avait générée la semaine 1 (Y raise,
   Push ups), ou la vider, à trancher.
3. « Supprimer le reste » : à préciser avant d'y toucher.

## Vérification

- **pytest, chacune vue rouge sur sa faute :**
  - la semaine d'après existe : les lignes y sont, et le bloc en cours s'arrête ;
  - elle n'existe pas : rien n'est créé, le bloc est prévu ;
  - **un test paramétré sur CHAQUE chemin du tableau 3** : la semaine apparaît à la
    date, les lignes y sont et le bloc prévu disparaît. La faute qui le fait rougir :
    un chemin qui n'appelle pas `poser_le_bloc_kine_prevu` ;
  - un athlète lit l'aperçu ; un staff extérieur au programme est refusé.
- **`make invariants` :** le nouvel invariant rougit sur un bloc prévu dont la semaine
  existe.
- **Le harnais réel :** un scénario qui part du kiné qui génère sans semaine
  d'après, passe par l'athlète qui voit l'aperçu et par le coach qui crée la semaine,
  et finit avec les lignes en base, lues par `colonne()`.
- **Mesure avant de coder :** combien de programmes ont aujourd'hui un bloc kiné qui
  enjambe un bloc du coach, ou une trame `rehab` sur un bloc dont la semaine 1 est
  faite. C'est la population que la règle change.

## Décisions (17/12)

- **Le kiné régénère alors qu'un bloc est prévu :** le nouveau remplace l'ancien,
  après une confirmation dans le front.
- **Le coach ne saute pas de semaine.** Le bloc prévu se pose dans la première
  semaine qui commence à `debut` ou après ; l'invariant attrape le reste.
- **Par les dates, sur le découpage de l'athlète.** La semaine visée suit la
  semaine en cours avec sa longueur (pas forcément un lundi, pas forcément
  7 jours) ; sans semaine datée, le lundi suivant.
- **La semaine attend les séances ET les jours du coach.** Une semaine vide, ou
  dans un bloc sans grille (`daySplit`), ne reçoit pas le bloc : il reste prévu
  jusqu'au geste du coach qui les apporte, sans passer à la semaine suivante.
- **Le kiné garde « Régénérer la semaine 1 »** pour reporter sa trame sur le bloc
  qui court ; « Démarrer mon bloc » en démarre un nouveau, confirmé.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createContext, useContext } from 'react';
import { natureDeLigne, naturesOffertes, TOUTES_LES_NATURES } from '@/lib/natures';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { CalendarDays, ChevronUp, ChevronDown, Dumbbell, EllipsisVertical, Flame, HeartPulse, TrendingUp, Link2, Lock, LockOpen, ListChecks, MessageSquare, Minus, Plus, RotateCw, Settings2, Sparkles, Target, TriangleAlert, Trash2, Wand2, Copy } from 'lucide-react';
import type {
  IncrementUnit, BlockBase, BlockObjective, DayTiers, ExerciseKind, Principle, BaseAccessory, OneRepMax,
  ProposalTurn, TrameProposal } from '@/api/types';
import type { BlockEditing } from '@/api/types';
import { abregerMouvements, couleurDuJour, CYCLE_MAX, CYCLE_MIN, joursDuCycle, mouvementsDeLaTrame, nomDuJour, normaliseDaySplit, sansNomsDeSemaine, rangDeCycle, versJourDeCycle } from '@/lib/constants';
import { datesDeS1 } from '@/lib/program-selection';
import { formatLong, formatRange } from '@/lib/dates-ui';
import { addDays } from '@/lib/dates';
import { createEmptyBlockBase } from '@/lib/exercise';
import { kindToWrite, libelleKind, parseTier } from '@/lib/exercise-kind';
import { useApercuSemaine } from '@/api/hooks/use-apercu-semaine';
import { useProposition } from '@/api/hooks/use-proposition';
import { propositionSuivante, toursAEnvoyer } from '@/lib/echange-de-trame';
import { useCreateLibraryEntry } from '@/api/hooks/use-library';
import { DescriptionDeTrame } from '@/components/training/description-de-trame';
import { toastSaveError } from '@/lib/save-error';
import { resumeDeLEcart } from '@/lib/resume-de-l-ecart';
import { orderedPrincipaux } from '@/lib/principaux';
import { AIMED_RPE_OPTIONS } from '@/lib/rpe';
import { champsDeGroupe, estChronometre, leReposSeSaisit, natureDe, type NatureDeGroupe } from '@/lib/groupe';
import { ChoixDeNature } from '@/components/training/choix-de-nature';
import { naviguerAuClavier } from '@/lib/navigation-clavier';
import { WeekOverview } from '@/components/training/week-overview';
import { MovementHistory } from '@/components/training/movement-history';
import { useLocalStorageState } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { dupliquerAccessoire, dupliquerPrincipe } from '@/lib/dupliquer-base';
import { memeLien, objectifDepuisLaLigne, progressionSurSemaines, SEMAINES_PAR_DEFAUT } from '@/lib/objectif-depuis-ligne';
import {
  type ChampLie, champDeduit, chargesParSemaine, departPourObjectif, ORDRE_INITIAL, semainesDuBloc,
} from '@/lib/objectif-de-base';
import { ObjectifDialog } from '@/components/training/objectif-dialog';
import { phrase as phraseDeLObjectif } from '@/components/training/block-objectives-editor';
import { toast } from 'sonner';
import { DatePicker } from '@/components/ui/date-picker';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useTranslation } from 'react-i18next';
import { useEnLigne } from '@/lib/reseau';
import { ComboboxMultiple } from '@/components/ui/combobox';
import { exercicesDeLaTrame, type CoachLib } from '@/lib/coach-lib';
import { MAX_VARIANTES } from '@/lib/variantes';
import { incrementChargeable } from '@/lib/disques';
import { semaineDuPic } from '@/lib/regles-par-semaine';
import { ApercuDeProgression, ProgressionDuPrincipe, resumeDeProgression } from '@/components/training/progression-du-principe';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { SensElastique } from "@/components/training/sens-elastique";

/** Éditeur de la trame (BASE) d'un bloc d'entraînement.
 *  Sections : Répartition hebdo (daySplit/tiers) · Principes (par mouvement) ·
 *  Renforcement (accessoires) · Aperçu de la semaine générée.
 *  État local (draft) + persistance via onChange ; génération via onGenerate.
 *  (DnD de réordonnancement + nav clavier spreadsheet = polish différé.) */

export type { CoachLib };

/** Les natures que le visiteur peut donner à une ligne de la trame. Un contexte
 *  du fichier, et non une prop : le sélecteur de nature vit à quatre niveaux sous
 *  l'éditeur, dans deux tableaux. */
const NaturesDeLaTrame = createContext<ReadonlySet<ExerciseKind>>(TOUTES_LES_NATURES);

interface Props {
  /** Les natures de ligne du DOMAINE où l'on travaille. Absent ⇒ tout. */
  naturesEcrites?: ReadonlySet<ExerciseKind>;
  /** ⚠️ LA TRAME A DEUX AUTEURS. Le coach y règle tout : les jours, les principes,
   *  ses accessoires. Le kiné n'y pose que SES exercices, jour par jour — la
   *  répartition et les dates ne sont pas à lui, et brokkr ne les écrirait pas
   *  (`ecrire_la_base`). Générer la semaine 1 lui reste : elle naît de la trame.
   *  Chacun lit ce que l'autre a posé dans l'aperçu de la semaine, qui est
   *  généré depuis la trame ENTIÈRE. */
  domaine?: 'coach' | 'kine';
  blockLabel: string;
  /** Identités nécessaires à l'APERÇU, qui est calculé par le serveur. */
  programId: string | null | undefined;
  blockId: string;
  base: BlockBase | undefined;
  /** ⚠️ RESTE DANS LE CONTRAT MALGRÉ SA NON-UTILISATION ICI (26/08) : l'écran
   *  ne calcule plus d'incrément en pourcentage — le serveur le fait, sur la
   *  Table RM lue en base. Le retirer des props obligerait l'appelant à savoir
   *  que cet écran a cessé d'en avoir besoin ; il est simplement ignoré. */
  oneRM: OneRepMax;
  lib: CoachLib;
  /** La semaine 1 du bloc ne porte encore aucune ligne du domaine. Ne sert que
   *  tant que brokkr n'a pas répondu : c'est lui qui dit où et si la trame se
   *  génère (`generable`, `targetWeek`). */
  canGenerate: boolean;
  onChange: (base: BlockBase) => void;
  onGenerate: () => void;
  /** Écrit la trame ET la reporte sur la semaine 1 du domaine — la semaine
   *  `numero` du bloc —, en une écriture (`alignWeek`). Rend `true` si brokkr
   *  l'a acceptée. Absent : le report n'est pas proposé. */
  onReporter?: (base: BlockBase, numero: number) => Promise<boolean>;
  /** Y a-t-il une écriture locale non encore acquittée par le serveur ?
   *
   *  ⚠️ C'EST LA MÊME QUESTION QUE SE POSE LE RESYNC DE L'ARBRE, et c'est
   *  volontairement la même réponse : `training-editor` la tient déjà pour lui,
   *  on la lui emprunte plutôt que d'en tenir une seconde ici. Deux réponses
   *  divergentes à « peut-on écraser le local ? » seraient exactement le défaut
   *  qu'on répare. */
  hasPendingWrites: () => boolean;
  /** Pose un objectif de bloc, pré-rempli depuis une ligne (FRE-252). Absent :
   *  pas de bouton — l'écran ne propose que ce qu'on peut écrire. */
  onAjouterObjectif?: (o: BlockObjective) => void;
  /** Les objectifs du bloc, et la modification de l'un d'eux : une ligne qui a
   *  déjà son objectif le rouvre au lieu d'en poser un doublon (FRE-255). */
  objectifs?: BlockObjective[];
  onModifierObjectif?: (index: number, o: BlockObjective) => void;
  /** Blocs précédents du macro — pour l'historique de progression par mouvement. */
  pastBlocks?: BlockEditing[];
  /** Les disques techniques de la salle de l'athlète : un incrément qui ne s'en
   *  charge pas est signalé, jamais corrigé. */
  disques?: readonly number[];
}

// 'sets' : progresser en VOLUME (3×5 → 4×5), au même titre qu'en charge.
//
// ⚠️ '%' A ÉTÉ RETIRÉ LE 01/09/2026, et la LISTE N'EN EST PAS LA GARDIENNE :
// `IncrementUnit` dérive du contrat brokkr, donc le jour où le serveur a cessé
// d'accepter l'unité, `tsc` a refusé cette ligne. C'est la raison pour laquelle
// elle n'énumère pas des chaînes libres.
//
// Le pourcentage portait sur le 1RM lu au moment de la génération : une même
// « +5 % » donnait une charge différente selon le jour du clic. C'est au coach
// de calculer son pourcentage et d'écrire les kilos — voir `resoudre_increment`
// côté brokkr.
const INCREMENT_UNITS: readonly IncrementUnit[] = ['kg', 'reps', 'rpe', 'sets'];

/** Le libellé d'une unité d'incrément. ⚠️ « reps » s'ajoute aux répétitions de
 *  la ligne — des SECONDES quand elle est en secondes : il s'y lit « s ». La
 *  valeur enregistrée reste `reps` (`semaine_suivante`, brokkr). */
function libelleDUnite(unite: IncrementUnit, repsUnit: string | null | undefined): string {
  return unite === 'reps' && repsUnit === 'sec' ? 's' : (unite ?? '');
}

const COLOR_TONES = {
  gold: {
    border: 'border-gold/35',
    bg: 'bg-gold/10',
    bgSoft: 'bg-gold/5',
    text: 'text-gold',
    dot: 'bg-gold',
    shadow: 'shadow-[inset_3px_0_0_var(--gold)]',
  },
  blue: {
    border: 'border-block-accumulation/35',
    bg: 'bg-block-accumulation/10',
    bgSoft: 'bg-block-accumulation/5',
    text: 'text-block-accumulation',
    dot: 'bg-block-accumulation',
    shadow: 'shadow-[inset_3px_0_0_var(--block-accumulation)]',
  },
  orange: {
    border: 'border-block-intensification/35',
    bg: 'bg-block-intensification/10',
    bgSoft: 'bg-block-intensification/5',
    text: 'text-block-intensification',
    dot: 'bg-block-intensification',
    shadow: 'shadow-[inset_3px_0_0_var(--block-intensification)]',
  },
  red: {
    border: 'border-block-realisation/35',
    bg: 'bg-block-realisation/10',
    bgSoft: 'bg-block-realisation/5',
    text: 'text-block-realisation',
    dot: 'bg-block-realisation',
    shadow: 'shadow-[inset_3px_0_0_var(--block-realisation)]',
  },
  green: {
    border: 'border-success/35',
    bg: 'bg-success/10',
    bgSoft: 'bg-success/5',
    text: 'text-success',
    dot: 'bg-success',
    shadow: 'shadow-[inset_3px_0_0_var(--success)]',
  },
  gray: {
    border: 'border-block-deload/35',
    bg: 'bg-block-deload/10',
    bgSoft: 'bg-block-deload/5',
    text: 'text-muted-foreground',
    dot: 'bg-block-deload',
    shadow: 'shadow-[inset_3px_0_0_var(--block-deload)]',
  },
  violet: {
    border: 'border-violet-400/35',
    bg: 'bg-violet-400/10',
    bgSoft: 'bg-violet-400/5',
    text: 'text-violet-300',
    dot: 'bg-violet-400',
    shadow: 'shadow-[inset_3px_0_0_rgb(167,139,250)]',
  },
} as const;


type ToneKey = keyof typeof COLOR_TONES;

/** LA TRAME TELLE QU'ON LA LIT — jours de semaine convertis (20/09).
 *
 *  ⚠️ CE QUE LE FRONT NE RECONNAÎT PAS, IL LE GARDE. Sur une base pas encore
 *  migrée, la grille ne porte que des « Lundi » … « Dimanche » : sans cette
 *  conversion, `normaliseDaySplit` n'en retrouve AUCUN, affiche sept lignes
 *  vides, et le premier enregistrement efface la répartition. C'est arrivé le
 *  20/09, sur le bloc de Laura. Converties, elles s'affichent juste et se
 *  réécrivent en jours de cycle — la trame se migre d'elle-même. */
function baseLisible(base: BlockBase): BlockBase {
  return {
    ...base,
    daySplit: base.daySplit.map(d => ({ ...d, day: versJourDeCycle(d.day) })),
    accessories: (base.accessories ?? []).map(a => ({ ...a, day: versJourDeCycle(a.day) })),
  };
}

/** La durée du cycle, lue sur la grille elle-même — pas stockée à côté.
 *
 *  ⚠️ UNE SEULE DÉFINITION, et c'est délibéré : une colonne `cycle_days` en
 *  plus du nombre de lignes, ce sont deux vérités qui finissent par diverger.
 *  Le défaut le plus récurrent du projet est la règle dupliquée ; on compte. */
/** La borne du compteur de semaines — le CHECK de `training_blocks`. */
const SEMAINES_MAX = 16;

function dureeDuCycle(split: DayTiers[]): number {
  // ⚠️ LE PLUS GRAND RANG, PAS SEULEMENT LE NOMBRE DE LIGNES. Une grille peut
  // n'écrire que ses jours utiles — « J1 » et « J4 » font un cycle de QUATRE
  // jours, pas de deux, et compter les lignes aurait effacé le J4 au premier
  // rendu. Un libellé qui n'est pas un jour de cycle ne l'étend pas.
  const dernier = split.reduce((max, d) => {
    const rang = rangDeCycle(d.day);
    return rang === Number.MAX_SAFE_INTEGER ? max : Math.max(max, rang);
  }, 0);
  return joursDuCycle(Math.max(split.length, dernier)).length;
}

export function BlockBaseEditor({ naturesEcrites = TOUTES_LES_NATURES, domaine = 'coach', blockLabel, programId, blockId, base, lib, canGenerate, onChange, onGenerate, onReporter, hasPendingWrites, pastBlocks = [], onAjouterObjectif, objectifs = [], onModifierObjectif, disques = [] }: Props) {
  /* `index` : l'objectif existant que la ligne rouvre ; `null`, un nouveau. */
  const [objectifDepuis, setObjectifDepuisEtat] = useState<{
    o: BlockObjective; index: number | null; ligne?: Principle | BaseAccessory;
  } | null>(null);
  const setObjectifDepuis = (depuis: BlockObjective | null, ligne?: Principle | BaseAccessory) => {
    if (!depuis) { setObjectifDepuisEtat(null); return; }
    const index = objectifs.findIndex(o => memeLien(o, depuis));
    // Un objectif qui existe déjà se rouvre tel qu'il est : pas de projection.
    setObjectifDepuisEtat(index >= 0 && onModifierObjectif ? { o: objectifs[index], index } : { o: depuis, index: null, ligne });
  };
  const { t } = useTranslation();
  // ⚠️ TROIS SUPPRESSIONS DE CET ÉCRAN NE DEMANDAIENT RIEN. Une ligne de principe
  // ou d'accessoire porte toute la prescription d'un mouvement — séries, reps,
  // charge, incrément, note — et partait sur un clic de corbeille, sans retour.
  // La règle de la maison est « toute suppression se confirme » ; l'éditeur de
  // BASE est justement l'écran où l'on écrit le plus longtemps avant de s'en
  // apercevoir, et le seul où une base se reproduit ensuite dans chaque semaine.
  const confirm = useConfirm();
  const [draft, setDraft] = useState<BlockBase>(() => baseLisible(base ?? createEmptyBlockBase()));

  /** ⚠️ LE BROUILLON SE RESYNCHRONISE (FRE-66). Il était semé UNE FOIS au
   *  montage et plus jamais relu — l'éditeur travaillait donc sur une photo,
   *  et la fenêtre de décalage n'avait aucune borne tant que le panneau restait
   *  ouvert.
   *
   *  Ce que ça a produit : le mystère de la « seconde tentative » d'Aubin, le
   *  17/08. Ouvert AVANT la réponse du serveur, l'éditeur montrait le clone
   *  optimiste — des principes que la base n'avait jamais reçus. Refermé,
   *  rouvert : vide. Ce n'était pas son geste qui changeait, c'était le MOMENT
   *  du montage. Et un seul clic dans ce fantôme réécrivait la BASE entière
   *  avec lui, ce qui rendait le fantôme réel.
   *
   *  ⚠️ ET SEULEMENT SI RIEN N'EST EN ATTENTE. `PUT /base` remplace la trame
   *  INTÉGRALEMENT : resemer par-dessus une frappe non acquittée l'effacerait,
   *  c'est-à-dire causerait la perte qu'on veut empêcher. C'est le motif exact
   *  du resync de l'arbre dans `training-editor.ts`, emprunté tel quel.
   *
   *  ⚠️ CETTE GARDE-CI EST REDONDANTE AUJOURD'HUI, et il faut le savoir plutôt
   *  que de s'y fier. Ce qui protège réellement, c'est la MÊME condition un cran
   *  au-dessus : quand une écriture est en vol, l'arbre ne se resynchronise pas,
   *  donc la prop `base` ne change même pas et cet effet ne se déclenche jamais.
   *  Mesuré par mutation — retirer la ligne ci-dessous ne fait rougir aucune
   *  spec, alors que retirer le comptage des écritures de BASE dans
   *  `hasPendingWrites` en fait rougir une immédiatement.
   *
   *  On la garde comme seconde ligne : elle coûte un `if`, elle dit la même
   *  vérité, et elle rattraperait un jour où la garde du dessus changerait. Mais
   *  personne ne doit croire qu'elle est éprouvée.
   *
   *  ⚠️ CE QUE CET ÉTAGE NE COUVRE PAS, sciemment : le serveur qui bouge PENDANT
   *  qu'une édition locale attend. Là, la prochaine écriture écrase toujours, en
   *  silence. Il faut un second écrivain sur le même bloc pour y arriver (autre
   *  onglet, autre coach) — rare aujourd'hui, et le remède serait un bandeau
   *  « la trame a changé ailleurs », pas un blocage : geler un panneau en cours
   *  d'édition détruirait le travail qu'on prétend protéger. */
  const dejaSeme = useRef(base);
  useEffect(() => {
    if (base === dejaSeme.current) return;   // même référence : rien n'a bougé
    dejaSeme.current = base;
    if (hasPendingWrites()) return;
    setDraft(baseLisible(base ?? createEmptyBlockBase()));
  }, [base, hasPendingWrites]);

  /** LA PROPOSITION EN ATTENTE : la trame que brokkr a rédigée depuis une
   *  description, PAS ENCORE appliquée. L'aperçu la montre à la place du
   *  brouillon, avec son écart ; le brouillon, lui, n'a pas bougé. */
  const [proposition, setProposition] = useState<TrameProposal | null>(null);
  /** L'ÉCHANGE qui a mené à cette proposition : chaque message du coach la
   *  retouche, et brokkr relit les tours d'avant pour comprendre le suivant.
   *  Il se ferme avec elle — appliquée, abandonnée, ou périmée par une retouche
   *  à la main. */
  const [echange, setEchange] = useState<ProposalTurn[]>([]);
  // ⚠️ UN TOUR EN VOL NE ROUVRE PAS UNE PROPOSITION FERMÉE. Une retouche à la
  // main pendant la rédaction ferme l'échange ; la réponse qui arrive ensuite
  // porte sur la trame d'avant, et l'appliquer écraserait la retouche.
  const echangeOuvert = useRef(0);
  const fermerLaProposition = () => { echangeOuvert.current += 1; setProposition(null); setEchange([]); };
  // Compte les reports : l'écart se recalcule quand la SEMAINE a changé, alors
  // que la trame envoyée à l'aperçu est restée la même.
  const [reports, setReports] = useState(0);
  const [application, setApplication] = useState(false);

  // Persiste + met à jour le draft local.
  // ⚠️ UNE RETOUCHE À LA MAIN ABANDONNE LA PROPOSITION : elle a été rédigée
  // pour la trame d'avant, et l'appliquer ensuite écraserait la retouche.
  const commit = (next: BlockBase) => { fermerLaProposition(); setDraft(next); onChange(next); };
  const previousBase = useMemo(() => {
    return [...pastBlocks].reverse().find((block) => block.base)?.base;
  }, [pastBlocks]);

  const cloneBase = (src: BlockBase): BlockBase => {
    const cloned = structuredClone(src);
    // La BASE dupliquée ne reprend PAS les dates de son modèle : le bloc copié
    // commencera quand son coach le décidera. `''` et non l'effacement de la clé,
    // parce que c'est ce que le serveur renvoie pour une date non renseignée.
    cloned.s1StartDate = '';
    cloned.s1EndDate = '';
    return cloned;
  };

  // `??` ET NON `?.length` : les deux états sont DISTINCTS, et le repli ne doit
  // valoir que pour l'un.
  //   · absent  → jamais configuré : on propose l'ordre canonique ;
  //   · `[]`    → le coach a retiré ses mouvements un par un. Geste délibéré,
  //               que le repli annulerait en lui rendant toute la bibliothèque.
  //
  // Cette écriture a été un temps accusée à tort : brokkr aplatissait `NULL`
  // en `[]` à la lecture, donc le repli ne se déclenchait jamais et l'éditeur
  // rendait ses cinq sections vides (« 14 principes » comptés, zéro affiché —
  // 48 BASE sur 111). Corrigé À LA FRONTIÈRE (`app/training_tree.py`) plutôt
  // qu'ici : un `?.length` aurait marché en apparence, au prix de confondre les
  // deux états dans l'autre sens.
  // ⚠️ ET CE QUE LA GRILLE PLACE DÉJÀ S'Y AJOUTE (FRE-198). Sans cela,
  // `normaliseDaySplit` jette la case d'un mouvement absent de la sélection, et
  // le premier enregistrement de trame la perd — quatre cases effacées le
  // 19/09 par ce chemin. La colonne réapparaît donc, et se retire par le geste
  // qui la nomme, pas par un effet de bord.
  const movements = useMemo(
    () => mouvementsDeLaTrame(
      draft.daySplit,
      draft.selectedPrincipaux ?? orderedPrincipaux(lib.principaux),
    ),
    [draft.daySplit, draft.selectedPrincipaux, lib.principaux],
  );
  const cycle = dureeDuCycle(draft.daySplit);
  const daySplit = useMemo(() => normaliseDaySplit(draft.daySplit, movements, cycle), [draft.daySplit, movements, cycle]);
  const principles = draft.principles;
  const accessories: BaseAccessory[] = draft.accessories || [];

  const addablePrincipaux = useMemo(() => {
    const selected = new Set(movements);
    const pool = new Set([...lib.principaux, ...lib.renforcement]);
    return [...pool].filter(m => !selected.has(m)).sort((a, b) => a.localeCompare(b));
  }, [movements, lib.principaux, lib.renforcement]);

  // La liste de choix s'ouvre sur le domaine de la trame ; « Tous » y ajoute le
  // reste de la bibliothèque, pour le kiné qui veut un exercice du coach.
  const [tousLesExercices, setTousLesExercices] = useState(false);
  const sortedRenforcement = useMemo(
    () => exercicesDeLaTrame(lib, tousLesExercices),
    [lib, tousLesExercices],
  );

  /** ⚠️ L'APERÇU VIENT DU SERVEUR DEPUIS LE 26/08, et ce n'est pas un détour :
   *  la génération réelle y vit désormais, et deux calculs de la même règle —
   *  un ici, un là-bas — auraient fini par diverger sans que rien ne le signale.
   *  Le serveur répond aux deux, une spec brokkr vérifie qu'ils s'accordent.
   *
   *  Le prix est une latence : l'aperçu suit la frappe à 400 ms au lieu d'être
   *  instantané. `null` tant qu'il n'a pas répondu — au premier montage, et en
   *  maquette où personne ne répond. */
  const enKine = domaine === 'kine';
  const apercu = useApercuSemaine(proposition?.base ?? draft, blockId, programId,
                                  proposition ? draft : null, reports,
                                  naturesEcrites === TOUTES_LES_NATURES ? undefined : naturesOffertes(naturesEcrites));
  const previewWeek = apercu?.week ?? null;
  // L'aperçu parle-t-il de la trame qui est à l'écran ? Une frappe plus récente
  // que sa réponse, et ce qu'il annonce n'est plus ce qui s'écrirait.
  const apercuAJour = !!apercu && apercu.pour === (proposition?.base ?? draft);

  const redaction = useProposition(programId, blockId);
  const creerEntree = useCreateLibraryEntry();
  /** Le premier message porte sur le brouillon ; les suivants sur la PROPOSITION,
   *  que la grille continue de comparer au brouillon. */
  const decrire = (text: string) => {
    const echangeDuTour = echangeOuvert.current;
    redaction.mutate(
      { text, base: proposition?.base ?? draft, previous: toursAEnvoyer(echange) },
      {
        onSuccess: suite => {
          if (echangeDuTour !== echangeOuvert.current) return;
          setProposition(avant => propositionSuivante(avant, suite));
          setEchange(tours => [...tours, { text, remarks: suite.remarks }]);
        },
        onError: toastSaveError,
      });
  };
  /** Un exercice inconnu de la bibliothèque : le coach le remplace par un voisin… */
  const remplacerLInconnu = (inconnu: string, par: string) => setProposition(p => p && ({
    ...p,
    base: {
      ...p.base,
      principles: p.base.principles.map(l => l.name === inconnu ? { ...l, name: par } : l),
      accessories: p.base.accessories.map(l => l.name === inconnu ? { ...l, name: par } : l),
    },
    unknownMovements: p.unknownMovements.filter(m => m.name !== inconnu),
  }));
  /** … ou le crée, et la proposition peut alors s'enregistrer telle quelle. */
  const creerLInconnu = (nom: string) => creerEntree.mutate({ category: 'exercices', name: nom }, {
    onSuccess: () => setProposition(p => p && ({
      ...p, unknownMovements: p.unknownMovements.filter(m => m.name !== nom) })),
    onError: toastSaveError,
  });
  /** La trame part avec son report quand la semaine 1 peut suivre ; sinon seule,
   *  par le chemin de toutes les retouches. */
  /** RIEN NE S'ÉCRIT SANS UN OUI SUR LE RÉSUMÉ — le plan d'un `terraform apply`.
   *
   *  ⚠️ Le résumé est celui de l'écart que brokkr a rendu pour CETTE trame
   *  (`apercuAJour`) : pas d'aperçu à jour, pas de validation, donc pas d'écriture.
   *  Il dit aussi OÙ ça s'écrit — la trame seule, ou la trame et la semaine 1. */
  const validerLeResume = async (reporte: boolean): Promise<boolean> => {
    if (!apercu || !apercuAJour) return false;
    return confirm({
      title: t('base.resume.titre'),
      description: reporte ? t('base.resume.trameEtSemaine') : t('base.resume.trameSeule'),
      details: resumeDeLEcart(apercu.week, apercu.diff, t),
      confirmLabel: t('base.resume.valider'),
      tone: 'commit',
    });
  };
  const reporter = async (base: BlockBase): Promise<boolean> => {
    if (!onReporter || !(await validerLeResume(true))) return false;
    setApplication(true);
    const acceptee = await onReporter(base, apercu?.targetWeek ?? 1);
    setApplication(false);
    if (acceptee) { setDraft(base); setReports(n => n + 1); }
    return acceptee;
  };
  const appliquerLaProposition = async () => {
    if (!proposition) return;
    if (apercu?.alignable && onReporter) {
      if (await reporter(proposition.base)) fermerLaProposition();
      return;
    }
    if (await validerLeResume(false)) commit(proposition.base);
  };

  /* ---- Handlers (mutations de la base, sur le draft local) ---- */
  /** Le NOM que le coach donne à un jour du cycle (FRE-187).
   *
   *  ⚠️ `day` NE BOUGE JAMAIS. Il identifie le jour — les accessoires s'y
   *  rattachent par égalité de chaîne, le rang du cycle s'en déduit, et la
   *  génération en tire l'identifiant des groupes. Seul le libellé change.
   *
   *  ⚠️ UNE CASE VIDÉE REDEVIENT UNE ABSENCE, pas une chaîne vide : sans ça, la
   *  trame porterait deux écritures du même « pas de nom », et la génération
   *  produirait une séance sans nom que plus rien ne désigne. */
  const setLabel = (day: string, valeur: string) => {
    const propre = valeur.trim();
    const next = daySplit.map(d => (
      d.day !== day ? d : propre ? { ...d, label: valeur } : { day: d.day, tiers: d.tiers }));
    commit({ ...draft, daySplit: next, principles });
  };

  /** Le nom d'un jour tel qu'il s'affiche : son libellé, sinon le jour de la
   *  semaine sur un cycle de sept jours, sinon `J<n>` (`nomDuJour`). Pour les
   *  accessoires, rattachés par `day` : « J2 · Mardi ».
   *
   *  ⚠️ UN JOUR DE REPOS LE DIT : « J3 · repos ». Le kiné ne voit pas la
   *  répartition du cycle, et « J3 · Mercredi » lui laissait croire à une
   *  séance. Repos = le coach n'y met rien, ni principe ni accessoire. */
  const libelleDuJour = (day: string) => {
    const grille = daySplit.find(d => d.day === day);
    const jour = grille ?? { day };
    const auRepos = !Object.keys(grille?.tiers ?? {}).length
      && !accessories.some(a => a.day === day && !!a.name && natureDeLigne(a) !== 'rehab');
    if (auRepos) return `${day} · ${t('base.repos')}`;
    const nom = nomDuJour(jour, cycle);
    return nom === day ? day : `${day} · ${nom}`;
  };

  const setTier = (day: string, movement: string, value: string | null) => {
    const next = daySplit.map(d => {
      if (d.day !== day) return d;
      const tiers = { ...d.tiers };
      if (value === '') delete tiers[movement]; else tiers[movement] = Number(value);
      return { ...d, tiers };
    });
    commit({ ...draft, daySplit: next, principles });
  };

  /** ⚠️ LA CASE TOURNE : – → 1 → 2 → 3 → – (20/09). C'étaient des `<select>` de
   *  48 px dans une grille de sept colonnes : impraticable au doigt, et le menu
   *  déroulant cachait la grille pendant qu'on choisissait. Un toucher suffit. */
  const tierSuivant = (actuel: number | undefined) => (!actuel ? '1' : actuel >= 3 ? '' : String(actuel + 1));

  /** LA DURÉE DU CYCLE DÉPLACE LA FIN DE S1 (décision William, 19/09).
   *
   *  ⚠️ AU GESTE, ET NON EN DÉRIVATION PERMANENTE. La fin de S1 donne la
   *  LONGUEUR appliquée à toutes les semaines du bloc (décision du 09/09), et
   *  20 blocs de production portent une S1 de 29 à 43 jours pour une grille de
   *  sept lignes. La recalculer à chaque rendu ramènerait ces vingt blocs à sept
   *  jours et redaterait leurs semaines — jusqu'à six par bloc — sans que
   *  personne l'ait demandé. Ici, +1 jour de cycle = +1 jour de S1, et un bloc
   *  qu'on ne touche pas garde ses dates.
   *
   *  Sans date de fin, il n'y a rien à déplacer : la trame n'est pas encore
   *  datée, et `base_sans_dates` empêche déjà de la générer. */
  const decalerLaFinDeS1 = (jours: number) => {
    const fin = (draft.s1EndDate ?? '').trim();
    if (!fin) return {};
    // ⚠️ JAMAIS AVANT LE DÉBUT : une S1 d'un jour dont on retire un jour de
    // cycle garderait sa fin, plutôt que de produire la paire inversée que le
    // `CHECK` de `training_weeks` refuserait à la cascade.
    const debut = (draft.s1StartDate ?? '').trim();
    const nouvelle = addDays(fin, jours);
    return { s1EndDate: debut && nouvelle < debut ? debut : nouvelle };
  };

  const ajouterUnJour = () => {
    if (cycle >= CYCLE_MAX) return;
    // Le cycle quitte (ou non) les sept jours : les noms de semaine écrits s'en vont avec.
    commit({ ...draft, principles, ...decalerLaFinDeS1(1),
             daySplit: sansNomsDeSemaine([...daySplit, { day: `J${cycle + 1}`, tiers: {} }]) });
  };

  /** ⚠️ LE DERNIER JOUR EMPORTE SES ACCESSOIRES, et c'est pour ça qu'on demande.
   *  Un accessoire se rattache à son jour par son NOM (`a.day`) : laissé
   *  derrière, il ne serait plus affiché nulle part et continuerait pourtant
   *  d'être écrit — l'orphelin silencieux que ce dépôt passe son temps à
   *  nettoyer. La question dit donc ce qui part, tiers ET accessoires. */
  const retirerUnJour = async () => {
    if (cycle <= CYCLE_MIN) return;
    const dernier = daySplit[cycle - 1];
    const sesAccessoires = accessories.filter(a => a.day === dernier.day && !!a.name);
    const sesTiers = Object.keys(dernier.tiers).length;
    if (sesTiers + sesAccessoires.length > 0 && !await confirm({
      title: t("base.retirerLeJour", { jour: dernier.day }),
      description: t("base.retirerLeJour_detail", { count: sesTiers + sesAccessoires.length }),
      confirmLabel: t("base.retirer"),
    })) return;
    commit({ ...draft, principles, ...decalerLaFinDeS1(-1),
             daySplit: sansNomsDeSemaine(daySplit.slice(0, -1)),
             accessories: accessories.filter(a => a.day !== dernier.day) });
  };

  const tiersUsedForMovement = (movement: string): Set<1 | 2 | 3> => {
    const set = new Set<1 | 2 | 3>();
    for (const d of daySplit) { const t = d.tiers[movement]; if (t === 1 || t === 2 || t === 3) set.add(t); }
    return set;
  };

  const addPrinciple = (movement: string) => {
    const used = tiersUsedForMovement(movement);
    const defaultTier: 1 | 2 | 3 = ([1, 2, 3] as const).find(t => used.has(t)) ?? 1;
    commit({ ...draft, daySplit, principles: [...principles, {
      // ⚠️ `id: ''` PARCE QUE L'IDENTITÉ D'UNE LIGNE DE BASE NE DÉSIGNE RIEN : la
      // trame s'écrit en entier (`PUT /blocks/{id}/base`), jamais ligne à ligne.
      // C'est ce qui la distingue d'une ligne de séance, dont l'id sert à
      // l'adresser et qui reste donc sans id tant que le serveur n'a pas répondu.
      id: '', kind: null, weekRules: [],
      name: movement, tier: defaultTier, variant: [], format: '', clusterMode: '', clusterRest: '', tempo: '', sets: '', reps: '', repsUnit: 'count',
      weight: '', weightLocked: false, assistanceResiste: false, rest: '', aimedRPE: '', assistance: '', coachNote: '', increment: '', incrementUnit: 'kg',
    }] });
  };

  /** Plusieurs champs d'un principe en UN geste : l'incrément et le départ qu'il
   *  déplace (FRE-267). Deux `updatePrinciple` de suite liraient la même trame
   *  de départ, et le second effacerait le premier. */
  const patchPrinciple = (index: number, patch: Partial<Principle>) =>
    commit({ ...draft, daySplit, principles: principles.map((p, i) => (i === index ? { ...p, ...patch } : p)) });

  const semaines = semainesDuBloc(draft);
  /** ⚠️ LE COMPTEUR NE DATE RIEN : il ne sert qu'aux calculs d'incrément. Les
   *  objectifs étant ce que le coach a saisi, ils TIENNENT ; c'est le départ de
   *  chaque principe qui se redéduit — interrupteur allumé seulement. */
  const setSemaines = (n: number) => {
    const borne = Math.min(SEMAINES_MAX, Math.max(1, n));
    const suivants = !draft.autoObjectives ? principles : principles.map(p => {
      const objectif = chargesParSemaine(p, semaines) ? progressionSurSemaines(p, semaines).weightMin : null;
      const depart = objectif ? departPourObjectif(objectif, p.increment, semaineDuPic(p, borne)) : null;
      return depart === null ? p : { ...p, weight: depart };
    });
    commit({ ...draft, daySplit, principles: suivants, weeksPlanned: borne });
  };

  const updatePrinciple = (index: number, field: keyof Principle, value: string | null | string[] | boolean) => {
    const next = principles.map((p, i) => {
      if (i !== index) return p;
      if (field === 'tier') return { ...p, tier: parseTier(Number(value)) };
      // Frontière du vocabulaire : la valeur vient du <select>, donc
      // d'INCREMENT_UNITS. C'est le SEUL endroit où une chaîne devient une unité.
      if (field === 'incrementUnit') return { ...p, incrementUnit: value as IncrementUnit };
      return { ...p, [field]: value };
    });
    commit({ ...draft, daySplit, principles: next });
  };

  /** Nature d'un principe. SÉPARÉ d'`updatePrinciple` — qui écrirait `kind: ''`
   *  en revenant à « entraînement ». La BASE est opaque côté brokkr et
   *  l'accepterait, mais `generate-from-base` recopie le champ dans la semaine,
   *  elle validée par un Literal : le 422 se déplacerait d'un cran. */
  const setPrincipleKind = (index: number, kind: ExerciseKind) => {
    const next = principles.map((p, i) => {
      if (i !== index) return p;
      const write = kindToWrite(kind);
      const next = { ...p };
      // `null` et pas l'effacement de la clé : c'est ce que le serveur renvoie
      // pour une ligne d'entraînement. Ce qui reste vrai, c'est que `''` est hors
      // du Literal et ferait tomber l'écriture.
      next.kind = write ?? null;
      return next;
    });
    commit({ ...draft, daySplit, principles: next });
  };

  const removePrinciple = async (index: number) => {
    const nom = principles[index]?.name || t("base.sansNom");
    if (!await confirm({ title: t("base.supprimerLePrincipe", { nom }) })) return;
    commit({ ...draft, daySplit, principles: principles.filter((_, i) => i !== index) });
  };

  const addSelectedPrincipal = (movement: string) => {
    if (!movement || movements.includes(movement)) return;
    commit({ ...draft, daySplit, principles, selectedPrincipaux: [...movements, movement] });
  };

  const removeSelectedPrincipal = async (movement: string) => {
    // ⚠️ CE « × » EN EMPORTE PLUS QUE LUI-MÊME, et c'est invisible à l'écran : il
    // retire aussi les LIGNES de principe qui portent ce mouvement, et son rang
    // dans la répartition des jours. La question doit donc dire ce qui part —
    // sinon on confirme une case décochée et on perd une prescription.
    const lignes = principles.filter(p => p.name === movement).length;
    if (!await confirm({
      title: t("base.retirerDesPrincipaux", { mouvement: movement }),
      description: lignes
        ? t("base.retirerDesPrincipaux_detail", { count: lignes })
        : t("base.rangDuJourPartAvec"),
      confirmLabel: t("base.retirer"),
    })) return;

    const cleanedSplit = daySplit.map(d => {
      if (!(movement in d.tiers)) return d;
      const tiers = { ...d.tiers }; delete tiers[movement]; return { ...d, tiers };
    });
    commit({
      ...draft, daySplit: cleanedSplit,
      principles: principles.filter(p => p.name !== movement),
      selectedPrincipaux: movements.filter(m => m !== movement),
    });
  };

  /** ⚠️ LA LIGNE NEUVE ARRIVE EN BAS, LÀ OÙ ON VIENT DE CLIQUER (William,
   *  20/09). La liste est rangée par jour : née sur J1, elle remontait en tête,
   *  loin du bouton « Ajouter » et de la ligne qu'on vient de finir. Elle prend
   *  donc le jour de la DERNIÈRE ligne — on enchaîne là où on travaillait — et
   *  le premier jour du cycle s'il n'y en a aucune. Ce n'est qu'un point de
   *  départ : le jour se change sur la ligne.
   *
   *  ⚠️ ET SURTOUT PLUS « Lundi » : depuis le 20/09 ce n'est plus un jour de la
   *  grille. Une ligne née sur « Lundi » ne se serait rattachée à aucun J#, donc
   *  ne serait jamais sortie dans une séance — l'orphelin silencieux. */
  /** ⚠️ L'ACCESSOIRE SE COMPOSE DANS UN BROUILLON, EN TÊTE DE SECTION (William,
   *  30/09). Ajouté directement, il partait tout en bas de la liste — derrière le
   *  dernier jour — et changer son jour le faisait sauter sous le doigt. Ici on
   *  choisit jour, mouvement, variante… sur une ligne qui ne bouge pas, en or ;
   *  validée, elle rejoint la FIN DE SON JOUR (la liste est triée par jour, et
   *  elle y entre en dernier). Tant qu'elle n'est pas validée, rien n'est écrit :
   *  ni dans la trame, ni chez brokkr. */
  const [brouillonAcc, setBrouillonAcc] = useState<BaseAccessory | null>(null);
  /** Le jour du dernier accessoire validé : on en ajoute souvent plusieurs au même. */
  const [dernierJourAcc, setDernierJourAcc] = useState<string | null>(null);
  const addAccessory = () => setBrouillonAcc((deja) => deja ?? {
    // Voir `addPrinciple` pour `id: ''`. `groupId` vide = pas de groupe (FRE-31),
    // donc pas de nature : elle se pose au liage, jamais avant (FRE-36).
    id: '', kind: enKine ? 'rehab' : null, groupId: '', groupKind: null, unbroken: false,
    day: (dernierJourAcc && joursDuCycle(cycle).includes(dernierJourAcc) ? dernierJourAcc : null) ?? joursDuCycle(cycle)[0],
    name: '', variant: [], format: '', clusterMode: '', clusterRest: '', tempo: '', sets: '', reps: '', repsUnit: 'count',
    weight: '', weightLocked: false, assistanceResiste: false, rest: '', aimedRPE: '', assistance: '', coachNote: '', increment: '', incrementUnit: 'kg',
  });
  const validerLAccessoire = () => {
    if (!brouillonAcc || !(brouillonAcc.name ?? '').trim()) return;
    commit({ ...draft, daySplit, principles, accessories: [...accessories, brouillonAcc] });
    setDernierJourAcc(brouillonAcc.day);
    setBrouillonAcc(null);
  };

  const updateAccessory = (index: number, field: keyof BaseAccessory, value: string | null | string[] | boolean) => {
    // ⚠️ CE QUI SE PROPAGE DÉPEND DE LA NATURE (FRE-149), la même règle que la
    // semaine (`champsDeGroupe`) : séries et repos décrivent le tour, et sur un
    // DROPSET le nom décrit le groupe — un dropset n'a qu'un exercice. Le serveur
    // le fait aussi (`normaliser_groupes`) ; ici c'est pour que le brouillon dise
    // ce qui sera écrit.
    const gid = (accessories[index]?.groupId || '').trim();
    const nature: NatureDeGroupe = accessories[index] ? natureDe(accessories[index]) : 'biset';
    const duGroupe = gid && champsDeGroupe(nature).has(field)
      && accessories.filter(x => (x.groupId || '').trim() === gid).length > 1;
    const next = accessories.map((a, i) => {
      if (duGroupe ? (a.groupId || '').trim() !== gid : i !== index) return a;
      if (field === 'incrementUnit') return { ...a, incrementUnit: value as IncrementUnit };
      return { ...a, [field]: value };
    });
    commit({ ...draft, daySplit, principles, accessories: next });
  };

  /** Nature d'un accessoire — voir `setPrincipleKind` pour le pourquoi. */
  const setAccessoryKind = (index: number, kind: ExerciseKind) => {
    const next = accessories.map((a, i) => {
      if (i !== index) return a;
      const write = kindToWrite(kind);
      const next = { ...a };
      // Voir `setPrincipleKind` : `null`, jamais l'absence ni `''`.
      next.kind = write ?? null;
      return next;
    });
    commit({ ...draft, daySplit, principles, accessories: next });
  };

  /** Vide les groupes devenus SEULS. Même invariant que dans la semaine : « pas
   *  de groupe à un membre », et non « on interdit la suppression ». Sans ça, un
   *  accessoire retiré laisse à son partenaire un lien qui ne relie rien — et la
   *  génération le reproduirait dans CHAQUE semaine produite. */
  const sansGroupesSeuls = (liste: BaseAccessory[]): BaseAccessory[] => {
    const compte = new Map<string, number>();
    for (const a of liste) {
      const g = (a.groupId || '').trim();
      if (g) compte.set(g, (compte.get(g) ?? 0) + 1);
    }
    return liste.map(a => {
      const g = (a.groupId || '').trim();
      return g && compte.get(g) === 1 ? { ...a, groupId: '' } : a;
    });
  };

  const removeAccessory = async (index: number) => {
    const a = accessories[index];
    const nom = a?.name || t("base.sansNom");
    // Un accessoire lié à un autre (bi-set) délie son partenaire en partant : le
    // dire, sinon le groupe se défait sans qu'on ait demandé à le défaire.
    const enGroupe = !!(a?.groupId || '').trim();
    if (!await confirm({
      title: t("base.supprimerLAccessoire", { nom }),
      description: enGroupe ? t("base.biSetSeraDelie") : undefined,
    })) return;
    commit({
      ...draft, daySplit, principles,
      accessories: sansGroupesSeuls(accessories.filter((_, i) => i !== index)),
    });
  };

  /** Lie un accessoire au SUIVANT du même jour, ou délie le groupe existant.
   *
   *  ⚠️ Réservé aux ACCESSOIRES — il n'y a délibérément pas d'équivalent sur les
   *  principes. Un bi-set ne concerne que du renforcement (vérifié : aucun des
   *  84 groupes existants ne porte de ligne à tier), et les principes sont de
   *  toute façon retriés par mouvement puis par tier à la génération, ce qui
   *  séparerait deux lignes liées. */
  const toggleAccessoryGroup = (index: number) => {
    const a = accessories[index];
    if (!a) return;
    const actuel = (a.groupId || '').trim();

    // ⚠️ ÉTENDRE UN GROUPE (FRE-116) : sous sa DERNIÈRE ligne, le lien rattache
    // l'accessoire suivant du même jour, avec la nature du groupe. Sous la
    // première, il le défait, comme avant.
    const rang = sortedAccessoryRows.findIndex(r => r.i === index);
    const avant = sortedAccessoryRows[rang - 1]?.a;
    const apres = sortedAccessoryRows[rang + 1];
    if (actuel && (avant?.groupId || '').trim() === actuel
        && apres && apres.a.day === a.day && !(apres.a.groupId || '').trim()) {
      const nature = natureDe(a);
      commit({ ...draft, daySplit, principles,
        accessories: accessories.map((x, i) => i !== apres.i ? x
          : { ...x, groupId: actuel, groupKind: nature,
              ...(estChronometre(nature) ? { format: null, clusterRest: null, clusterMode: a.clusterMode ?? null } : {}) }) });
      return;
    }
    if (actuel) {
      // La nature part avec le groupe : une ligne seule n'est ni bi-set ni
      // dropset. (Le serveur le fait aussi, `normaliser_groupes` ; ici c'est
      // pour que le brouillon dise la même chose que ce qui sera écrit.)
      commit({ ...draft, daySplit, principles,
        accessories: accessories.map(x => (x.groupId || '').trim() === actuel
          ? { ...x, groupId: '', groupKind: null } : x) });
      return;
    }
    // Voisin d'affichage du MÊME jour : c'est l'ordre affiché qui fait foi, et
    // c'est lui que la génération respectera.
    const pos = sortedAccessoryRows.findIndex(r => r.i === index);
    const suivant = sortedAccessoryRows[pos + 1];
    if (!suivant || suivant.a.day !== a.day || (suivant.a.groupId || '').trim()) return;

    const gid = `g${Date.now()}`;
    // ⚠️ LA NATURE SE POSE AVEC L'IDENTIFIANT, PAS APRÈS (FRE-145). Ce geste
    // n'écrivait que `groupId` : la BASE fabriquait donc des groupes à
    // `group_kind` NULL, que la lecture rattrape en « bi-set » sans jamais le
    // corriger en base. Onze en production, tous postérieurs à la reprise du
    // 29/08 — c'est ce chemin-ci qui les créait, et lui seul.
    //
    // `biset` par défaut : la nature se choisit ENSUITE, sur l'en-tête du groupe
    // (`basculerNatureDuGroupe`, FRE-149) — c'est en écrivant les lignes qu'on
    // voit si c'est un enchaînement ou une descente.
    //
    // ⚠️ ET LE SERVEUR LE FAIT AUSSI, DÉLIBÉRÉMENT (`normaliser_groupes`) : une
    // règle qui ne tient qu'au client ne vaut que pour le client qui l'applique.
    // Mesuré par mutation : retirer CETTE ligne seule ne fait rougir personne,
    // le filet serveur rattrape ; retirer les deux fait rougir
    // `e2e-reel/bi-set-dans-la-base`, qui lit la colonne. On la garde parce
    // qu'elle rend le payload honnête — ce qu'on envoie dit ce qu'il est, au
    // lieu de compter sur qui le reçoit.
    commit({ ...draft, daySplit, principles,
      accessories: accessories.map((x, i) => i === index || i === suivant.i
        ? { ...x, groupId: gid, groupKind: 'biset' } : x) });
  };

  /** Bi-set ↔ dropset, sur un groupe EXISTANT — le geste de la semaine (FRE-36),
   *  à l'identique (FRE-149). Zéro dropset sur quinze groupes de BASE en
   *  production le 08/09 : le coach ne pouvait pas le dire dans sa trame.
   *
   *  ⚠️ UNE BASCULE PLUTÔT QUE DEUX BOUTONS DE CRÉATION : la nature se choisit en
   *  écrivant les lignes, et reste réversible.
   *
   *  ⚠️ VERS LE DROPSET, LE PREMIER NOM GAGNE — dans l'ordre du tableau, celui
   *  que suit `normaliser_groupes` à l'écriture. Le serveur l'imposerait de toute
   *  façon ; le faire ici évite un brouillon qui montre un second mouvement que
   *  l'enregistrement effacerait. */
  const choisirNatureDuGroupe = (index: number, suivante: NatureDeGroupe) => {
    const gid = (accessories[index]?.groupId || '').trim();
    if (!gid) return;
    const membres = accessories.filter(x => (x.groupId || '').trim() === gid);
    const nom = membres.map(x => x.name).find(n => (n || '').trim());
    const temps = membres.map(x => x.clusterMode).find(v => (v || '').trim());
    commit({ ...draft, daySplit, principles,
      accessories: accessories.map(x => (x.groupId || '').trim() !== gid ? x
        : { ...x, groupKind: suivante, ...(suivante === 'dropset' && nom ? { name: nom } : {}),
            // Un groupe chronométré n'a plus de format de ligne, et son temps est
            // celui de la PREMIÈRE ligne qui en porte un (FRE-116) — ce que
            // `normaliser_groupes` écrira de toute façon.
            ...(estChronometre(suivante) ? { format: null, clusterRest: null, clusterMode: temps ?? null } : {}) }) });
  };

  /** La règle vit dans `program-selection.ts`, contre la cascade qui en dépend. */
  const setS1Date = (field: 's1StartDate' | 's1EndDate', value: string | null) =>
    commit({ ...draft, daySplit, principles, ...datesDeS1(draft, field, value ?? '') });

  // DnD réordonnancement des chips principaux + des accessoires (au sein d'un même jour).
  // Afficher/masquer l'historique des mouvements dans la BASE (persisté).
  const [showHistory, setShowHistory] = useLocalStorageState('ff-base-show-history', true);
  // La progression sur chaque rangée : éteinte d'office, elle prend la place
  // des variantes et du tempo.
  const [voirProgression, setVoirProgression] = useLocalStorageState('ff-base-voir-progression', false);
  const [dragChip, setDragChip] = useState<number | null>(null);
  const reorderPrincipaux = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= movements.length || to >= movements.length) return;
    const next = [...movements]; const [m] = next.splice(from, 1); next.splice(to, 0, m);
    commit({ ...draft, daySplit, principles, selectedPrincipaux: next });
  };
  const [dragAcc, setDragAcc] = useState<number | null>(null);
  const reorderAccessory = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= accessories.length || to >= accessories.length) return;
    if (accessories[from].day !== accessories[to].day) return; // réordonne au sein d'un même jour
    const next = [...accessories]; const [m] = next.splice(from, 1); next.splice(to, 0, m);
    commit({ ...draft, daySplit, principles, accessories: next });
  };
  // Réordonne les principes À L'INTÉRIEUR d'un même mouvement (plusieurs tier 1/2/3
  // possibles). Opère sur le tableau `principles` (index bruts).
  const reorderPrinciple = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= principles.length || to >= principles.length) return;
    if (principles[from].name !== principles[to].name) return; // même mouvement uniquement
    const next = [...principles]; const [p] = next.splice(from, 1); next.splice(to, 0, p);
    commit({ ...draft, daySplit, principles: next });
  };
  // Affichage trié par jour de cycle (J1 → Jn), index original conservé pour
  // les callbacks (update/remove/reorder opèrent sur le tableau `accessories`).
  //
  // ⚠️ CEUX DU DOMAINE SEULEMENT. Les accessoires de l'autre restent dans le
  // brouillon — il part entier, et brokkr n'en écrit que la part de l'appelant —
  // mais ils ne s'éditent pas ici : monter, descendre ou lier une ligne se fait
  // entre voisines de la même main.
  const sortedAccessoryRows = accessories
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => naturesEcrites.has(natureDeLigne(a)))
    .sort((x, y) => (rangDeCycle(x.a.day) - rangDeCycle(y.a.day)) || (x.i - y.i));

  const hasAnyTier = daySplit.some(d => Object.keys(d.tiers).length > 0);
  // Ce que le DOMAINE génère : le kiné n'a que ses exercices, pas les principes du coach.
  const hasContentToGenerate = enKine
    ? accessories.some(a => !!a.name && naturesEcrites.has(natureDeLigne(a)))
    : (hasAnyTier && principles.length > 0) || accessories.some(a => !!a.name);

  /** ⚠️ LA TRAME DOIT PORTER SA DATE DE DÉBUT POUR ÊTRE GÉNÉRÉE (FRE-138), et
   *  c'est brokkr qui tranche — il répond `base_sans_dates` en 409. Ici on ne
   *  fait que ne pas PROPOSER le geste : la règle d'affordance du projet veut que
   *  le front n'offre une écriture que là où le serveur l'accepte.
   *
   *  Pourquoi cette exigence existe : la date de S1 est la seule origine des
   *  dates de semaine, et le suivi projette sur `coalesce(session_date,
   *  week.start_date)`. Une trame sans date produit des semaines sans date, donc
   *  du réalisé qui n'entre dans aucune courbe — 3 687 lignes en production, dont
   *  97 % dans un bloc sans S1.
   *
   *  ⚠️ LES DEUX DATES, ET LA FIN N'EST PAS UN DOUBLON DU DÉBUT (décision
   *  William, 09/09). C'est elle qui donne la LONGUEUR appliquée à toutes les
   *  semaines du bloc, juste en dessous dans `blockWeekDates` : sans elle, le
   *  repli « début + 6 jours » impose sept jours à tout le bloc sans que personne
   *  l'ait demandé — et dix semaines de production n'en font pas sept. Le repli
   *  n'est pas faux, il est MUET, et il décide à la place du coach. */
  const aSesDates = !!(draft.s1StartDate ?? '').trim() && !!(draft.s1EndDate ?? '').trim();

  /** POURQUOI « Générer » est fermé — `null` quand il est ouvert.
   *
   *  ⚠️ CETTE RAISON S'AFFICHE, ELLE NE SE SURVOLE PLUS. Elle vivait dans un
   *  `title`, c'est-à-dire nulle part : signalé par William le 09/09 devant une
   *  trame sans dates — « le bouton est grisé et rien ne dit pourquoi ». Un bouton
   *  fermé sans motif visible est la version silencieuse de la consigne
   *  impossible que FRE-93 avait déjà corrigée sur le panneau vide.
   *
   *  L'ORDRE DES CAS EST CELUI DU BLOCAGE, pas celui de l'importance : le premier
   *  qui s'applique gagne, et il est le seul montré. Deux motifs affichés
   *  ensemble laisseraient le coach corriger le mauvais. */
  // Sans réseau, rien à générer : la semaine se calcule côté brokkr. La trame,
  // elle, se garde et repart — c'est le geste qui manquait à Aubin (25/09).
  const enLigne = useEnLigne();
  // Le kiné vise la semaine 1 de SON bloc, où qu'elle tombe dans celui du coach.
  const semaineVisee = enKine ? 1 : (apercu?.targetWeek ?? 1);
  /** LE KINÉ DÉMARRE SON BLOC PAR LES DATES : la semaine qui suit la semaine en
   *  cours (`kineStart`, calculée par brokkr sur le découpage de l'athlète).
   *  Absente, son bloc y est prévu et attend que le coach la crée. Générer à
   *  nouveau remplace le bloc prévu, ou démarre un nouveau bloc quand le sien
   *  court : les deux se confirment. */
  const demarrerLeBlocDuKine = async () => {
    const prevu = apercu?.kinePlanned;
    const debut = apercu?.kineStart?.startDate;
    const confirme = prevu
      ? await confirm({ title: t("base.kine.remplacerTitre"), description: t("base.kine.remplacerDetail", { date: formatLong(prevu) }),
                        confirmLabel: t("base.kine.remplacerBouton"), tone: 'commit' })
      : apercu?.kineBlockRunning && debut
        ? await confirm({ title: t("base.nouveauBlocDuKine.titre"), description: t("base.nouveauBlocDuKine.detail", { date: formatLong(debut) }),
                          confirmLabel: t("base.nouveauBlocDuKine.bouton"), tone: 'commit' })
        : true;
    if (confirme) onGenerate();
  };
  const raisonDeNePasGenerer =
    !enLigne ? t("training.disponibleAuRetourDuReseau")
    // ⚠️ LE KINÉ ATTEND L'APERÇU : c'est lui qui dit s'il remplace un bloc prévu ou
    // en démarre un nouveau, et un clic sans lui partirait sans confirmation.
    : enKine && !apercu ? t("common.loading")
    // ⚠️ LE BOUTON N'EXISTE QUE LÀ OÙ BROKKR ACCEPTE (`generable`) : chacun a SA
    // semaine 1 — celle du bloc pour le coach, celle qui suit la semaine en
    // cours pour le kiné —, et brokkr seul sait laquelle.
    : apercu && !apercu.generable
      ? (apercu.alignable ? t("misc.week1HasSessions", { n: semaineVisee })
                          : t("base.semaine1NeSeReportePlus", { n: semaineVisee }))
    : !apercu && !canGenerate ? t("misc.week1HasSessions", { n: semaineVisee })
    // Le kiné démarre son bloc même sur une trame VIDE : il ajoutera à la main.
    : !hasContentToGenerate && !enKine ? t("base.configureAuMoinsUn")
    // Les dates sont au coach ; celles du kiné viennent des semaines de l'athlète.
    : !aSesDates && !enKine ? t("base.poseLaDateDeS1")
    : null;
  /** Où son bloc démarrera, ou ce qui attend déjà — lu dans l'aperçu de brokkr. */
  const ouDemarreLeBlocDuKine = !enKine || !apercu ? null
    : apercu.kinePlanned ? t("base.kine.prevuAu", { date: formatLong(apercu.kinePlanned) })
    : apercu.kineStart ? [
        t("base.kine.demarreLe", { periode: formatRange(apercu.kineStart.startDate, apercu.kineStart.endDate) }),
        apercu.kineStart.weekExists ? null : t("base.kine.semaineAbsente"),
      ].filter(Boolean).join(' ')
    : null;
  // Les jours du cycle qui portent au moins un tier — les autres sont du repos.
  const configuredDays = daySplit.filter(d => Object.keys(d.tiers).length > 0).length;
  const abreges = useMemo(() => abregerMouvements(movements), [movements]);
  const previewSessionCount = previewWeek?.sessions?.length ?? 0;

  return (
    <NaturesDeLaTrame.Provider value={naturesEcrites}>
    <div className="flex flex-col gap-4" onKeyDown={naviguerAuClavier}>
      <div className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-[0_18px_46px_rgba(0,0,0,0.18)]">
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pb-3 pt-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold">{t("training.baseDuBloc")}</span>
            <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
              <h2 className="truncate font-display text-[28px] font-medium uppercase leading-none tracking-[0.03em]">{blockLabel}</h2>
              <span className="font-mono text-[11.5px] text-muted-foreground">
                {[
                  t("base.mouvementsCount", { count: movements.length }),
                  t("base.nJours", { count: configuredDays }),
                  t("base.principesCount", { count: principles.length }),
                  t("base.seancesCount", { count: previewSessionCount }),
                ].join(' · ')}
              </span>
            </div>
          </div>
          {/* LE GESTE QUI CONCLUT LA TRAME, en tête de la carte — offert au kiné
              aussi : chacun pose dans la semaine 1 les lignes de SON domaine. */}
          <button
            type="button"
            disabled={!!raisonDeNePasGenerer}
            onClick={() => enKine ? void demarrerLeBlocDuKine() : onGenerate()}
            className={cn('flex h-9 items-center gap-2 rounded-[10px] px-4 text-[13px] font-semibold tracking-[0.02em]',
              raisonDeNePasGenerer ? 'cursor-not-allowed bg-muted text-muted-foreground' : 'lisere-or text-gold hover:brightness-110')}
            title={raisonDeNePasGenerer ?? (enKine ? ouDemarreLeBlocDuKine ?? undefined : t("misc.generateWeek1", { n: semaineVisee }))}
          >
            <Wand2 className="h-3.5 w-3.5" /> {enKine ? t("base.kine.genererMonBloc") : t("base.genererLaSemaine1", { n: semaineVisee })}
          </button>
        </div>
        {ouDemarreLeBlocDuKine && (
          <p data-testid="debut-du-bloc-kine" className="px-5 pb-3 text-[12.5px] leading-snug text-muted-foreground">
            {ouDemarreLeBlocDuKine}
          </p>
        )}
        {!enKine && (<>
        <div aria-hidden className="mx-5 h-px bg-gradient-to-r from-gold/50 via-gold/[0.12] to-transparent" />
        {/* Les réglages du bloc sur une rangée : ses dates, son nombre de semaines
            (FRE-267, il ne date rien) et les objectifs que la trame tient à jour. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <DateField label={t("base.debutS1")} value={draft.s1StartDate ?? ''} onChange={v => setS1Date('s1StartDate', v)} />
            <DateField label={t("common.fin")} value={draft.s1EndDate ?? ''}
                       min={draft.s1StartDate ?? undefined}
                       onChange={v => setS1Date('s1EndDate', v)} />
          </div>
          <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground/80" title={t("base.semainesDuBlocAide")}>{t("base.semainesDuBloc")}</span>
            <div className="flex h-8 items-center rounded-full bg-foreground/[0.06] ring-1 ring-inset ring-border/60">
              <button type="button" onClick={() => setSemaines(semaines - 1)} disabled={semaines <= 1}
                      aria-label={t("objectives.moinsUneSemaine")}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40">
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[5.5rem] text-center font-mono text-[12.5px] tabular-nums" aria-live="polite">
                {t("objectives.nSemaines", { count: semaines })}
              </span>
              <button type="button" onClick={() => setSemaines(semaines + 1)} disabled={semaines >= SEMAINES_MAX}
                      aria-label={t("objectives.plusUneSemaine")}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground" title={t("base.objectifsAutoAide")}>
            <Target className="h-3.5 w-3.5 text-gold" aria-hidden />
            {t("base.objectifsAuto")}
            <input type="checkbox" role="switch" checked={!!draft.autoObjectives}
                   onChange={e => commit({ ...draft, daySplit, principles, autoObjectives: e.target.checked })}
                   className={SWITCH} />
          </label>
          <span className="ml-auto text-xs italic text-muted-foreground/70">{t("base.construisLaSemaineType")}</span>
        </div>
        </>)}
        {/* ⚠️ LA RAISON S'AFFICHE, ELLE NE SE SURVOLE PAS : à côté du bouton grisé,
            dans les deux domaines — le bouton y est. */}
        {raisonDeNePasGenerer && (
          <p role="status"
             className="mx-5 mb-3 flex items-start gap-2 rounded-lg border border-gold/25 bg-gold/5 px-3 py-2 text-xs text-muted-foreground">
            <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0 text-gold" />
            <span>{raisonDeNePasGenerer}</span>
          </p>
        )}
        {!enKine && !base && previousBase && (
          <div className="border-t border-border/60 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold/20 bg-gold/5 px-3 py-2">
              <p className="text-xs text-muted-foreground">
                {t("base.pasEncoreDeBase")}
              </p>
              <button
                type="button"
                onClick={() => commit(cloneBase(previousBase))}
                className="rounded-md bg-gold px-3 py-1.5 text-xs font-medium text-gold-foreground hover:bg-gold/90"
              >
                {t("base.reprendreLaBasePrecedente")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Répartition du cycle, puis principes : la charpente de la semaine, au coach. */}
      {!enKine && (<>
      <SectionShell
        icon={<RotateCw className="h-3.5 w-3.5" />}
        title={t("base.repartitionDuCycle")}
        meta={`${t("base.nJours", { count: cycle })} · ${t("base.nDEntrainement", { count: configuredDays })} · ${t("base.nDeRepos", { count: cycle - configuredDays })}`}
        tone="blue"
        action={
          <div className="flex items-center gap-2">
            {/* Ajouter un principal : en tête, c'est ce qui ouvre une colonne. */}
            {addablePrincipaux.length > 0 && (
              <select value="" onChange={e => addSelectedPrincipal(e.target.value)}
                className="mr-2 h-8 w-fit cursor-pointer appearance-none rounded-[9px] border border-gold/45 bg-gold/5 px-3 text-xs font-semibold text-gold outline-none hover:bg-gold/15 focus:border-gold">
                <option value="">{t("misc.addPrincipal")}</option>
                {addablePrincipaux.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            )}
            <span className="hidden font-mono text-[11px] uppercase tracking-wider text-muted-foreground sm:inline">
              {t("base.dureeDuCycle")}
            </span>
            <div className="flex items-center rounded-full bg-background/80 ring-1 ring-inset ring-border">
              <button type="button" onClick={() => void retirerUnJour()} disabled={cycle <= CYCLE_MIN}
                      aria-label={t("base.retirerUnJour")}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground disabled:opacity-40">
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[4rem] text-center font-mono text-[13px] tabular-nums">
                {t("base.nJours", { count: cycle })}
              </span>
              <button type="button" onClick={ajouterUnJour} disabled={cycle >= CYCLE_MAX}
                      aria-label={t("base.ajouterUnJour")}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground disabled:opacity-40">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        }
      >
        {/* La grille du cycle : Jn × mouvements. ⚠️ `table-fixed` et pas de
            défilement horizontal — à 390 px, quatre colonnes doivent tenir. */}
        <div>
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr>
                <th className="w-[4.5rem] px-2 pb-1.5 text-left text-[9.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70 sm:w-44 sm:px-3">{t("base.jour")}</th>
                {movements.map((m, idx) => {
                  // ⚠️ UN PRINCIPAL PLACÉ NULLE PART a ses lignes de principe et ne
                  // sort dans aucune séance : sa puce le dit, en pointillés.
                  const nullePart = !daySplit.some(d => d.tiers[m]);
                  return (
                  <th key={m} className="px-0.5 pb-1.5 font-normal sm:px-2">
                    {/* Le mouvement EST l'en-tête : on le retire d'ici, on le range
                        en le glissant. */}
                    <span
                      draggable
                      onDragStart={() => setDragChip(idx)}
                      onDragOver={e => { if (dragChip !== null) e.preventDefault(); }}
                      onDrop={() => { if (dragChip !== null && dragChip !== idx) reorderPrincipaux(dragChip, idx); setDragChip(null); }}
                      data-place-nulle-part={nullePart || undefined}
                      title={nullePart ? t("base.placeNullePart") : undefined}
                      className={cn('mx-auto flex w-fit max-w-full cursor-grab items-center gap-0.5 rounded-full bg-muted/50 py-0.5 pl-2.5 pr-0.5 text-[12px] font-medium tracking-[0.04em] text-foreground ring-1 ring-inset ring-border/70',
                        nullePart && 'bg-transparent text-muted-foreground ring-0 outline-1 outline-dashed outline-[var(--warning)]/60',
                        dragChip === idx && 'opacity-40')}
                    >
                      {/* Le nom entier dès qu'il y a la place ; sinon l'abrégé, qui
                          reste unique dans la liste (`abregerMouvements`). */}
                      <span className="sm:hidden" title={m}>{abreges[m]}</span>
                      <span className="hidden truncate sm:inline">{m}</span>
                      <button type="button" onClick={() => void removeSelectedPrincipal(m)}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs text-muted-foreground hover:bg-destructive/15 hover:text-destructive">×</button>
                    </span>
                  </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {daySplit.map(d => {
                const repos = Object.keys(d.tiers).length === 0;
                return (
                <tr key={d.day}
                    className={cn('border-t border-border/50 first:border-t-0 hover:bg-accent/15',
                      repos && 'bg-[repeating-linear-gradient(135deg,color-mix(in_oklab,var(--foreground)_2%,transparent)_0_6px,transparent_6px_12px)]')}>
                  {/* ⚠️ LA COULEUR DU JOUR EST SUR LE LISERÉ ET SUR SON NOM, pas
                      dans les cases : celles-ci portent déjà celle du TIER, et
                      deux langages de couleur dans la même grille se lisent l'un
                      pour l'autre. */}
                  <td className="px-2 py-0.5 sm:px-3">
                    <span className="flex flex-wrap items-center gap-x-2 sm:flex-nowrap">
                      <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', repos && 'opacity-35')}
                            style={{ backgroundColor: couleurDuJour(d.day) }} />
                      <span className={cn('w-5 shrink-0 font-mono text-[12px] font-medium', repos && 'opacity-50')}
                            style={{ color: couleurDuJour(d.day) }}>{d.day}</span>
                    {/* ⚠️ LE NOM EST SOUS SON JOUR, JAMAIS À SA PLACE (FRE-187).
                        `J1` reste affiché : c'est lui qui relie la ligne aux
                        accessoires datés du même jour, juste en dessous, et le
                        masquer rendrait ce lien illisible. */}
                    <input
                      value={d.label ?? ''}
                      onChange={e => setLabel(d.day, e.target.value)}
                      // Sur sept jours, le nom par défaut est celui de la semaine : il
                      // s'affiche sans avoir été saisi, et la séance générée le portera.
                      placeholder={nomDuJour({ day: d.day }, cycle) === d.day ? t("base.nomDuJour") : nomDuJour({ day: d.day }, cycle)}
                      aria-label={t("base.nomDuJour") + ' ' + d.day}
                      className={cn("h-6 min-w-0 basis-full rounded border border-transparent bg-transparent px-1 text-[11px] text-foreground hover:border-border focus:border-border focus:outline-none sm:basis-0 sm:flex-1",
                        nomDuJour({ day: d.day }, cycle) === d.day ? "placeholder:text-muted-foreground/50" : "placeholder:text-foreground/80")}
                    />
                    {/* ⚠️ « REPOS » SE DÉDUIT, IL NE SE SAISIT PAS : une ligne sans
                        tier EST un jour de repos, et un interrupteur de plus
                        aurait créé un second état à tenir d'accord avec celui-ci. */}
                    {repos && <span className="hidden shrink-0 text-[9.5px] uppercase tracking-[0.12em] text-muted-foreground/60 sm:inline">{t("base.repos")}</span>}
                    </span>
                  </td>
                  {movements.map(m => {
                    const selectedTier = d.tiers[m];
                    return (
                      <td key={m} className="px-0.5 py-1 text-center sm:px-2">
                        {/* Un vrai bouton : le clavier (Entrée / Espace) le fait
                            tourner comme le doigt, sans une ligne de plus. */}
                        <button
                          type="button"
                          onClick={() => setTier(d.day, m, tierSuivant(selectedTier))}
                          aria-label={t("base.caseDuCycle", {
                            jour: d.day, mouvement: m,
                            tier: selectedTier ? t(`base.tier${selectedTier}`) : t("base.tierAucun"),
                          })}
                          className={cn(
                            'mx-auto flex h-7 w-7 items-center justify-center rounded-full font-mono text-[12px] transition-colors',
                            selectedTier === 1 || selectedTier === 2 || selectedTier === 3
                              ? TIER_MEDAILLE[selectedTier]
                              : 'text-muted-foreground/30 hover:bg-accent/40 hover:text-muted-foreground',
                          )}
                        >
                          {selectedTier ?? '–'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
          {([1, 2, 3] as const).map(tier => (
            <span key={tier} className="flex items-center gap-1.5">
              <span className={cn('flex h-[18px] w-[18px] items-center justify-center rounded-full font-mono text-[10px]', TIER_MEDAILLE[tier])}>
                {tier}
              </span>
              {t(`base.tier${tier}`)}
            </span>
          ))}
          <span className="ml-auto italic text-muted-foreground/70">{t("base.toucheUneCase")} · {t("base.leCycleRepart", { dernier: `J${cycle}` })}</span>
        </div>
      </SectionShell>

      {/* Principes par mouvement */}
      <SectionShell
        icon={<ListChecks className="h-3.5 w-3.5" />}
        title={t("base.principes")}
        meta={t("base.reglesCount", { count: principles.length })}
        tone="gold"
        action={
          <div className="flex items-center gap-4">
            <Interrupteur actif={showHistory} onBasculer={() => setShowHistory(v => !v)}
                          title={showHistory ? t("misc.hideHistory") : t("misc.showHistory")}>
              {t('base.historique')}
            </Interrupteur>
            <Interrupteur actif={voirProgression} onBasculer={() => setVoirProgression(v => !v)}>
              {t('base.progression')}
            </Interrupteur>
          </div>
        }
      >
        {/* ⚠️ L'ÉTAT VIDE MANQUAIT (FRE-106). `movements.map` sur une sélection
            vide ne rend RIEN : la section s'affichait réduite à son titre et son
            compteur à zéro, sans un mot pour dire quoi faire. Ce n'était pas une
            impasse — le sélecteur en pointillés existe — mais il est DEUX
            sections plus haut, et rien n'y renvoyait.

            La condition porte sur `movements`, pas sur `principles` : un
            principe ne peut exister que sous un mouvement sélectionné, donc
            c'est bien l'absence de mouvement qu'il faut nommer. */}
        {movements.length === 0 && (
          <p className="text-[11px] italic text-muted-foreground">{t("base.aucunMouvementSelectionne")}</p>
        )}
        {movements.map(movement => {
          const rows = principles.map((p, i) => ({ p, i })).filter(({ p }) => p.name === movement);
          const usedTiers = tiersUsedForMovement(movement);
          return (
            <div key={movement} className="overflow-hidden rounded-2xl bg-gradient-to-b from-card to-background/40 ring-1 ring-inset ring-border/80">
              <div className="flex items-end justify-between gap-3 px-4 pb-3 pt-4">
                <div className="flex min-w-0 items-baseline gap-3">
                  <span className="truncate font-display text-2xl font-semibold leading-none tracking-wide text-foreground">{movement}</span>
                  <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    {t('base.principesCount', { count: rows.length })}
                  </span>
                </div>
                <button type="button" onClick={() => addPrinciple(movement)}
                  className="flex shrink-0 items-center gap-1.5 rounded-[9px] border border-gold/45 bg-gold/5 px-3 py-1.5 text-xs font-semibold text-gold hover:bg-gold/15">
                  <Plus className="h-3.5 w-3.5" /> {t('base.principe')}
                </button>
              </div>
              <div aria-hidden className="mx-4 h-px bg-gradient-to-r from-gold/55 via-gold/15 to-transparent" />
              {showHistory && <MovementHistory movement={movement} pastBlocks={pastBlocks} />}
              {rows.length > 0 && <div className="px-3 pt-2.5 sm:px-4"><EnteteDesPrincipes objectifSaisi={!!draft.autoObjectives} /></div>}
              {rows.length === 0 ? (
                <p className="px-4 py-3 text-[11px] italic text-muted-foreground">{t("base.aucunPrincipeAjouteEn")}</p>
              ) : (
                <div className="flex flex-col px-3 pb-2 sm:px-4">
                  {rows.map(({ p, i }, rpos) => {
                    // Voisins dans le MÊME mouvement (rows est déjà filtré) → flèches ▲▼.
                    const upIdx = rpos > 0 ? rows[rpos - 1].i : null;
                    const downIdx = rpos < rows.length - 1 ? rows[rpos + 1].i : null;
                    return (
                      <div key={i} className={cn('group/pr flex items-start gap-1 rounded-lg',
                             rpos > 0 && 'border-t border-border/40', tierDe(p) && TIER_RANGEE[tierDe(p)!])}>
                        <div className="mt-1.5 flex shrink-0 flex-col opacity-30 group-hover/pr:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                          <button type="button" title={t("base.monterDansCeMouvement")} disabled={upIdx === null}
                            onClick={() => upIdx !== null && reorderPrinciple(i, upIdx)}
                            className="flex h-4 w-5 items-center justify-center rounded text-muted-foreground hover:text-gold disabled:opacity-20 disabled:hover:text-muted-foreground">
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" title={t("base.descendreDansCeMouvement")} disabled={downIdx === null}
                            onClick={() => downIdx !== null && reorderPrinciple(i, downIdx)}
                            className="flex h-4 w-5 items-center justify-center rounded text-muted-foreground hover:text-gold disabled:opacity-20 disabled:hover:text-muted-foreground">
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="min-w-0 flex-1">
                          <PrincipleRow
                            p={p} lib={lib} usedTiers={usedTiers} disques={disques}
                            semaines={semaines} objectifSaisi={!!draft.autoObjectives} voirProgression={voirProgression}
                            onPatch={patch => patchPrinciple(i, patch)}
                            onUpdate={(f, v) => updatePrinciple(i, f, v)} onSetKind={k => setPrincipleKind(i, k)}
                            onRemove={() => void removePrinciple(i)}
                            onDuplicate={() => commit({ ...draft, daySplit, principles: dupliquerPrincipe(principles, i) })}
                            onObjectif={onAjouterObjectif ? () => setObjectifDepuis(objectifDepuisLaLigne(p, 'principe', semaines), p) : undefined}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </SectionShell>
      </>)}

      {/* Renforcement (accessoires) — ou, pour le kiné, SES exercices du bloc. */}
      <SectionShell
        icon={<Settings2 className="h-3.5 w-3.5" />}
        title={enKine ? t("base.exercicesDuKine") : t("library.accessory")}
        meta={t("base.accessoiresCount", { count: sortedAccessoryRows.length })}
        tone="green"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {lib.horsDomaine.length > 0 && (
              // ⚠️ UN NOM ACCESSIBLE À LUI : « Kiné » seul est déjà le bouton de mode,
              // en haut de la page. Le nom CONTIENT le libellé affiché.
              <div role="group" aria-label={t('base.listeDesExercices.aide')}
                   className="inline-flex shrink-0 overflow-hidden rounded-md border border-border/80" title={t('base.listeDesExercices.aide')}>
                {[false, true].map(tous => (
                  <button key={String(tous)} type="button" aria-pressed={tousLesExercices === tous}
                    aria-label={tous ? t('base.listeDesExercices.tousLesExercices')
                      : t('base.listeDesExercices.seulement', { domaine: t(`library.domaine.${domaine}`) })}
                    onClick={() => setTousLesExercices(tous)}
                    className={cn('px-2 py-1 text-[11px] font-semibold transition-colors',
                      tous && 'border-l border-border/80',
                      tousLesExercices === tous ? 'bg-gold/15 text-gold' : 'text-muted-foreground hover:text-foreground')}>
                    {tous ? t('base.listeDesExercices.tous') : t(`library.domaine.${domaine}`)}
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={addAccessory}
              className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
              <Plus className="h-3 w-3" /> {t('base.accessoire')}
            </button>
          </div>
        }
      >
        {brouillonAcc && (
          <div data-accessoire-brouillon
               className="mb-3 rounded-lg border border-gold bg-gold/10 p-2 shadow-[0_0_0_3px_color-mix(in_oklab,var(--gold)_18%,transparent)]">
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-gold">{t('base.nouvelAccessoire')}</span>
              <span className="text-[11px] text-muted-foreground">{t('base.nouvelAccessoireAide', { jour: libelleDuJour(brouillonAcc.day) })}</span>
            </div>
            {/* Les libellés des colonnes AUSSI au-dessus du nouvel accessoire : sans
                eux, la première ligne d'une section vide se remplit à l'aveugle. */}
            <EnteteDesAccessoires jourEnColonne className="pl-0" />
            <AccessoryRow a={brouillonAcc} lib={lib} disques={disques} jours={joursDuCycle(cycle)} libelleDuJour={libelleDuJour} sortedRenforcement={sortedRenforcement}
              suiteDuGroupe={false} jourEnColonne
              onUpdate={(f, v) => setBrouillonAcc(b => b && ({ ...b, [f]: v }))}
              onSetKind={k => setBrouillonAcc(b => b && ({ ...b, kind: kindToWrite(k) ?? null }))}
              onRemove={() => setBrouillonAcc(null)} />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setBrouillonAcc(null)}
                className="rounded-md border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
                {t('base.annulerLAccessoire')}
              </button>
              <button type="button" onClick={validerLAccessoire} disabled={!(brouillonAcc.name ?? '').trim()}
                className="rounded-md border border-gold bg-gold px-2.5 py-1 text-[11px] font-semibold text-gold-foreground hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40">
                {t('base.ajouterAuJour', { jour: libelleDuJour(brouillonAcc.day) })}
              </button>
            </div>
          </div>
        )}
        {accessories.length === 0 ? (
          brouillonAcc ? null : <p className="text-[11px] italic text-muted-foreground">{t("base.aucunRenforcement")}</p>
        ) : (
          <div className="flex flex-col">
            {(() => {
              // Les lignes en BLOCS : une ligne seule, ou les membres consécutifs
              // d'un même groupe, qu'un cadre réunit.
              const gidDe = (x: BaseAccessory) => (x.groupId || '').trim();
              const tailleDe = (gid: string) => (gid ? accessories.filter(x => gidDe(x) === gid).length : 0);
              const blocs: { a: BaseAccessory; i: number; pos: number }[][] = [];
              sortedAccessoryRows.forEach(({ a, i }, pos) => {
                const prec = pos > 0 ? sortedAccessoryRows[pos - 1].a : undefined;
                const gid = gidDe(a);
                if (prec && gid && tailleDe(gid) > 1 && gidDe(prec) === gid) blocs[blocs.length - 1].push({ a, i, pos });
                else blocs.push([{ a, i, pos }]);
              });

              const ligne = ({ a, i, pos }: { a: BaseAccessory; i: number; pos: number }, k: number, enGroupe: boolean) => {
                // Voisins du MÊME jour dans l'affichage trié → cible des flèches ▲▼.
                const upIdx = pos > 0 && sortedAccessoryRows[pos - 1].a.day === a.day ? sortedAccessoryRows[pos - 1].i : null;
                const downIdx = pos < sortedAccessoryRows.length - 1 && sortedAccessoryRows[pos + 1].a.day === a.day ? sortedAccessoryRows[pos + 1].i : null;
                return (
                  <div key={i}
                    draggable
                    onDragStart={() => setDragAcc(i)}
                    onDragOver={e => { if (dragAcc !== null) e.preventDefault(); }}
                    onDrop={() => { if (dragAcc !== null && dragAcc !== i) reorderAccessory(dragAcc, i); setDragAcc(null); }}
                    className={cn('group/acc flex items-start gap-1 rounded-lg pr-3 hover:bg-accent/20', dragAcc === i && 'opacity-40')}
                  >
                    <div className="mt-1.5 flex shrink-0 flex-col opacity-30 group-hover/acc:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                      <button type="button" title={t("base.monterDansLeJour")} disabled={upIdx === null}
                        onClick={() => upIdx !== null && reorderAccessory(i, upIdx)}
                        className="flex h-4 w-5 items-center justify-center rounded text-muted-foreground hover:text-gold disabled:opacity-20 disabled:hover:text-muted-foreground">
                        <ChevronUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" title={t("base.descendreDansLeJour")} disabled={downIdx === null}
                        onClick={() => downIdx !== null && reorderAccessory(i, downIdx)}
                        className="flex h-4 w-5 items-center justify-center rounded text-muted-foreground hover:text-gold disabled:opacity-20 disabled:hover:text-muted-foreground">
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="min-w-0 flex-1">
                      <AccessoryRow a={a} lib={lib} disques={disques} jours={joursDuCycle(cycle)} libelleDuJour={libelleDuJour} sortedRenforcement={sortedRenforcement}
                        dansUnGroupe={enGroupe} suiteDuGroupe={enGroupe && k > 0}
                        lettre={enGroupe ? String.fromCharCode(65 + k) : undefined}
                        onUpdate={(f, v) => updateAccessory(i, f, v)} onSetKind={k => setAccessoryKind(i, k)}
                        onRemove={() => void removeAccessory(i)}
                        onDuplicate={() => commit({ ...draft, daySplit, principles, accessories: dupliquerAccessoire(accessories, i) })}
                        onObjectif={onAjouterObjectif ? () => setObjectifDepuis(objectifDepuisLaLigne(a, 'renfo', semaines), a) : undefined} />
                    </div>
                  </div>
                );
              };

              const geste = 'flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider transition-colors';
              return blocs.map((bloc, b) => {
                const premier = bloc[0];
                const dernier = bloc[bloc.length - 1];
                const jour = premier.a.day;
                const nouveauJour = b === 0 || blocs[b - 1][0].a.day !== jour;
                const gid = gidDe(premier.a);
                const membres = tailleDe(gid);
                const enGroupe = membres > 1;
                const nature = natureDe(premier.a);
                const suivant = sortedAccessoryRows[dernier.pos + 1]?.a;
                const suivantLibre = !!suivant && suivant.day === jour && !gidDe(suivant);
                // Sous une ligne seule : la lier à la suivante. Sous un groupe : y
                // rattacher la suivante (FRE-116).
                const peutLier = !gid && suivantLibre;
                const peutEtendre = enGroupe && suivantLibre;
                return (
                  <div key={premier.i} className="flex flex-col">
                    {nouveauJour && (
                      <div className={cn('flex flex-col gap-1.5 pb-1', b > 0 && 'mt-4')}>
                      <div className="flex items-center gap-2.5">
                        <span className="rounded-full px-2.5 py-0.5 font-display text-sm font-semibold tracking-wider"
                              style={{ color: couleurDuJour(jour),
                                       backgroundColor: `color-mix(in oklab, ${couleurDuJour(jour)} 12%, transparent)`,
                                       boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${couleurDuJour(jour)} 40%, transparent)` }}>
                          {jour ? libelleDuJour(jour) : t("misc.noDay")}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {t('base.accessoiresCount', { count: sortedAccessoryRows.filter(r => r.a.day === jour).length })}
                        </span>
                        <span aria-hidden className="h-px flex-1 bg-border/70" />
                      </div>
                      <EnteteDesAccessoires />
                      </div>
                    )}

                    {enGroupe ? (
                      <div className="my-1 flex flex-col rounded-xl bg-gold/[0.035] py-1.5 ring-1 ring-inset ring-gold/25">
                        {/* L'EN-TÊTE DU GROUPE : sa nature, et ce qui décrit le TOUR —
                            séries et repos, une seule saisie pour tous (FRE-31). */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-0.5 pl-6 pr-3">
                          <ChoixDeNature nature={nature} taille={membres} onChange={n => choisirNatureDuGroupe(premier.i, n)}
                                         className="h-6 border-0 bg-transparent px-1 text-[10px] font-semibold tracking-[0.16em] shadow-none field-sizing-content hover:bg-gold/10" />
                          <label className="flex items-center gap-1.5">
                            <span className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground/70">{t("base.series")}</span>
                            <span className={cn(BOITE_BASE, 'h-7 ring-gold/35')}>
                              <Saisie value={premier.a.sets} onChange={v => updateAccessory(premier.i, 'sets', v)} w={36} />
                            </span>
                          </label>
                          {leReposSeSaisit(nature) && (
                            <label className="flex items-center gap-1.5">
                              <span className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground/70">{t("session.repos")}</span>
                              <span className={cn(BOITE_BASE, 'h-7')}>
                                <Saisie value={premier.a.rest ?? ''} onChange={v => updateAccessory(premier.i, 'rest', v.trim())} w={52} placeholder={t('session.reposLibre')} />
                              </span>
                            </label>
                          )}
                          <span className="text-xs italic text-muted-foreground">
                            {t('base.communsAuGroupe', { n: membres })}
                          </span>
                          <button type="button" onClick={() => toggleAccessoryGroup(premier.i)}
                            aria-label={nature === 'dropset' ? t("session.delierLeGroupe") : t("base.defaireLeBiSet")}
                            className="ml-auto h-6 px-1 text-xs text-muted-foreground underline decoration-border underline-offset-[3px] hover:text-foreground">
                            {nature === 'dropset' ? t("session.delierLeGroupe") : t("base.defaireLeBiSet")}
                          </button>
                        </div>
                        {bloc.map((r, k) => (
                          <div key={r.i} className="relative flex flex-col">
                            {ligne(r, k, true)}
                            {/* Entre deux lignes du même groupe : « sans lâcher » (FRE-116). */}
                            {k < bloc.length - 1 && natureDe(r.a) !== 'dropset' && (
                              <div className="relative z-10 -my-2.5 flex justify-center">
                                <button type="button" aria-pressed={r.a.unbroken}
                                  onClick={() => updateAccessory(r.i, 'unbroken', !r.a.unbroken)}
                                  title={r.a.unbroken ? t("session.lacherAvantLaSuivante") : t("session.sansLacherAvecLaSuivante")}
                                  className={cn('h-5 rounded-full border px-2 text-[9px] font-semibold uppercase tracking-[0.16em] transition-colors', r.a.unbroken
                                    ? 'border-gold/40 bg-card text-gold hover:bg-gold/15'
                                    : 'border-dashed border-border bg-card text-muted-foreground hover:border-gold/40 hover:text-gold')}>
                                  {t("session.unbroken")}
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : ligne(premier, 0, false)}

                    {/* Le geste de liaison se lit ENTRE les deux lignes qu'il relie. */}
                    {(peutLier || peutEtendre) && (
                      <div className="relative z-10 -my-2.5 flex justify-start pl-10">
                        <button type="button" onClick={() => toggleAccessoryGroup(dernier.i)}
                          aria-label={peutEtendre ? t("session.ajouterAuGroupe") : t("base.lierAuSuivant")}
                          className={cn(geste, 'h-5 border-transparent bg-card px-2 text-[9px] tracking-[0.14em] text-muted-foreground/60 hover:border-gold/40 hover:text-gold')}>
                          <Link2 className="h-3 w-3" /> {peutEtendre ? t("session.ajouterAuGroupe") : t("base.lierEnBiSet")}
                        </button>
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        )}
      </SectionShell>

      {/* Aperçu + génération */}
      <SectionShell
        icon={<Sparkles className="h-3.5 w-3.5" />}
        title={t("base.apercuDeLaSemaine")}
        meta={previewSessionCount ? t("base.seancesCount", { count: previewSessionCount }) : t("base.nonConfigure")}
        tone="orange"
      >
        {!enKine && (apercu?.canPropose || proposition) && (
          <DescriptionDeTrame
            proposition={proposition}
            echange={echange}
            change={apercu && apercuAJour ? apercu.diff.changed : null}
            reporte={!!apercu?.alignable && !!onReporter}
            enLigne={enLigne}
            redaction={redaction.isPending}
            application={application}
            onDecrire={decrire}
            onCreer={creerLInconnu}
            onRemplacer={remplacerLInconnu}
            onAppliquer={() => void appliquerLaProposition()}
            onAbandonner={fermerLaProposition}
          />
        )}
        {/* LA SEMAINE 1 NE SUIT PLUS LA TRAME : une retouche faite après la
            génération. Le report la réaligne sans la supprimer — proposé
            seulement là où brokkr l'accepte (`alignable`). */}
        {/* Pas tant que le domaine n'a rien généré : ses lignes se posent alors
            par « Générer », et la semaine ne s'est écartée de rien. Le kiné, lui,
            peut TOUJOURS générer — c'est démarrer un nouveau bloc : reporter sur
            celui qui court reste un geste à part. */}
        {!proposition && apercuAJour && apercu?.alignable && (enKine || !apercu.generable) && apercu.diff.changed && onReporter && (
          <div role="status"
               className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gold/25 bg-gold/5 px-3 py-2 text-xs text-muted-foreground">
            <span>{t("base.reporter.explication", { n: semaineVisee })}</span>
            <button
              type="button"
              disabled={application || !enLigne}
              onClick={() => void reporter(draft)}
              className={cn('rounded-md px-3 py-1.5 font-medium',
                application || !enLigne ? 'cursor-not-allowed bg-muted text-muted-foreground'
                                        : 'bg-gold text-gold-foreground hover:bg-gold/90')}
            >
              {t("base.reporter.bouton", { n: semaineVisee })}
            </button>
          </div>
        )}
        <div className="rounded-lg border border-dashed border-border p-3">
          {previewWeek?.sessions?.length ? (
            <WeekOverview week={previewWeek} ecart={apercu?.diff.changed ? apercu.diff : null} />
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">{t("base.configureLaRepartitionEt")}</p>
          )}
        </div>
      </SectionShell>

      {/* L'OBJECTIF DEPUIS UNE LIGNE (FRE-252) : la même fenêtre que dans la liste
          des objectifs, pré-remplie ; on corrige ce qu'on veut, puis on pose. */}
      {objectifDepuis && onAjouterObjectif && (
        <ObjectifDialog
          initial={objectifDepuis.o}
          nouveau={objectifDepuis.index === null}
          exerciseOptions={[...new Set([...lib.principaux, ...lib.renforcement])]}
          variantOptions={lib.variantes}
          assistanceOptions={lib.assistances}
          phrase={phraseDeLObjectif}
          progression={objectifDepuis.ligne ? n => progressionSurSemaines(objectifDepuis.ligne!, n) : undefined}
          semainesInitiales={semaines}
          onClose={() => setObjectifDepuis(null)}
          onSave={o => {
            if (objectifDepuis.index === null) {
              onAjouterObjectif(o);
              toast.success(t("base.objectifAjoute", { bloc: blockLabel }));
            } else {
              onModifierObjectif?.(objectifDepuis.index, o);
            }
            setObjectifDepuis(null);
          }}
        />
      )}
    </div>
    </NaturesDeLaTrame.Provider>
  );
}


function DateField({ label, value, min, onChange }: {
  label: string; value: string | null; min?: string; onChange: (value: string | null) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/45 px-2 py-1 text-[11px] text-muted-foreground">
      {label}
      <DatePicker value={value ?? ''} title={label} min={min} onChange={onChange} className="h-7" />
    </label>
  );
}

function SectionShell({
  icon,
  title,
  meta,
  tone = 'gold',
  action,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  meta?: string;
  tone?: ToneKey;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const sectionTone = COLOR_TONES[tone];
  return (
    <section className="overflow-hidden rounded-2xl bg-card ring-1 ring-inset ring-border/80 shadow-[0_14px_36px_rgba(0,0,0,0.14)]">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border', sectionTone.border, sectionTone.bg, sectionTone.text)}>
            {icon}
          </span>
          <div className="min-w-0">
            <h3 className="truncate font-display text-xl font-semibold uppercase leading-tight tracking-wide text-foreground">{title}</h3>
            {meta && <p className="text-xs text-muted-foreground">{meta}</p>}
          </div>
        </div>
        {action}
      </header>
      <div aria-hidden className={cn('mx-4 h-px sm:mx-5', sectionTone.text)}
           style={{ background: 'linear-gradient(90deg, color-mix(in oklab, currentColor 55%, transparent), color-mix(in oklab, currentColor 12%, transparent) 45%, transparent)' }} />
      <div className="flex flex-col gap-3 p-4 sm:p-5">{children}</div>
    </section>
  );
}

/* ---- Ligne de principe ---- */
export function PrincipleRow({ p, lib, usedTiers, disques = [], semaines = SEMAINES_PAR_DEFAUT, objectifSaisi = false, voirProgression = false, onPatch, onUpdate, onSetKind, onRemove, onDuplicate, onObjectif }: {
  p: Principle; lib: CoachLib; usedTiers: Set<1 | 2 | 3>; disques?: readonly number[];
  /** Les semaines du bloc, pour le pré-affichage et la déduction du départ. */
  semaines?: number;
  /** Interrupteur de la BASE allumé : l'objectif se saisit, le départ se déduit. */
  objectifSaisi?: boolean;
  /** La progression se lit sur la rangée (interrupteur de la section). */
  voirProgression?: boolean;
  onPatch?: (patch: Partial<Principle>) => void;
  /** `string[]` pour le seul champ qui en porte : les variantes (FRE-33). */
  onUpdate: (field: keyof Principle, value: string | null | string[] | boolean) => void;
  onSetKind: (kind: ExerciseKind) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
  /** Ouvre la fenêtre d'objectif pré-remplie depuis cette ligne. */
  onObjectif?: () => void;
}) {
  const { t } = useTranslation();
  // ⚠️ LE TIER DU PRINCIPE EST TOUJOURS PROPOSÉ, même absent de la répartition :
  // sans lui, le navigateur affiche la première option — un « 1 » qui ment sur un
  // principe en 2 — et choisir 1 ne déclenche rien, le champ disant déjà 1.
  const tierOpts = ([1, 2, 3] as const).filter(t => usedTiers.has(t) || t === p.tier);
  // Un tier que la répartition ne pose nulle part n'engendre aucune ligne.
  const orphelin = usedTiers.size > 0 && !usedTiers.has(p.tier as 1 | 2 | 3);
  const locked = p.weightLocked;

  /* DÉPART, INCRÉMENT, OBJECTIF (FRE-267) — en kilos seulement : le coach en
     saisit deux, le troisième se déduit (`champDeduit`), et ce qu'il vient de
     taper n'est jamais réécrit.
     ⚠️ L'objectif n'est pas stocké : tapé, il est RETENU ici tant que la ligne
     est à l'écran ; sinon il se relit de `départ + incréments`. */
  const enKilos = ((p.incrementUnit ?? '') || 'kg') === 'kg';
  const charges = chargesParSemaine(p, semaines);
  const objectifDeduit = charges ? (progressionSurSemaines(p, semaines).weightMin ?? '') : '';
  const [objectifTape, setObjectifTape] = useState<string | null>(null);
  const [ordre, setOrdre] = useState<readonly ChampLie[]>(ORDRE_INITIAL);
  const objectif = objectifTape ?? objectifDeduit;
  const saisir = (champ: ChampLie, v: string) => {
    if (!(objectifSaisi && enKilos && onPatch)) {
      if (champ !== 'objectif') onUpdate(champ, v);
      return;
    }
    const suivant = [...ordre.filter(c => c !== champ), champ];
    setOrdre(suivant);
    const valeurs = { weight: p.weight ?? '', increment: p.increment ?? '', objectif: objectifTape ?? '', [champ]: v };
    const deduit = champDeduit(valeurs, suivant, semaineDuPic(p, semaines));
    if (champ === 'objectif') setObjectifTape(v);
    else if (deduit?.champ === 'objectif') setObjectifTape(null);
    const patch: Partial<Principle> = {
      ...(champ !== 'objectif' ? { [champ]: v } : {}),
      ...(deduit && deduit.champ !== 'objectif' ? { [deduit.champ]: deduit.valeur } : {}),
    };
    if (Object.keys(patch).length) onPatch(patch);
  };
  const saisirLObjectif = (v: string) => saisir('objectif', v);
  const saisirLIncrement = (v: string) => saisir('increment', v);
  const saisirLaCharge = (v: string) => saisir('weight', v);

  const nom = p.name || t("base.sansNom");
  const tierCle = p.tier === 1 || p.tier === 2 || p.tier === 3 ? p.tier : null;

  const [noteOuverte, setNoteOuverte] = useState(false);
  const note = (p.coachNote ?? '').trim();
  const [progressionOuverte, setProgressionOuverte] = useState(false);
  const progression = (p.name ?? '').trim() ? resumeDeProgression(p, semaines, disques, t) : null;

  /* ⚠️ UNE RANGÉE PAR PRINCIPE, comme les accessoires : les libellés vivent
     une fois, dans l'en-tête du mouvement (`EnteteDesPrincipes`). */
  return (
    <div data-ligne-de-trame className="flex flex-col">
      {orphelin && (
        <p role="note" className="pl-1 pt-1 text-[11px] text-destructive">
          {t("base.tierHorsRepartition", { tier: p.tier })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-[5px] gap-y-1 py-1.5">
        {/* Le tier, en médaille : le chiffre reste écrit, la couleur ne dit jamais seule. */}
        <label className={cn(COLP.tier, 'flex items-center')}>
          <span className="sr-only">{t("base.tier")}</span>
          <select value={String(p.tier)} onChange={e => onUpdate('tier', e.target.value)}
                  className={cn('h-6 w-6 cursor-pointer appearance-none rounded-full text-center font-mono text-xs outline-none [text-align-last:center]',
                    tierCle ? TIER_MEDAILLE[tierCle] : 'bg-muted text-muted-foreground')}>
            {(tierOpts.length ? tierOpts : [1, 2, 3]).map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <NatureEnIcone kind={p.kind} libelle={p.name || t("base.cePrincipe")} onChange={onSetKind} />
        <div className={COLP.variantes}>
          <ComboboxMultiple values={p.variant} options={lib.variantes} max={MAX_VARIANTES} pastilles
            label={t("session.variantes")} placeholder="—"
            className={cn('h-8 min-h-8 w-full border-transparent bg-foreground/[0.035] hover:bg-foreground/[0.07] px-1.5 hover:border-border', VARIANTES_LEGENDE)}
            onCommit={v => onUpdate('variant', v)} />
        </div>
        <ChampFormat format={p.format} clusterMode={p.clusterMode} formats={lib.formats} onUpdate={onUpdate} />
        <span className={COL.tempo}>
          <ListInput value={p.tempo} options={lib.tempos} onChange={v => onUpdate('tempo', v)} ariaLabel={t("session.tempo")}
            className="h-8 w-full rounded-md border-transparent bg-foreground/[0.035] hover:bg-foreground/[0.07] px-1.5 font-mono text-xs hover:border-border" />
        </span>

        <div className="flex items-center gap-1">
          <span className={cn(BOITE_BASE, COL.series)}><Saisie value={p.sets} onChange={v => onUpdate('sets', v)} w={38} ariaLabel={t("base.series")} /></span>
          <Signe>×</Signe>
          <span className={cn(BOITE_BASE, COL.reps)}>
            <Saisie value={p.reps} onChange={v => onUpdate('reps', v)} w={40} ariaLabel={t("base.reps")} />
            <select value={p.repsUnit === 'sec' ? 'sec' : 'count'} onChange={e => onUpdate('repsUnit', e.target.value)}
                    aria-label={t("base.unite")}
                    className="h-full cursor-pointer appearance-none bg-transparent pr-1.5 text-[10px] text-muted-foreground outline-none">
              <option value="count">rep</option>
              <option value="sec">sec</option>
            </select>
          </span>
          <Signe>@</Signe>
          <span className={cn(BOITE_BASE, COL.charge, locked && 'ring-gold/50')}>
            <Saisie value={p.weight} onChange={saisirLaCharge} w={40} align="right" placeholder="—" ariaLabel={t("session.charge")} />
            <span className="px-1 text-[10px] text-muted-foreground">kg</span>
            <Cadenas locked={locked} onToggle={() => onUpdate('weightLocked', !locked)} />
          </span>
        </div>
        <span className={cn(BOITE_BASE, COL.rpe)}>
          <select value={p.aimedRPE ?? ''} onChange={e => onUpdate('aimedRPE', e.target.value)} aria-label={t("base.rpe")}
                  className={cn('h-full w-full cursor-pointer appearance-none bg-transparent text-center font-mono text-[13px] outline-none [text-align-last:center]', !p.aimedRPE && 'text-muted-foreground/60')}>
            {AIMED_RPE_OPTIONS.map(o => <option key={o} value={o}>{o || '—'}</option>)}
          </select>
        </span>
        <span className={cn(BOITE_BASE, COL.repos)}>
          <Saisie value={p.rest ?? ''} onChange={v => onUpdate('rest', v.trim())} w={52} placeholder={t('session.reposLibre')} ariaLabel={t("session.repos")} />
        </span>
        <span className={cn(BOITE_BASE, COLP.assist, 'pr-0.5')}>
          <span className="min-w-0 flex-1">
            <ListInput value={p.assistance} options={lib.assistances} onChange={v => onUpdate('assistance', v)} ariaLabel={t("base.assistAbrege")}
              className="h-full w-full border-0 bg-transparent px-1.5 font-mono text-[12px]" />
          </span>
          {(p.assistance ?? '').trim() && (
            <SensElastique compacte resiste={!!p.assistanceResiste} onChange={v => onUpdate('assistanceResiste', v)} />
          )}
        </span>
        <span className={cn(COL.incr, 'flex items-center gap-0.5')}>
          <span className={cn(BOITE_BASE, 'flex-1')}>
            <Saisie value={p.increment ?? ''} onChange={saisirLIncrement} w={36} placeholder="—" ariaLabel={t("base.incrAbrege")} />
            <select value={p.incrementUnit ?? ''} onChange={e => onUpdate('incrementUnit', e.target.value)} aria-label={t("base.unite")}
                    className="h-full cursor-pointer appearance-none bg-transparent pr-1.5 text-[10px] text-muted-foreground outline-none">
              {INCREMENT_UNITS.map(u => <option key={u} value={u ?? ''}>{libelleDUnite(u, p.repsUnit)}</option>)}
            </select>
          </span>
          <AvertissementDisques increment={p.increment} unite={p.incrementUnit} mouvement={p.name} disques={disques} />
        </span>
        {objectifSaisi && enKilos && (
          <span className={cn(BOITE_BASE, COLP.objectif, 'ring-gold/50')}>
            <input value={objectif} onChange={e => saisirLObjectif(e.target.value)}
                   aria-label={t("base.objectifDeLaLigne", { nom })}
                   className="h-full w-full bg-transparent text-center font-mono text-[13px] text-gold outline-none" />
          </span>
        )}
        {/* Tout ce qui n'est pas la prescription vit dans le menu de la ligne :
            la progression (FRE-272), la note, l'objectif, dupliquer, supprimer. */}
        {/* La progression se lit sans rien ouvrir : la forme et les charges. */}
        <div className={cn(COL.gestes, 'ml-auto flex justify-end')}>
          <MenuDeLigne nom={nom} signal={!!progression?.exceptions}>
            {fermer => <>
              {progression && onPatch && (
                <ItemDeMenu data-progression aria-label={t('base.ouvrirProgression', { nom })} icone={TrendingUp}
                            onClick={() => { fermer(); setProgressionOuverte(true); }}>
                  {t('base.progression')}
                  <span className="ml-auto font-mono text-[11px] text-muted-foreground">{progression.resume}</span>
                  {progression.exceptions > 0 && (
                    <span className="rounded-full bg-gold px-1.5 text-[10px] font-semibold leading-4 text-gold-foreground">{progression.exceptions}</span>
                  )}
                </ItemDeMenu>
              )}
              <ItemDeMenu icone={MessageSquare} onClick={() => { fermer(); setNoteOuverte(true); }}>{t('base.notePourLAthlete')}</ItemDeMenu>
              {onObjectif && (
                <ItemDeMenu aria-label={t("base.objectifDepuisLaLigne", { nom })} icone={Target} onClick={() => { fermer(); onObjectif(); }}>
                  {t("base.objectifDepuis")}
                </ItemDeMenu>
              )}
              {onDuplicate && (
                <ItemDeMenu aria-label={t("session.dupliquerLaLigne", { nom })} icone={Copy} onClick={() => { fermer(); onDuplicate(); }}>
                  {t("session.dupliquer")}
                </ItemDeMenu>
              )}
              <ItemDeMenu icone={Trash2} destructif onClick={() => { fermer(); onRemove(); }}>{t('session.supprimer')}</ItemDeMenu>
            </>}
          </MenuDeLigne>
          {progression && onPatch && (
            <ProgressionDuPrincipe p={p} semaines={semaines} disques={disques} onRegles={weekRules => onPatch({ weekRules })}
                                   ouverte={progressionOuverte} onOuverte={setProgressionOuverte} />
          )}
        </div>
      </div>
      {/* La progression, quand la section l'affiche : sous la rangée, pour ne rien
          prendre aux variantes ni au tempo. */}
      {voirProgression && progression && onPatch && (
        <div className="-mt-1 flex justify-end pb-1 pr-8">
          <ApercuDeProgression p={p} semaines={semaines} disques={disques} onOuvrir={() => setProgressionOuverte(true)} />
        </div>
      )}
      <ReposDuCluster format={p.format} clusterRest={p.clusterRest} onUpdate={onUpdate} />
      {(note || noteOuverte) && (
        <label className="flex max-w-2xl items-center gap-2 pb-2 pl-8">
          <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">{t('base.note')}</span>
          <input value={p.coachNote ?? ''} onChange={e => onUpdate('coachNote', e.target.value)} autoFocus={noteOuverte && !note}
            onBlur={() => setNoteOuverte(false)}
            className="h-7 min-w-0 flex-1 rounded-md bg-background/60 px-2 text-xs italic text-muted-foreground outline-none ring-1 ring-inset ring-border/70 focus:not-italic focus:text-foreground focus:ring-gold/70" />
        </label>
      )}
    </div>
  );
}

/** Les colonnes propres aux principes ; les autres sont celles des accessoires (`COL`). */
const COLP = {
  tier: 'w-[22px] shrink-0',
  variantes: 'min-w-[96px] flex-[2] basis-[96px]',
  assist: 'w-[88px] shrink-0',
  objectif: 'w-[56px] shrink-0',
} as const;

/** Les libellés des colonnes d'un mouvement, une fois : la rangée n'en porte plus. */
function EnteteDesPrincipes({ objectifSaisi }: { objectifSaisi: boolean }) {
  const { t } = useTranslation();
  const l = 'truncate text-[9.5px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70';
  return (
    <div aria-hidden className="hidden flex-wrap items-center gap-x-[5px] pl-6 md:flex">
      <span className={COLP.tier} />
      <span className={COL.nature} />
      <span className={cn(COLP.variantes, l)}>{t("session.variantes")}</span>
      <span className={cn(COL.format, l)}>{t("base.format")}</span>
      <span className={cn(COL.tempo, l)}>{t("session.tempo")}</span>
      <span className={cn(COL.series, l)}>{t("base.series")}</span>
      <span className="w-[10px]" />
      <span className={cn(COL.reps, l)}>{t("base.reps")}</span>
      <span className="w-[10px]" />
      <span className={cn(COL.charge, l)}>{t("session.charge")}</span>
      <span className={cn(COL.rpe, l, 'text-center')}>{t("base.rpe")}</span>
      <span className={cn(COL.repos, l)}>{t("session.repos")}</span>
      <span className={cn(COLP.assist, l)}>{t("base.assistAbrege")}</span>
      <span className={cn(COL.incr, l)}>{t("base.incrAbrege")}</span>
      {objectifSaisi && <span className={cn(COLP.objectif, l, 'text-gold/80')}>{t("base.objectifAbrege")}</span>}
      <span className={cn(COL.gestes, 'ml-auto')} />
    </div>
  );
}

/* ---- Ligne d'accessoire ---- */
function AccessoryRow({ a, lib, disques = [], jours, libelleDuJour, sortedRenforcement, dansUnGroupe = false, suiteDuGroupe, lettre, jourEnColonne = false, onUpdate, onSetKind, onRemove, onDuplicate, onObjectif }: {
  a: BaseAccessory; lib: CoachLib; disques?: readonly number[];
  /** Les jours du cycle — c'est la grille qui en décide, pas cette ligne. */
  jours: string[];
  /** Le jour tel qu'il s'affiche (« J2 · Mardi ») ; la valeur reste `J2`. */
  libelleDuJour: (day: string) => string;
  sortedRenforcement: string[];
  /** Membre d'un groupe : séries et repos se règlent dans le cadre du groupe, pas ici. */
  dansUnGroupe?: boolean;
  /** Ligne suivante d'un groupe : une descente de dropset reprend le nom de la première. */
  suiteDuGroupe: boolean;
  /** Sa place dans le groupe : A, B… */
  lettre?: string;
  /** Le jour en toutes lettres : seulement hors d'une section de jour (le
   *  brouillon). Dans la liste, l'en-tête du jour le dit déjà ; la ligne ne
   *  garde qu'une icône pour changer de jour. */
  jourEnColonne?: boolean;
  /** `string[]` pour le seul champ qui en porte : les variantes (FRE-33).
   *  Un champ de groupe (séries, repos, et le nom d'un dropset) va à tous les
   *  membres : c'est `updateAccessory` qui en décide, selon la nature. */
  onUpdate: (field: keyof BaseAccessory, value: string | null | string[] | boolean) => void;
  onSetKind: (kind: ExerciseKind) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
  /** Ouvre la fenêtre d'objectif pré-remplie depuis cette ligne. */
  onObjectif?: () => void;
}) {
  const { t } = useTranslation();
  const nature: NatureDeGroupe = natureDe(a);
  // Une descente de dropset porte le MÊME exercice : son nom se lit « ↑ ».
  const suiteDeDescentes = nature === 'dropset' && suiteDuGroupe;
  const locked = a.weightLocked;
  const nom = a.name || t("base.sansNom");
  const [noteOuverte, setNoteOuverte] = useState(false);
  const note = (a.coachNote ?? '').trim();
  const reposSaisi = !dansUnGroupe && leReposSeSaisit(nature);
  /* ⚠️ UNE RANGÉE PAR ACCESSOIRE. Les libellés vivent une fois, dans l'en-tête
     du jour (`EnteteDesAccessoires`) : chaque case porte son nom accessible,
     et les largeurs fixes de `COL` alignent les rangées entre elles. */
  return (
    <div data-ligne-de-trame data-jour={a.day} className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-[5px] gap-y-1 py-1.5">
        <div className={cn(COL.nom, 'flex items-center gap-2')}>
          {lettre && <span aria-hidden className="w-3 shrink-0 font-mono text-[11px] text-gold/80">{lettre}</span>}
          <label className="flex min-w-0 items-center gap-1">
            <span className="sr-only">{t("session.mouvement")}</span>
            {suiteDeDescentes
              ? <span className="text-sm text-muted-foreground" title={t("session.definiSurLaPremiereLigneDuGroupe")}>↑</span>
              : <select value={a.name ?? ''} onChange={e => onUpdate('name', e.target.value)}
                        className={cn('h-8 w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent text-[13.5px] font-medium tracking-[0.03em] outline-none',
                          !a.name && 'text-muted-foreground')}>
                  <option value="">{t('base.choisirTiret')}</option>{(a.name && !sortedRenforcement.includes(a.name) ? [a.name, ...sortedRenforcement] : sortedRenforcement).map(m => <option key={m} value={m}>{m}</option>)}
                </select>}
          </label>
        </div>
        {jourEnColonne && (
          <select value={a.day} onChange={e => onUpdate('day', e.target.value)} aria-label={t("base.jour")}
                  className={cn(COL.jour, CASE_TEXTE, 'font-medium')} style={{ color: couleurDuJour(a.day) }}>
            {jours.map(d => <option key={d} value={d}>{libelleDuJour(d)}</option>)}
          </select>
        )}
        <NatureEnIcone kind={a.kind} libelle={a.name || t('base.cetAccessoire')} onChange={onSetKind} />
        <div className={COL.variantes}>
          <ComboboxMultiple values={a.variant} options={lib.variantes} max={MAX_VARIANTES} pastilles
            label={t("session.variantes")} placeholder="—"
            className={cn('h-8 min-h-8 w-full border-transparent bg-foreground/[0.035] hover:bg-foreground/[0.07] px-1.5 hover:border-border', VARIANTES_LEGENDE)}
            onCommit={v => onUpdate('variant', v)} />
        </div>
        <ChampFormat format={a.format} clusterMode={a.clusterMode} formats={lib.formats} onUpdate={onUpdate} />
        <span className={COL.tempo}>
          <ListInput value={a.tempo} options={lib.tempos} onChange={v => onUpdate('tempo', v)} ariaLabel={t("session.tempo")}
            className="h-8 w-full rounded-md border-transparent bg-foreground/[0.035] hover:bg-foreground/[0.07] px-1.5 font-mono text-xs hover:border-border" />
        </span>

        <div className="flex items-center gap-1">
          {dansUnGroupe
            ? <span className={cn(COL.series, 'text-center text-xs text-muted-foreground/40')} title={t("session.definiSurLaPremiereLigneDuGroupe")}>↑</span>
            : <span className={cn(BOITE_BASE, COL.series)}><Saisie value={a.sets} onChange={v => onUpdate('sets', v)} w={38} ariaLabel={t("base.series")} /></span>}
          <Signe>×</Signe>
          <span className={cn(BOITE_BASE, COL.reps)}>
            <Saisie value={a.reps} onChange={v => onUpdate('reps', v)} w={40} ariaLabel={t("base.reps")} />
            <select value={a.repsUnit === 'sec' ? 'sec' : 'count'} onChange={e => onUpdate('repsUnit', e.target.value)}
                    aria-label={t("base.unite")}
                    className="h-full cursor-pointer appearance-none bg-transparent pr-1.5 text-[10px] text-muted-foreground outline-none">
              <option value="count">rep</option>
              <option value="sec">sec</option>
            </select>
          </span>
          <Signe>@</Signe>
          <span className={cn(BOITE_BASE, COL.charge, locked && 'ring-gold/50')}>
            <Saisie value={a.weight} onChange={v => onUpdate('weight', v)} w={40} align="right" placeholder="—" ariaLabel={t("session.charge")} />
            <span className="px-1 text-[10px] text-muted-foreground">kg</span>
            <Cadenas locked={locked} onToggle={() => onUpdate('weightLocked', !locked)} />
          </span>
        </div>
        <span className={cn(BOITE_BASE, COL.rpe)}>
          <select value={a.aimedRPE ?? ''} onChange={e => onUpdate('aimedRPE', e.target.value)} aria-label={t("base.rpe")}
                  className={cn('h-full w-full cursor-pointer appearance-none bg-transparent text-center font-mono text-[13px] outline-none [text-align-last:center]', !a.aimedRPE && 'text-muted-foreground/60')}>
            {AIMED_RPE_OPTIONS.map(o => <option key={o} value={o}>{o || '—'}</option>)}
          </select>
        </span>
        {/* Un dropset n'a PAS de repos entre ses descentes : c'est sa définition,
            pas un réglage à zéro (FRE-36). Dans un groupe, le repos est celui du tour. */}
        {reposSaisi
          ? <span className={cn(BOITE_BASE, COL.repos)}><Saisie value={a.rest ?? ''} onChange={v => onUpdate('rest', v.trim())} w={52} placeholder={t('session.reposLibre')} ariaLabel={t("session.repos")} /></span>
          : <span className={cn(COL.repos, 'text-center text-xs text-muted-foreground/40')}>{dansUnGroupe ? '↑' : '—'}</span>}
        {/* L'ÉLASTIQUE, comme sur un principe : le kiné n'a que des accessoires,
            et la résistance élastique est son outil courant. */}
        <span className={cn(BOITE_BASE, COLP.assist, 'pr-0.5')}>
          <span className="min-w-0 flex-1">
            <ListInput value={a.assistance} options={lib.assistances} onChange={v => onUpdate('assistance', v)} ariaLabel={t("base.assistAbrege")}
              className="h-full w-full border-0 bg-transparent px-1.5 font-mono text-[12px]" />
          </span>
          {(a.assistance ?? '').trim() && (
            <SensElastique compacte resiste={!!a.assistanceResiste} onChange={v => onUpdate('assistanceResiste', v)} />
          )}
        </span>
        <span className={cn(COL.incr, 'flex items-center gap-0.5')}>
          <span className={cn(BOITE_BASE, 'flex-1')}>
            <Saisie value={a.increment ?? ''} onChange={v => onUpdate('increment', v)} w={36} placeholder="—" ariaLabel={t("base.incrAbrege")} />
            <select value={a.incrementUnit ?? ''} onChange={e => onUpdate('incrementUnit', e.target.value)} aria-label={t("base.unite")}
                    className="h-full cursor-pointer appearance-none bg-transparent pr-1.5 text-[10px] text-muted-foreground outline-none">
              {INCREMENT_UNITS.map(u => <option key={u} value={u ?? ''}>{libelleDUnite(u, a.repsUnit)}</option>)}
            </select>
          </span>
          <AvertissementDisques increment={a.increment} unite={a.incrementUnit} mouvement={a.name} disques={disques} />
        </span>
        <div className={cn(COL.gestes, 'ml-auto flex justify-end')}>
          <MenuDeLigne nom={nom}>
            {fermer => <>
              <ItemDeMenu icone={MessageSquare} onClick={() => { fermer(); setNoteOuverte(true); }}>{t('base.notePourLAthlete')}</ItemDeMenu>
              {onObjectif && (
                <ItemDeMenu aria-label={t("base.objectifDepuisLaLigne", { nom })} icone={Target} onClick={() => { fermer(); onObjectif(); }}>
                  {t("base.objectifDepuis")}
                </ItemDeMenu>
              )}
              {onDuplicate && (
                <ItemDeMenu aria-label={t("session.dupliquerLaLigne", { nom })} icone={Copy} onClick={() => { fermer(); onDuplicate(); }}>
                  {t("session.dupliquer")}
                </ItemDeMenu>
              )}
              {!jourEnColonne && <>
                <span className="mt-1 border-t border-border/60 px-2.5 pb-1 pt-2 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
                  <CalendarDays aria-hidden className="mr-1.5 inline h-3 w-3" />{t("base.jour")}
                </span>
                <div className="flex flex-wrap gap-1 px-2 pb-1.5">
                  {jours.map(d => (
                    <button key={d} type="button" aria-pressed={d === a.day} onClick={() => { fermer(); onUpdate('day', d); }}
                            title={libelleDuJour(d)}
                            className={cn('h-7 min-w-9 rounded-md px-1.5 font-mono text-[11px] ring-1 ring-inset transition-colors',
                              d === a.day ? 'bg-accent ring-border' : 'ring-transparent hover:ring-border')}
                            style={{ color: couleurDuJour(d) }}>
                      {d}
                    </button>
                  ))}
                </div>
              </>}
              <ItemDeMenu icone={Trash2} destructif onClick={() => { fermer(); onRemove(); }}>{t('session.supprimer')}</ItemDeMenu>
            </>}
          </MenuDeLigne>
        </div>
      </div>
      <ReposDuCluster format={a.format} clusterRest={a.clusterRest} onUpdate={onUpdate} />
      {/* La note pour l'athlète : sous la rangée, seulement quand elle existe. */}
      {(note || noteOuverte) && (
        <label className="flex max-w-2xl items-center gap-2 pb-2 pl-5">
          <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">{t('base.note')}</span>
          <input value={a.coachNote ?? ''} onChange={e => onUpdate('coachNote', e.target.value)} autoFocus={noteOuverte && !note}
            onBlur={() => setNoteOuverte(false)}
            className="h-7 min-w-0 flex-1 rounded-md bg-background/60 px-2 text-xs italic text-muted-foreground outline-none ring-1 ring-inset ring-border/70 focus:not-italic focus:text-foreground focus:ring-gold/70" />
        </label>
      )}
    </div>
  );
}

/** Le FORMAT d'une ligne et son motif, dans une seule case : « EMOM 90 »,
 *  « CLUSTER 1/1/1 ». Sans format, un tiret. */
function ChampFormat({ format, clusterMode, formats, onUpdate }: {
  format: string | null; clusterMode: string | null; formats: string[];
  onUpdate: (field: 'format' | 'clusterMode', value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <span className={cn(COL.format, 'flex h-8 items-center rounded-lg', format && 'bg-foreground/[0.07] hover:bg-foreground/[0.1] ring-1 ring-inset ring-border/60 focus-within:ring-gold/70')}>
      <select value={format ?? ''} onChange={e => onUpdate('format', e.target.value)} aria-label={t("base.format")}
              className={cn(CASE_TEXTE, 'min-w-0 flex-1 hover:ring-0 focus:ring-0', format ? 'bg-transparent font-mono text-[11px] hover:bg-transparent' : 'text-muted-foreground/60')}>
        <option value="">—</option>{formats.map(f => <option key={f} value={f}>{f}</option>)}
      </select>
      {format && (
        <input value={clusterMode ?? ''} onChange={e => onUpdate('clusterMode', e.target.value)}
               placeholder={format === 'CLUSTER' ? '1/1/1' : '120'} aria-label={t("session.motifDuFormat")}
               className="h-full w-10 shrink-0 bg-transparent pr-1.5 text-right font-mono text-[12px] text-gold outline-none placeholder:text-muted-foreground/50" />
      )}
    </span>
  );
}

/** Le repos entre deux clusters : sous la rangée, le seul réglage qui n'y tient pas. */
function ReposDuCluster({ format, clusterRest, onUpdate }: {
  format: string | null; clusterRest: string | null;
  onUpdate: (field: 'clusterRest', value: string) => void;
}) {
  const { t } = useTranslation();
  if (format !== 'CLUSTER') return null;
  return (
    <label className="flex items-center gap-1.5 pb-2 pl-8">
      <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">{t("session.reposDuCluster")}</span>
      <input value={clusterRest ?? ''} onChange={e => onUpdate('clusterRest', e.target.value)} placeholder="15s"
             className="h-7 w-14 rounded-md bg-background/70 px-1.5 text-center font-mono text-[11px] outline-none ring-1 ring-inset ring-border/80 focus:ring-gold/70" />
    </label>
  );
}

/** Un switch qui glisse, doré quand il est allumé (`<input type="checkbox" role="switch">`). */
const SWITCH = 'h-[18px] w-8 shrink-0 cursor-pointer appearance-none rounded-full border border-border bg-muted transition-colors '
  + 'before:block before:h-3.5 before:w-3.5 before:translate-x-px before:translate-y-px before:rounded-full before:bg-muted-foreground before:transition-transform '
  + 'checked:border-gold checked:bg-gold checked:before:translate-x-[15px] checked:before:bg-gold-foreground focus-visible:outline-2 focus-visible:outline-gold';

/** Un interrupteur d'en-tête de section : un vrai switch qui glisse, doré
 *  quand il est allumé. */
function Interrupteur({ actif, onBasculer, title, children }: {
  actif: boolean; onBasculer: () => void; title?: string; children: React.ReactNode;
}) {
  return (
    <label title={title} className={cn('flex cursor-pointer items-center gap-2 text-[11px] transition-colors', actif ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}>
      {children}
      <input type="checkbox" role="switch" checked={actif} onChange={onBasculer}
        className={SWITCH} />
    </label>
  );
}

/** La NATURE d'une ligne (FRE-10), en icône : haltère, flamme, cœur. La liste
 *  du navigateur est posée dessus, transparente ; le survol dit la nature. */
const ICONE_DE_NATURE = { training: Dumbbell, warmup: Flame, rehab: HeartPulse } as const;
const TON_DE_NATURE = {
  training: 'text-muted-foreground/60 hover:text-foreground',
  warmup: 'text-[var(--warning)]',
  rehab: 'text-success',
} as const;
function NatureEnIcone({ kind, libelle, onChange }: {
  kind: ExerciseKind | null | undefined; libelle: string; onChange: (kind: ExerciseKind) => void;
}) {
  const { t } = useTranslation();
  const actuelle = kind && kind in ICONE_DE_NATURE ? kind : 'training';
  const Icone = ICONE_DE_NATURE[actuelle];
  // Ce que le visiteur peut DONNER comme nature, plus celle que la ligne porte
  // déjà : le coach ne propose pas « kiné », mais une ligne kiné reste lisible.
  const naturesEcrites = useContext(NaturesDeLaTrame);
  const offertes = new Set<ExerciseKind>([...naturesOffertes(naturesEcrites), actuelle]);
  const LIBELLES = { training: "base.entrainementCourt", warmup: "base.echauffementCourt", rehab: "base.kine" } as const;
  return (
    <label title={libelleKind(actuelle, t)}
           className={cn(COL.nature, 'relative flex h-7 cursor-pointer items-center justify-center rounded-md hover:bg-accent focus-within:ring-1 focus-within:ring-gold/60', TON_DE_NATURE[actuelle])}>
      <Icone aria-hidden className="h-3.5 w-3.5" />
      <select value={actuelle} onChange={e => onChange(e.target.value as ExerciseKind)}
              aria-label={t("base.natureDe", { libelle })}
              className="absolute inset-0 cursor-pointer appearance-none opacity-0">
        {(["training", "warmup", "rehab"] as const).filter(k => offertes.has(k)).map(k => (
          <option key={k} value={k}>{t(LIBELLES[k])}</option>
        ))}
      </select>
    </label>
  );
}


/** Le MENU d'une ligne (⋮) : tout ce qui n'est pas la prescription. Un point
 *  doré signale ce qui s'y cache (des exceptions de progression). */
function MenuDeLigne({ nom, signal = false, children }: {
  nom: string; signal?: boolean; children: (fermer: () => void) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const [ouvert, setOuvert] = useState(false);
  return (
    <PopoverPrimitive.Root open={ouvert} onOpenChange={setOuvert}>
      <PopoverPrimitive.Trigger asChild>
        <button type="button" aria-label={t('base.optionsDeLaLigne', { nom })} title={t('base.optionsDeLaLigne', { nom })}
                className={cn('relative flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-accent hover:text-foreground',
                  ouvert && 'bg-accent text-foreground')}>
          <EllipsisVertical className="h-4 w-4" />
          {signal && <span aria-hidden className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-gold" />}
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content align="end" sideOffset={4}
          className="z-50 flex min-w-56 flex-col rounded-lg border border-border bg-card p-1 shadow-xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95 ease-ui duration-150">
          {children(() => setOuvert(false))}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function ItemDeMenu({ icone: Icone, destructif = false, children, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icone: React.ComponentType<{ className?: string }>; destructif?: boolean; 'data-progression'?: boolean;
}) {
  return (
    <button type="button" {...props}
      className={cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-left text-xs transition-colors',
        destructif ? 'mt-1 text-destructive hover:bg-destructive/15' : 'text-foreground hover:bg-accent', className)}>
      <Icone className={cn('h-3.5 w-3.5 shrink-0', destructif ? '' : 'text-muted-foreground')} />
      {children}
    </button>
  );
}

/** Les largeurs des colonnes d'une rangée d'accessoire, partagées avec l'en-tête du jour. */
const COL = {
  nom: 'w-[148px] shrink-0',
  jour: 'w-[70px] shrink-0',
  nature: 'w-[28px] shrink-0',
  variantes: 'min-w-[80px] flex-[2] basis-[80px]',
  format: 'w-[76px] shrink-0',
  tempo: 'min-w-[72px] flex-1 basis-[72px]',
  series: 'w-[38px] shrink-0',
  reps: 'w-[64px] shrink-0',
  charge: 'w-[92px] shrink-0',
  rpe: 'w-[44px] shrink-0',
  repos: 'w-[50px] shrink-0',
  incr: 'w-[76px] shrink-0',
  gestes: 'w-[28px] shrink-0',
} as const;

/** La boîte en creux d'une saisie, sans libellé au-dessus. */
const BOITE_BASE = 'flex h-8 items-center rounded-lg bg-foreground/[0.07] hover:bg-foreground/[0.1] ring-1 ring-inset ring-border/60 focus-within:ring-gold/70';
/** Un réglage qui se lit comme du texte : la case n'apparaît qu'au survol. */
const CASE_TEXTE = 'h-8 cursor-pointer appearance-none truncate rounded-md bg-foreground/[0.035] hover:bg-foreground/[0.07] px-1 text-xs outline-none hover:ring-1 hover:ring-inset hover:ring-border/80 focus:ring-1 focus:ring-inset focus:ring-gold/70';
/** Les variantes se lisent comme une légende, pas comme des étiquettes. */
const VARIANTES_LEGENDE = '[&_span.rounded-full]:bg-transparent [&_span.rounded-full]:px-0 [&_span.rounded-full]:pr-1.5 [&_span.rounded-full]:font-mono [&_span.rounded-full]:text-[10.5px] [&_span.rounded-full]:font-normal [&_span.rounded-full]:lowercase [&_span.rounded-full]:text-muted-foreground';

/** Les libellés des colonnes, une fois par jour : la rangée n'en porte plus.
 *  `jourEnColonne` : la rangée porte aussi son jour (le nouvel accessoire). */
function EnteteDesAccessoires({ jourEnColonne = false, className }: { jourEnColonne?: boolean; className?: string }) {
  const { t } = useTranslation();
  const l = 'truncate text-[9.5px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70';
  return (
    <div aria-hidden className={cn('hidden flex-wrap items-center gap-x-[5px] pl-6 pr-3 md:flex', className)}>
      <span className={cn(COL.nom, l)}>{t("session.mouvement")}</span>
      {jourEnColonne && <span className={cn(COL.jour, l)}>{t("base.jour")}</span>}
      <span className={COL.nature} />
      <span className={cn(COL.variantes, l)}>{t("session.variantes")}</span>
      <span className={cn(COL.format, l)}>{t("base.format")}</span>
      <span className={cn(COL.tempo, l)}>{t("session.tempo")}</span>
      <span className={cn(COL.series, l)}>{t("base.series")}</span>
      <span className="w-[10px]" />
      <span className={cn(COL.reps, l)}>{t("base.reps")}</span>
      <span className="w-[10px]" />
      <span className={cn(COL.charge, l)}>{t("session.charge")}</span>
      <span className={cn(COL.rpe, l, 'text-center')}>{t("base.rpe")}</span>
      <span className={cn(COL.repos, l)}>{t("session.repos")}</span>
      <span className={cn(COLP.assist, l)}>{t("base.assistAbrege")}</span>
      <span className={cn(COL.incr, l)}>{t("base.incrAbrege")}</span>
      <span className={COL.gestes} />
    </div>
  );
}








/* ---- Une ligne de trame : une rangée, les libellés dans l'en-tête de sa section. ---- */

/** Une rangée de principe teintée par son tier : un dégradé, jamais une case. */
const TIER_RANGEE = {
  1: 'bg-gradient-to-r from-gold/[0.06] via-transparent to-transparent',
  2: 'bg-gradient-to-r from-block-accumulation/[0.06] via-transparent to-transparent',
  3: 'bg-gradient-to-r from-block-deload/[0.05] via-transparent to-transparent',
} as const;
const tierDe = (p: Principle): 1 | 2 | 3 | null => (p.tier === 1 || p.tier === 2 || p.tier === 3 ? p.tier : null);

/** La médaille du tier : le chiffre y reste écrit, la couleur n'est jamais la seule information. */
const TIER_MEDAILLE = {
  1: 'bg-gold/15 text-gold ring-1 ring-inset ring-gold/60 shadow-[0_0_14px_color-mix(in_oklab,var(--gold)_22%,transparent)]',
  2: 'bg-block-accumulation/15 text-block-accumulation ring-1 ring-inset ring-block-accumulation/60 shadow-[0_0_14px_color-mix(in_oklab,var(--block-accumulation)_20%,transparent)]',
  3: 'border border-dashed border-muted-foreground/60 bg-foreground/5 text-muted-foreground',
} as const;



function Saisie({ value, onChange, w, placeholder, grand = false, align = 'center', ariaLabel }: {
  value: string | null; onChange: (v: string) => void; w: number; placeholder?: string;
  grand?: boolean; align?: 'center' | 'right'; ariaLabel?: string;
}) {
  return (
    <input value={value ?? ''} onChange={e => onChange(e.target.value)} style={{ width: w }} placeholder={placeholder}
      aria-label={ariaLabel}
      className={cn('h-full bg-transparent px-1 font-mono outline-none placeholder:text-muted-foreground/50',
        grand ? 'text-sm font-medium' : 'text-[13px]', align === 'right' ? 'text-right' : 'text-center')} />
  );
}

/** Le séparateur de la prescription : `×` entre séries et reps, `@` avant la charge. */
const Signe = ({ children }: { children: React.ReactNode }) => (
  <span aria-hidden className="flex h-8 items-center text-sm text-muted-foreground/50">{children}</span>
);

/** Le cadenas de la charge : verrouillée, elle ne progresse pas. */
function Cadenas({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={onToggle} aria-pressed={locked}
      title={locked ? t('misc.unlockLoad') : t('misc.lockLoad')}
      className={cn('mr-0.5 flex h-6 w-6 items-center justify-center rounded-md transition-colors',
        locked ? 'bg-gold/15 text-gold' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
      {locked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
    </button>
  );
}



/** Input + datalist (suggestions de la lib, valeur libre autorisée). */
function ListInput({ value, options, onChange, w, className, style, ariaLabel }: {
  value: string | null; options: string[]; onChange: (v: string) => void; w?: number;
  className?: string; style?: React.CSSProperties; ariaLabel?: string;
}) {
  const id = useId();
  return (
    <>
      <input list={id} value={value ?? ''} onChange={e => onChange(e.target.value)} style={style ?? (w ? { width: w } : undefined)} aria-label={ariaLabel}
        className={cn("h-7 rounded-md border border-border bg-background px-1.5 text-xs outline-none focus:border-gold", className)} />
      <datalist id={id}>{options.map(o => <option key={o} value={o} />)}</datalist>
    </>
  );
}

/** Un incrément en kilos qui ne se charge pas avec les disques de la salle de
 *  l'athlète : un rappel, rien n'est corrigé (`lib/disques`). L'info-bulle de
 *  l'app, pas le `title` du navigateur : elle s'ouvre tout de suite, au clavier
 *  comme à la souris. */
function AvertissementDisques({ increment, unite, mouvement, disques }: {
  increment?: string | null; unite?: string | null; mouvement?: string | null; disques: readonly number[];
}) {
  const { t } = useTranslation();
  const kg = Number((increment ?? '').trim().replace(',', '.'));
  // Une unité VIDE vaut des kilos : c'est le défaut de la génération.
  if ((unite && unite !== 'kg') || !(increment ?? '').trim() || Number.isNaN(kg)
      || incrementChargeable(kg, disques, mouvement ?? '')) return null;
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label={t('disques.nonChargeableCourt')}
                  className="ml-1 flex h-7 w-7 items-center justify-center rounded-md text-warning hover:bg-warning/10">
            <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="rounded-lg border border-warning/30 bg-card px-3 py-2 text-foreground shadow-lg">
          <p className="text-xs font-medium">{t('disques.nonChargeableCourt')}</p>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
            {t('disques.sesDisques')}
            {disques.map(d => (
              <span key={d} className="rounded border border-border px-1 font-mono text-[11px] text-foreground">
                {String(d).replace('.', ',')}
              </span>
            ))}
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

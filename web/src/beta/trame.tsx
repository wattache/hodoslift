import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import './trame.css';
import { useApercuSemaine } from '@/api/hooks/use-apercu-semaine';
import { useCreateLibraryEntry } from '@/api/hooks/use-library';
import { useProposition } from '@/api/hooks/use-proposition';
import type { BaseAccessory, BlockBase, BlockEditing, BlockObjective, DayTiers, ExerciseEditing, ExerciseKind, Principle, ProposalTurn, SessionEditing, TrameProposal, WeekDiff } from '@/api/types';
import { phrase } from '@/components/training/block-objectives-editor';
import { DescriptionDeTrame } from '@/components/training/description-de-trame';
import { ObjectifDialog } from '@/components/training/objectif-dialog';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { exercicesDeLaTrame, type CoachLib } from '@/lib/coach-lib';
import { CYCLE_MAX, CYCLE_MIN, joursDuCycle, mouvementsDeLaTrame, nomDuJour, normaliseDaySplit, rangDeCycle, sansNomsDeSemaine, versJourDeCycle } from '@/lib/constants';
import { addDays } from '@/lib/dates';
import { dupliquerAccessoire, dupliquerPrincipe } from '@/lib/dupliquer-base';
import { propositionSuivante, toursAEnvoyer } from '@/lib/echange-de-trame';
import { createEmptyBlockBase } from '@/lib/exercise';
import { kindToWrite } from '@/lib/exercise-kind';
import { champsDeGroupe, estChronometre, leReposSeSaisit, natureDe, type NatureDeGroupe } from '@/lib/groupe';
import { natureDeLigne, naturesOffertes } from '@/lib/natures';
import { chargesParSemaine, departPourObjectif, semainesDuBloc } from '@/lib/objectif-de-base';
import { memeLien, objectifDepuisLaLigne, progressionSurSemaines } from '@/lib/objectif-depuis-ligne';
import { ditLaLigne, estVisable, objectifsAvec, objectifsPortes, objectifsSuivis } from '@/lib/objectifs-des-lignes';
import { orderedPrincipaux } from '@/lib/principaux';
import { datesDeS1 } from '@/lib/program-selection';
import { useEnLigne } from '@/lib/reseau';
import { nomsDesChamps, resumeDeLEcart } from '@/lib/resume-de-l-ecart';
import { toastSaveError } from '@/lib/save-error';
import { useLocalStorageState } from '@/lib/storage';
import { Champ, FenetreTexte, Menu, plur, Seg, Vide } from './briques';
import { souleve, TitreDeGroupe } from './colonnes';
import { court, long } from './dates';
import { Ic } from './icones';
import { ensuite, picDe, teinte, uniteDe, vg } from './progression';
import { groupes, kg, mmss, nomEx, precisions, volume } from './seance';
import { ditObjectif, FicheDePrincipale, type RolesParJour } from './trame-fiche';
import { enMots, FeuilleDeLigne, Ligne, Pastille, PrecisionsDeTrame, ROLES, TeteDeGroupeDeTrame, type Entrees, type Patch, type Role } from './trame-lignes';

const SEMAINES_MAX = 16;
const gidDe = (a: BaseAccessory) => (a.groupId ?? '').trim();
/** Ce que porte une ligne neuve : tout vide, aucune valeur devinée. */
const LIGNE_VIDE = {
  id: '', variant: [], format: '', clusterMode: '', clusterRest: '', tempo: '', sets: '', reps: '', repsUnit: 'count' as const,
  weight: '', weightLocked: false, assistanceResiste: false, rest: '', aimedRPE: '', assistance: '', coachNote: '', increment: '', incrementUnit: 'kg' as const,
};
const lisible = (b: BlockBase): BlockBase => ({
  ...b,
  daySplit: b.daySplit.map(d => ({ ...d, day: versJourDeCycle(d.day) })),
  accessories: (b.accessories ?? []).map(a => ({ ...a, day: versJourDeCycle(a.day) })),
});
const dureeDuCycle = (jours: DayTiers[]) => joursDuCycle(Math.max(jours.length, ...jours.map(d => rangDeCycle(d.day)).filter(r => r !== Number.MAX_SAFE_INTEGER))).length;
/** Un groupe à un seul membre n'en est plus un. */
const sansGroupesSeuls = (L: BaseAccessory[]) => L.map(a => (gidDe(a) && L.filter(x => gidDe(x) === gidDe(a)).length === 1 ? { ...a, groupId: '' } : a));

interface Props {
  /** L'en-tête de l'entraînement : la trame y pose son bouton. */
  entete: (actions?: ReactNode) => ReactNode;
  naturesEcrites: ReadonlySet<ExerciseKind>; domaine: 'coach' | 'kine'; blockLabel: string;
  programId: string | null | undefined; blockId: string; base: BlockBase | undefined; lib: CoachLib; canGenerate: boolean;
  /** Les objectifs partent avec la trame qui les change ; `null`, ils n'ont pas bougé. */
  onChange: (base: BlockBase, objectifs: BlockObjective[] | null) => void; onGenerate: () => void; onReporter: (base: BlockBase, numero: number) => Promise<boolean>;
  hasPendingWrites: () => boolean; pastBlocks: BlockEditing[]; disques?: readonly number[];
  objectifs: BlockObjective[]; onAjouterObjectif?: (o: BlockObjective) => void; onModifierObjectif?: (i: number, o: BlockObjective) => void;
}

/** Rien n'y est encore posé. Le serveur rend toujours une trame, vide pour un bloc neuf. */
const estVierge = (b: BlockBase) => !b.principles?.length && !b.accessories?.length && !b.s1StartDate && !b.daySplit?.some(j => Object.keys(j.tiers ?? {}).length > 0);

const SANS_DISQUE: readonly number[] = [];
type Lecture = 'jour' | 'mouvement';
const estLecture = (v: unknown): v is Lecture => v === 'jour' || v === 'mouvement';
/** Une ligne de la trame : sa famille et son rang. */
type Ref = `p${number}` | `a${number}`;

/** La place que la trame a vraiment : c'est elle, menu ouvert ou non, qui dit tableau ou téléphone. */
function useLargeur() {
  const [l, setL] = useState(() => window.innerWidth);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const o = new ResizeObserver(([e]) => setL(e.contentRect.width));
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [l, el, setEl] as const;
}

/** La semaine type du bloc : quel mouvement quel jour, à quelle charge, et ce qui monte ensuite.
 *
 *  Le brouillon vit ici, chaque geste s'enregistre ; la semaine, elle, ne bouge
 *  qu'au bouton — générer, ou reporter. Le kiné n'y voit et n'y écrit que ses lignes. */
export function Trame({ entete, naturesEcrites, domaine, blockLabel, programId, blockId, base, lib, canGenerate, onChange, onGenerate, onReporter, hasPendingWrites, pastBlocks, disques = SANS_DISQUE, objectifs, onAjouterObjectif, onModifierObjectif }: Props) {
  const { t } = useTranslation();
  const confirmer = useConfirm();
  const enLigne = useEnLigne();
  const kine = domaine === 'kine';
  const [draft, setDraft] = useState<BlockBase>(() => lisible(base ?? createEmptyBlockBase()));
  const [partie, setPartie] = useState(false);
  const semee = useRef(base);
  useEffect(() => {
    if (base === semee.current) return;
    semee.current = base;
    // Une frappe en route : ce qui revient du serveur est plus vieux qu'elle.
    if (!hasPendingWrites()) setDraft(lisible(base ?? createEmptyBlockBase()));
  }, [base, hasPendingWrites]);

  // La trame proposée d'après une description. Tout geste sur la grille la ferme.
  const [proposition, setProposition] = useState<TrameProposal | null>(null);
  const [echange, setEchange] = useState<ProposalTurn[]>([]);
  const tour = useRef(0);
  const fermerLaProposition = () => { tour.current += 1; setProposition(null); setEchange([]); };

  const mouvements = useMemo(() => mouvementsDeLaTrame(draft.daySplit, draft.selectedPrincipaux ?? orderedPrincipaux(lib.principaux)), [draft.daySplit, draft.selectedPrincipaux, lib.principaux]);
  const cycle = dureeDuCycle(draft.daySplit);
  const jours = useMemo(() => normaliseDaySplit(draft.daySplit, mouvements, cycle), [draft.daySplit, mouvements, cycle]);
  const { principles } = draft;
  const accessories = draft.accessories ?? [];
  const semaines = semainesDuBloc(draft);
  const portes = useMemo(() => objectifsPortes(principles, objectifs, semaines), [principles, objectifs, semaines]);
  /** Enregistre la trame, et les objectifs que le geste emmène : `vise` pose ou retire celui d'une ligne. */
  const poser = (b: BlockBase, { vise, remplacee }: { vise?: [number, boolean]; remplacee?: boolean } = {}) => {
    fermerLaProposition();
    const suivis = kine ? null : objectifsSuivis(principles, b.principles, objectifs, semaines, { ensuite: semainesDuBloc(b), garder: remplacee });
    // Un objectif retiré ou refusé à la main : les primaires de ce bloc ne le redeviennent plus d'eux-mêmes.
    const auto = vise && !vise[1] ? false : b.autoObjectives;
    const suite = auto === b.autoObjectives ? b : { ...b, autoObjectives: auto };
    setDraft(suite);
    onChange(suite, vise ? objectifsAvec(b.principles, vise[0], vise[1], suivis ?? objectifs, semainesDuBloc(b)) : suivis);
  };
  const ecrire = (patch: Partial<BlockBase>, vise?: [number, boolean]) => poser({ ...draft, daySplit: jours, principles, ...patch }, { vise });

  // Une ligne neuve reçoit son identifiant après coup : la clé est son rang, pour ne pas
  // perdre une saisie en cours. Ajouter, retirer ou déplacer change la forme, donc les clés.
  const [forme, setForme] = useState(0);
  const [feuille, setFeuille] = useState<Ref | null>(null);
  const [fiche, setFiche] = useState<Ref | null>(null);
  const [neuve, setNeuve] = useState<{ depart: Principle; jour?: string } | null>(null);
  const fermer = () => { setFeuille(null); setFiche(null); };
  const restructurer = (patch: Partial<BlockBase>) => { setForme(n => n + 1); fermer(); ecrire(patch); };

  const [reports, setReports] = useState(0);
  const [application, setApplication] = useState(false);
  const montree = proposition?.base ?? draft;
  const possibles = naturesOffertes(naturesEcrites);
  const apercu = useApercuSemaine(montree, blockId, programId, proposition ? draft : null, reports, possibles);
  const aJour = !!apercu && apercu.pour === montree;
  const visee = kine ? 1 : apercu?.targetWeek ?? 1;

  /* ── Lire : par jour ou par mouvement ── */
  const [lecture, setLecture] = useLocalStorageState<Lecture>('hodos-beta-trame-lecture', 'jour', estLecture);
  const parMouvement = !kine && lecture === 'mouvement';
  const [largeur, racine, poserLaRacine] = useLargeur();
  const tel = largeur < 860;
  const toutes = semaines <= 6 && largeur >= 780 + 54 * (semaines - 1);
  const colonnesDeSemaines = toutes ? Array.from({ length: semaines - 1 }, (_, k) => k + 2) : semaines > 1 ? [semaines] : [];
  const [montre, setMontre] = useState<Ref | null>(null);
  useEffect(() => {
    if (!montre || !racine) return;
    racine.querySelector(`[data-l="${montre}"]`)?.scrollIntoView({ block: 'center' });
    const m = setTimeout(() => setMontre(null), 1400);
    return () => clearTimeout(m);
  }, [montre, racine, lecture]);

  /* ── Le cycle ── */
  const nomDe = (d: { day: string; label?: string | null }) => nomDuJour(d, cycle);
  /** Une colonne n'a pas la place d'un « Mercredi » ; un nom donné à la main, lui, reste entier. */
  const courtDe = (d: DayTiers) => (cycle === 7 && !d.label ? nomDe(d).slice(0, 3) : nomDe(d));
  /** Dans une phrase, un jour de la semaine n'a pas de majuscule. */
  const ditLe = (d: DayTiers) => (cycle === 7 && !d.label ? nomDe(d).toLowerCase() : nomDe(d));
  const [jourNomme, setJourNomme] = useState<DayTiers | null>(null);
  const renommerLeJour = (day: string, nom: string) => ecrire({ daySplit: jours.map(d => (d.day !== day ? d : nom ? { ...d, label: nom } : { day: d.day, tiers: d.tiers })) });
  /** Les jours une fois ce mouvement posé à ces rôles. */
  const avecRoles = (m: string, R: RolesParJour) => jours.map(d => {
    const tiers = { ...d.tiers };
    const r = R[d.day];
    if (r) tiers[m] = r; else delete tiers[m];
    return { ...d, tiers };
  });
  const rolesDe = (m: string): RolesParJour => Object.fromEntries(jours.map(d => [d.day, d.tiers[m]]));
  // La semaine 1 s'allonge ou se raccourcit avec le cycle, sans finir avant d'avoir commencé.
  const finDecalee = (n: number): Partial<BlockBase> => {
    const fin = (draft.s1EndDate ?? '').trim();
    if (!fin) return {};
    const debut = (draft.s1StartDate ?? '').trim();
    const nouvelle = addDays(fin, n);
    return { s1EndDate: debut && nouvelle < debut ? debut : nouvelle };
  };
  const ajouterUnJour = () => ecrire({ ...finDecalee(1), daySplit: sansNomsDeSemaine([...jours, { day: `J${cycle + 1}`, tiers: {} }]) });
  const retirerUnJour = async () => {
    const dernier = jours[cycle - 1];
    const pleines = Object.keys(dernier.tiers).length + accessories.filter(a => a.day === dernier.day && a.name).length;
    if (pleines && !await confirmer({ title: `Retirer ${nomDe(dernier)} ?`, description: 'Les réglages de ce jour partent avec lui.', confirmLabel: 'Retirer', tone: 'destructive' })) return;
    restructurer({ ...finDecalee(-1), daySplit: sansNomsDeSemaine(jours.slice(0, -1)), accessories: accessories.filter(a => a.day !== dernier.day) });
  };
  const deplacerLeMouvement = (de: number, vers: number) => { const L = [...mouvements]; L.splice(vers, 0, ...L.splice(de, 1)); restructurer({ selectedPrincipaux: L }); };
  /** Ce qui part avec une ligne, dit avant le clic. */
  const etSonObjectif = (I: number[]) => { const n = I.filter(i => portes[i] >= 0 && !objectifs[portes[i]].atteintLe).length; return n ? (n > 1 ? ` Ses ${n} objectifs du bloc aussi.` : ' Son objectif du bloc aussi.') : ''; };
  const retirerLeMouvement = async (m: string) => {
    const I = principles.flatMap((p, i) => (p.name === m ? [i] : []));
    if (!await confirmer({ title: `Retirer ${nomEx(m)} ?`, description: (I.length ? 'Ses jours, ses séries et ses charges partent avec lui.' : 'Ses jours partent avec lui.') + etSonObjectif(I), confirmLabel: 'Retirer', tone: 'destructive' })) return;
    restructurer({ daySplit: avecRoles(m, {}), principles: principles.filter(p => p.name !== m), selectedPrincipaux: mouvements.filter(x => x !== m) });
  };
  const ajoutables = () => [...new Set([...lib.principaux, ...lib.renforcement])].filter(m => !mouvements.includes(m)).sort((a, b) => a.localeCompare(b));
  const joursDuRole = (m: string | null, r: number) => jours.filter(d => m && d.tiers[m] === r).map(nomDe).join(', ');

  /* ── Les principaux ── */
  const lignesDe = (m: string, r?: number) => principles.flatMap((p, i) => (p.name === m && (r === undefined || p.tier === r) ? [{ p, i }] : []));
  const changerLaPrincipale = (i: number, patch: Patch, vise?: boolean) => ecrire({ principles: Object.keys(patch).length ? principles.map((p, k) => (k === i ? { ...p, ...(patch as Partial<Principle>) } : p)) : principles }, vise === undefined ? undefined : [i, vise]);
  /** Ouvre la fiche d'une ligne neuve : rien n'entre dans la trame avant « Ajouter ». */
  const nouvellePrincipale = (m = '', tier = 1, jour?: string) => { fermer(); setNeuve({ jour, depart: { ...LIGNE_VIDE, kind: null, weekRules: [], name: m, tier: tier as Role } }); };
  const ajouterLaPrincipale = (l: Principle, R: RolesParJour, vise: boolean) => {
    const m = l.name ?? '';
    setNeuve(null);
    // Une primaire que le coach n'a pas voulue en objectif : les suivantes ne le deviennent plus d'elles-mêmes.
    const refusee = !vise && !!draft.autoObjectives && l.tier === 1 && estVisable(l);
    ecrire({ principles: [...principles, l], daySplit: avecRoles(m, R), ...(mouvements.includes(m) ? {} : { selectedPrincipaux: [...mouvements, m] }), ...(refusee ? { autoObjectives: false } : {}) },
      vise ? [principles.length, true] : undefined);
    setMontre(`p${principles.length}`);
  };
  const echangerLesPrincipales = (i: number, j: number | undefined) => { if (j === undefined) return; const L = [...principles]; [L[i], L[j]] = [L[j], L[i]]; restructurer({ principles: L }); };
  const supprimerLaPrincipale = async (i: number) => {
    const p = principles[i];
    if (await confirmer({ title: 'Supprimer cette ligne ?', description: `${nomEx(p.name)}, ${ROLES[p.tier as Role].toLowerCase()}, ${enMots(p)}.${etSonObjectif([i])}`, confirmLabel: 'Supprimer', tone: 'destructive' })) restructurer({ principles: principles.filter((_, k) => k !== i) });
  };
  const changerLesSemaines = (n: number) => {
    const borne = Math.min(SEMAINES_MAX, Math.max(1, n));
    ecrire({ weeksPlanned: borne, principles: principles.map((p, i) => {
      // Une ligne en objectif garde sa cible : la durée change, le départ suit. Les autres gardent leur départ.
      const o = objectifs[portes[i]];
      const vise = o && ditLaLigne(o, p, semaines) && chargesParSemaine(p, semaines) ? progressionSurSemaines(p, semaines).weightMin : null;
      const depart = vise ? departPourObjectif(vise, p.increment, picDe(p, borne)) : null;
      return depart === null ? p : { ...p, weight: depart };
    }) });
  };

  /* ── Le renforcement ── */
  const miensDeLaListe = useMemo(() => exercicesDeLaTrame(lib, false), [lib]);
  const autres = useMemo(() => { const M = new Set(miensDeLaListe); return exercicesDeLaTrame(lib, true).filter(e => !M.has(e)); }, [lib, miensDeLaListe]);
  const exercices = useMemo(() => [...miensDeLaListe, ...autres], [miensDeLaListe, autres]);
  const miennes = accessories.map((a, i) => ({ a, i })).filter(({ a }) => naturesEcrites.has(natureDeLigne(a)));
  const changerLaLigne = (i: number, patch: Patch) => {
    const gid = gidDe(accessories[i]);
    const communs = champsDeGroupe(natureDe(accessories[i]));
    const enGroupe = !!gid && accessories.filter(x => gidDe(x) === gid).length > 1;
    const partage = Object.fromEntries(Object.entries(patch).filter(([f]) => enGroupe && communs.has(f as keyof BaseAccessory)));
    ecrire({ accessories: accessories.map((a, k) => (k === i ? { ...a, ...(patch as Partial<BaseAccessory>) } : enGroupe && gidDe(a) === gid && Object.keys(partage).length ? { ...a, ...partage } : a)) });
  };
  // Changer de jour, c'est quitter son groupe : un groupe tient dans une séance.
  const deplacerVers = (i: number, day: string) => restructurer({ accessories: sansGroupesSeuls(accessories.map((a, k) => (k === i ? { ...a, day, groupId: '', groupKind: null, unbroken: false } : a))) });
  const ajouterUneLigne = (day: string, name: string) => { ecrire({ accessories: [...accessories, { ...LIGNE_VIDE, kind: kine ? 'rehab' : null, groupId: '', groupKind: null, unbroken: false, day, name }] }); setMontre(`a${accessories.length}`); };
  const supprimerLaLigne = async (i: number) => {
    const a = accessories[i];
    if (await confirmer({ title: `Supprimer ${nomEx(a.name) || 'cette ligne'} ?`, description: gidDe(a) ? 'Un groupe qui n’a plus qu’un exercice se délie.' : undefined, confirmLabel: 'Supprimer', tone: 'destructive' })) {
      restructurer({ accessories: sansGroupesSeuls(accessories.filter((_, k) => k !== i)) });
    }
  };
  const echangerLesLignes = (i: number, j: number | undefined) => { if (j === undefined) return; const L = [...accessories]; L.splice(j, 0, ...L.splice(i, 1)); restructurer({ accessories: L }); };
  const delier = (gid: string) => ecrire({ accessories: accessories.map(x => (gidDe(x) === gid ? { ...x, groupId: '', groupKind: null } : x)) });
  const lier = (i: number, j: number) => {
    const a = accessories[i];
    const gid = gidDe(a);
    const nature = natureDe(a);
    ecrire({ accessories: accessories.map((x, k) => (gid
      ? (k !== j ? x : { ...x, groupId: gid, groupKind: nature, ...(estChronometre(nature) ? { format: null, clusterRest: null, clusterMode: a.clusterMode ?? null } : {}) })
      : k === i || k === j ? { ...x, groupId: `g${Date.now()}`, groupKind: 'biset' as const } : x)) });
  };
  const changerLaNature = (gid: string, nature: NatureDeGroupe) => {
    const M = accessories.filter(x => gidDe(x) === gid);
    const nom = M.map(x => x.name).find(n => (n ?? '').trim());
    const temps = M.map(x => x.clusterMode).find(v => (v ?? '').trim());
    ecrire({ accessories: accessories.map(x => (gidDe(x) !== gid ? x : { ...x, groupKind: nature, ...(nature === 'dropset' && nom ? { name: nom } : {}),
      ...(estChronometre(nature) ? { format: null, clusterRest: null, clusterMode: temps ?? null } : {}) })) });
  };

  /* ── Un objectif du bloc hors d'une principale : sa fenêtre ── */
  const [objectif, setObjectif] = useState<{ o: BlockObjective; index: number | null; ligne?: BaseAccessory } | null>(null);
  const viserUneLigne = (l: BaseAccessory) => {
    const o = objectifDepuisLaLigne(l, 'renfo', semaines);
    const index = objectifs.findIndex(x => memeLien(x, o));
    setObjectif(index >= 0 && onModifierObjectif ? { o: objectifs[index], index } : { o, index: null, ligne: l });
  };

  /* ── Vers la semaine ── */
  const valider = async (avecLaSemaine: boolean) => !!apercu && aJour && confirmer({
    title: t('base.resume.titre'), description: avecLaSemaine ? t('base.resume.trameEtSemaine') : t('base.resume.trameSeule'),
    details: resumeDeLEcart(apercu.week, apercu.diff, t), confirmLabel: t('base.resume.valider'), tone: 'commit',
  });
  const reporter = async (b: BlockBase) => {
    if (!await valider(true)) return false;
    setApplication(true);
    const accepte = await onReporter(b, apercu?.targetWeek ?? 1);
    setApplication(false);
    if (accepte) { setDraft(b); setReports(n => n + 1); }
    return accepte;
  };
  const appliquer = async () => {
    if (!proposition) return;
    if (apercu?.alignable) { if (await reporter(proposition.base)) fermerLaProposition(); return; }
    if (await valider(false)) poser(proposition.base, { remplacee: true });
  };
  const redaction = useProposition(programId, blockId);
  const creer = useCreateLibraryEntry();
  const sansLInconnu = (nom: string, change?: (b: BlockBase) => BlockBase) => setProposition(p => p && ({ ...p, base: change ? change(p.base) : p.base, unknownMovements: p.unknownMovements.filter(m => m.name !== nom) }));
  const decrire = (text: string) => {
    const mien = tour.current;
    redaction.mutate({ text, base: montree, previous: toursAEnvoyer(echange) }, {
      onSuccess: suite => { if (mien !== tour.current) return; setProposition(avant => propositionSuivante(avant, suite)); setEchange(T => [...T, { text, remarks: suite.remarks }]); },
      onError: toastSaveError,
    });
  };

  const rempli = kine ? miennes.some(({ a }) => a.name) : (jours.some(d => Object.keys(d.tiers).length) && principles.length > 0) || accessories.some(a => a.name);
  const datee = !!(draft.s1StartDate ?? '').trim() && !!(draft.s1EndDate ?? '').trim();
  const empeche = !enLigne ? 'Disponible au retour du réseau.'
    : kine && !apercu ? 'Chargement…'
    : apercu && !apercu.generable ? (apercu.alignable ? `La semaine ${visee} porte déjà tes exercices.` : `La semaine ${visee} est déjà entraînée : changer la trame ne touche plus ce bloc.`)
    : !apercu && !canGenerate ? `La semaine ${visee} porte déjà tes exercices.`
    : !rempli && !kine ? 'Place au moins un mouvement et ses séries, ou un exercice de renforcement.'
    : !datee && !kine ? 'Pose les dates de la semaine 1 pour pouvoir la générer.'
    : null;
  const generer = async () => {
    const debut = apercu?.kineStart?.startDate;
    if (kine && apercu?.kinePlanned) {
      if (!await confirmer({ title: 'Remplacer ton bloc prévu ?', description: `Il attend déjà la semaine du ${long(apercu.kinePlanned)}.`, confirmLabel: 'Remplacer', tone: 'commit' })) return;
    } else if (kine && apercu?.kineBlockRunning && debut) {
      if (!await confirmer({ title: 'Commencer un nouveau bloc ?', description: `Il démarre le ${long(debut)}, celui en cours s'arrête là.`, confirmLabel: 'Commencer', tone: 'commit' })) return;
    }
    onGenerate();
  };
  const depart = !kine || !apercu ? null
    : apercu.kinePlanned ? `Ton bloc est prévu pour la semaine du ${long(apercu.kinePlanned)}.`
    : apercu.kineStart ? `Ton bloc démarrera du ${court(apercu.kineStart.startDate)} au ${court(apercu.kineStart.endDate)}.${apercu.kineStart.weekExists ? '' : ' Le coach n’a pas encore créé cette semaine : tes exercices l’attendront.'}`
    : null;
  const reportable = !proposition && aJour && !!apercu?.alignable && (kine || !apercu.generable) && apercu.diff.changed;
  const precedente = [...pastBlocks].reverse().find(b => b.base && !estVierge(b.base));
  const reprendre = () => { if (precedente?.base) poser({ ...structuredClone(precedente.base), s1StartDate: '', s1EndDate: '' }, { remplacee: true }); };

  const tete = entete(
    <button type="button" className="b o" disabled={!!empeche} title={empeche ?? undefined} onClick={() => void generer()}>{kine ? 'Générer mon bloc' : `Générer la semaine ${visee}`}</button>);

  if (!kine && !partie && estVierge(draft)) {
    return <>{entete()}<Vide ic="grille" titre="Ce bloc n'a pas encore de trame" action={<>
      <button type="button" className="b" onClick={() => setPartie(true)}>Partir de zéro</button>
      {precedente && <> <button type="button" className="b o" onClick={reprendre}>Reprendre celle de « {precedente.name || `Bloc ${precedente.blockNumber}`} »</button></>}</>}>
      La trame, c'est la semaine type : quel mouvement quel jour, à quelle charge.</Vide></>;
  }

  /* ── La répartition ── */
  const occupe = (d: DayTiers) => Object.keys(d.tiers).length > 0;
  const vide = (d: DayTiers) => !occupe(d) && !miennes.some(({ a }) => a.day === d.day);
  /** Poser un mouvement sur un jour : ce que chaque rôle y mettrait, dit avant le clic. */
  const choixDuRole = (m: string, d: DayTiers): Entrees => [{ h: `${nomEx(m)}, ${ditLe(d)}` },
    ...([1, 2, 3] as const).map(r => {
      const L = lignesDe(m, r);
      const ailleurs = jours.filter(x => x.day !== d.day && x.tiers[m] === r).map(ditLe).join(', ');
      const quoi = !L.length ? 'nouvelle ligne' : `${ailleurs ? `comme ${ailleurs}, ` : ''}${L.length > 1 ? `${L.length} lignes` : enMots(L[0].p)}`;
      return { t: <span className="ba-cr"><Pastille tier={r} /><span>{ROLES[r]}<small>{quoi}</small></span></span>, on: d.tiers[m] === r,
        f: () => { if (d.tiers[m] === r) return; if (L.length) ecrire({ daySplit: avecRoles(m, { ...rolesDe(m), [d.day]: r }) }); else nouvellePrincipale(m, r, d.day); } };
    }),
    !!d.tiers[m] && { t: `Retirer, ${ditLe(d)}`, ic: 'bin', x: true, f: () => ecrire({ daySplit: avecRoles(m, { ...rolesDe(m), [d.day]: undefined }) }) }];
  const allerAuJour = (d: DayTiers) => racine?.querySelector(`[data-j="${d.day}"]`)?.scrollIntoView({ block: 'start' });
  /** Ce qu'une ligne dit dans la répartition : ses séries, puis d'où elle part et où elle arrive. */
  const caseDe = (p: Principle) => {
    const u = uniteDe(p);
    const fin = ensuite(p, semaines, disques)?.[picDe(p, semaines) - 2];
    const series = `${p.sets || '–'}${u === 'sets' && fin ? `→${fin.v}` : ''}×${p.reps || '–'}${u === 'reps' && fin ? `→${fin.v}` : ''}`;
    const enRPE = !p.weight && !!p.aimedRPE;
    const depart = p.weight ? kg(p.weight) : enRPE ? vg(p.aimedRPE) : '';
    const arrivee = depart && fin && u === (enRPE ? 'rpe' : 'kg') ? fin : null;
    return { series, enRPE, depart: arrivee ? depart : '', bout: arrivee?.v ?? depart, ton: !enRPE ? '' : arrivee?.ton ?? teinte(p.aimedRPE) };
  };
  /** Le départ et l'arrivée demandent la place d'une colonne large ; sans elle, l'arrivée reste seule. */
  const place = largeur - 38 - 130;
  const pris = (large: number) => jours.reduce((n, d) => n + (!occupe(d) ? 0 : mouvements.some(m => d.tiers[m] && lignesDe(m, d.tiers[m]).some(({ p }) => caseDe(p).depart)) ? large : 116), 0);
  const vides = jours.filter(d => !occupe(d)).length;
  const serre = place < pris(184) + 44 * vides;
  /** Les jours ont tous la même largeur ; seul un jour rempli prend plus, et les vides se partagent le reste. */
  const fins = !!vides && Math.min(place / jours.length, (place - pris(serre ? 116 : 184)) / vides) < 132;
  const ditLaCase = (p: Principle, i: number) => {
    const c = caseDe(p);
    const rpe = c.enRPE && <u>RPE</u>;
    return (
      <button key={i} type="button" className="ba-qc" title={`Modifier ${nomEx(p.name)}, ${c.series}${c.bout && `, ${c.enRPE ? 'RPE ' : ''}${c.depart && `${c.depart} → `}${c.bout}${c.enRPE ? '' : ' kg'}`}`} onClick={() => setFiche(`p${i}`)}>
        <i>{portes[i] >= 0 && <Ic n="cup" />}{c.series}</i>
        {!serre && <><em>{c.depart && <>{rpe}{c.depart}</>}</em><s>{c.depart && '→'}</s></>}
        {c.bout && <b className={c.ton}>{(serre || !c.depart) && rpe}{c.bout}</b>}</button>);
  };

  /* ── Les lignes ── */
  const pivoter = (r: Ref) => { setFeuille(null); setLecture(parMouvement ? 'jour' : 'mouvement'); setMontre(r); };
  const menuP = (i: number): Entrees => {
    const p = principles[i];
    const memes = lignesDe(p.name ?? '');
    const q = memes.findIndex(x => x.i === i);
    const porte = portes[i] >= 0;
    return [
      { t: parMouvement ? 'Voir sa journée' : `Voir tout ${nomEx(p.name)}`, ic: parMouvement ? 'cal' : 'grille', f: () => { setFiche(null); pivoter(`p${i}`); } },
      !!onAjouterObjectif && { t: porte ? 'Retirer des objectifs' : 'En faire un objectif du bloc', ic: 'cup', off: !porte && !estVisable(p), f: () => changerLaPrincipale(i, {}, !porte) },
      { t: p.weightLocked ? 'Déverrouiller la charge' : 'Verrouiller la charge', ic: 'lock', f: () => changerLaPrincipale(i, { weightLocked: !p.weightLocked }) },
      { t: p.repsUnit === 'sec' ? 'Compter en répétitions' : 'Compter en secondes', ic: 'chro', f: () => changerLaPrincipale(i, { repsUnit: p.repsUnit === 'sec' ? 'count' : 'sec' }) },
      { t: 'Monter', ic: 'haut', off: q <= 0, f: () => echangerLesPrincipales(i, memes[q - 1]?.i) },
      { t: 'Descendre', ic: 'chev', off: q < 0 || q === memes.length - 1, f: () => echangerLesPrincipales(i, memes[q + 1]?.i) },
      { t: 'Dupliquer', ic: 'cop', f: () => restructurer({ principles: dupliquerPrincipe(principles, i) }) },
      { t: 'Supprimer', ic: 'bin', x: true, f: () => void supprimerLaPrincipale(i) },
      { h: 'Rôle' },
      ...([1, 2, 3] as const).map(r => ({ t: `${ROLES[r]}, ${joursDuRole(p.name, r) || 'aucun jour'}`, on: p.tier === r, f: () => changerLaPrincipale(i, { tier: r }) })),
    ];
  };
  const ligneP = (p: Principle, i: number, plus: { jour?: { nom: string; role: string }; aussi?: string; suite?: boolean } = {}) => (
    <Ligne key={`p${forme}-${i}`} id={`p${i}`} l={p} tier={p.tier} n={semaines} natures {...{ disques, tel, toutes }} {...plus} vise={portes[i] >= 0} montree={montre === `p${i}`}
      versQuoi={parMouvement ? `Voir la journée, ${nomEx(p.name)} ${joursDuRole(p.name, p.tier)}` : `Voir tout ${nomEx(p.name)}`} pivoter={() => pivoter(`p${i}`)}
      patch={x => changerLaPrincipale(i, x)} ouvrirFeuille={() => setFeuille(`p${i}`)} preciser={() => setFiche(`p${i}`)} semaines={() => setFiche(`p${i}`)}
      menu={() => [{ t: 'Modifier', ic: 'pen', f: () => setFiche(`p${i}`) }, ...menuP(i)]} />);

  /** Un exercice, sa place dans son groupe et parmi ceux de son jour. */
  const placeDe = (i: number) => {
    const L = miennes.filter(x => x.a.day === accessories[i].day);
    const k = L.findIndex(x => x.i === i);
    const gid = gidDe(accessories[i]);
    const membres = gid ? L.filter(x => gidDe(x.a) === gid) : [];
    const enGroupe = membres.length > 1;
    return { L, k, gid, membres, enGroupe, rang: membres.findIndex(x => x.i === i), dernier: !enGroupe || membres.at(-1)!.i === i };
  };
  const menuA = (i: number): Entrees => {
    const a = accessories[i];
    const { L, k, enGroupe, dernier } = placeDe(i);
    const suivante = L[k + 1];
    return [
      !!onAjouterObjectif && { t: 'En faire un objectif du bloc', ic: 'cup', f: () => viserUneLigne(a) },
      !!suivante && !gidDe(suivante.a) && dernier && { t: enGroupe ? 'Ajouter le suivant au groupe' : 'Lier au suivant', ic: 'link', f: () => { setFeuille(null); lier(i, suivante.i); } },
      enGroupe && !dernier && natureDe(a) !== 'dropset' && { t: 'Sans lâcher avec la suivante', on: !!a.unbroken, f: () => changerLaLigne(i, { unbroken: !a.unbroken }) },
      { t: a.weightLocked ? 'Déverrouiller la charge' : 'Verrouiller la charge', ic: 'lock', f: () => changerLaLigne(i, { weightLocked: !a.weightLocked }) },
      { t: a.repsUnit === 'sec' ? 'Compter en répétitions' : 'Compter en secondes', ic: 'chro', f: () => changerLaLigne(i, { repsUnit: a.repsUnit === 'sec' ? 'count' : 'sec' }) },
      { t: 'Monter', ic: 'haut', off: k <= 0, f: () => echangerLesLignes(i, L[k - 1]?.i) },
      { t: 'Descendre', ic: 'chev', off: !suivante, f: () => echangerLesLignes(i, suivante?.i) },
      { t: 'Dupliquer', ic: 'cop', f: () => restructurer({ accessories: dupliquerAccessoire(accessories, i) }) },
      { t: 'Supprimer', ic: 'bin', x: true, f: () => void supprimerLaLigne(i) },
      { h: 'Déplacer vers' }, ...jours.map(d => ({ t: nomDe(d), on: d.day === a.day, f: () => { if (d.day !== a.day) deplacerVers(i, d.day); } })),
    ];
  };
  const reposCommun = (i: number) => placeDe(i).enGroupe || !leReposSeSaisit(natureDe(accessories[i]));
  const ligneA = (i: number, lettre: string) => {
    const a = accessories[i];
    const { enGroupe, dernier } = placeDe(i);
    return <Ligne key={`a${forme}-${i}`} id={`a${i}`} l={a} lettre={lettre} n={semaines} natures={possibles.length > 1} liee={enGroupe && !dernier && !!a.unbroken} {...{ disques, tel, toutes, enGroupe }} sansRepos={reposCommun(i)} montree={montre === `a${i}`}
      patch={x => changerLaLigne(i, x)} ouvrirFeuille={() => setFeuille(`a${i}`)} preciser={() => setFiche(`a${i}`)} menu={() => [{ t: 'Préciser', ic: 'pen', f: () => setFiche(`a${i}`) }, ...menuA(i)]} />;
  };
  const renforcement = (day: string) => {
    let lettre = -1;
    return miennes.filter(x => x.a.day === day).map(({ a, i }) => {
      const { gid, membres, enGroupe, rang } = placeDe(i);
      if (!enGroupe) return ligneA(i, '');
      if (rang > 0) return null;
      lettre += 1;
      return (
        <div key={`g-${gid}`} className={`ba-grp ${estChronometre(natureDe(a)) ? 'chr' : ''}`}>
          <TeteDeGroupeDeTrame a={a} taille={membres.length} ecrire={(f, v) => changerLaLigne(i, { [f]: v })} onNature={x => changerLaNature(gid, x)} onDelier={() => delier(gid)} />
          {membres.map((x, k) => ligneA(x.i, `${'ABCDEFGHIJ'[lettre] ?? 'Z'}${k + 1}`))}</div>);
    });
  };
  const entetes = tel ? null : <><span>Séries × reps</span><span>Semaine 1</span><span>RPE visé</span><span>Ajout</span><span className="ba-suite tt">{colonnesDeSemaines.map(k => <span key={k}>S{k}</span>)}</span><span>Repos</span></>;
  const styleDeCarte = { '--ens': colonnesDeSemaines.length } as CSSProperties;
  const plus = (d: DayTiers) => {
    const E = (L: string[]) => L.map(e => ({ t: nomEx(e), f: () => ajouterUneLigne(d.day, e) }));
    return (
      <Menu align="end" recherche="Chercher un exercice" entrees={() => [
        ...(kine || parMouvement ? [] : [{ h: 'Principal' }, { t: 'Nouvelle principale', ic: 'plus', f: () => nouvellePrincipale('', 1, d.day) },
          ...mouvements.filter(m => d.tiers[m]).map(m => ({ t: `Une ligne de plus, ${nomEx(m)}`, ic: 'plus', f: () => nouvellePrincipale(m, d.tiers[m], d.day) })), { h: 'Renforcement' }]),
        ...E(miensDeLaListe), ...(autres.length ? [{ h: kine ? 'Exercices du coach' : 'Exercices de kiné' }, ...E(autres)] : [])]}>
        <button type="button" className="i ba-plus" aria-label={`Ajouter un exercice, ${nomDe(d)}`}><Ic n="plus" /></button></Menu>);
  };
  const parJour = jours.map(d => {
    const M = kine || parMouvement ? [] : mouvements.filter(m => d.tiers[m]);
    const R = renforcement(d.day);
    if (!M.length && !R.length) return <div key={d.day} data-j={d.day} className="ba-repos"><b>{nomDe(d)}</b><span>{!occupe(d) ? 'Repos' : kine ? 'Aucun exercice' : 'Aucun renforcement'}</span>{plus(d)}</div>;
    return (
      <section key={d.day} data-j={d.day} aria-label={nomDe(d)} className="card ba-jour" style={styleDeCarte}>
        <header className="ba-t">{kine ? <span className="ba-j">{nomDe(d)}</span> : <button type="button" className="ba-j" title="Renommer" onClick={() => setJourNomme(d)}>{nomDe(d)}</button>}{entetes}{plus(d)}</header>
        {M.map(m => {
          const r = d.tiers[m];
          const L = lignesDe(m, r);
          const aussi = jours.filter(x => x.day !== d.day && x.tiers[m] === r).map(ditLe).join(', ');
          return L.length ? L.map(({ p, i }) => ligneP(p, i, { aussi }))
            : <button key={m} type="button" className="ba-manque" onClick={() => nouvellePrincipale(m, r)}><Pastille tier={r} /><b>{nomEx(m)}</b><span>Aucune série pour ce rôle</span><em><Ic n="plus" />Ajouter</em></button>;
        })}
        {M.length > 0 && R.length > 0 && <h4 className="ba-sep">Renforcement</h4>}
        {R}
      </section>);
  });
  const sansJour = kine ? [] : principles.flatMap((p, i) => (jours.some(d => p.name && d.tiers[p.name] === p.tier) ? [] : [{ p, i }]));
  const S = apercu?.week.sessions ?? [];
  const rangP = fiche?.startsWith('p') ? Number(fiche.slice(1)) : -1;
  const rangA = fiche?.startsWith('a') ? Number(fiche.slice(1)) : -1;
  const rangF = feuille ? Number(feuille.slice(1)) : -1;
  const ligneF = feuille?.startsWith('p') ? principles[rangF] : feuille ? accessories[rangF] : undefined;
  return (
    <>
      {tete}
      <div ref={poserLaRacine} className={`ba ${tel ? 'ba-tel' : ''}`}>
        {(depart || empeche || reportable) && (
          <div className="card tr-s">
            <div>{reportable
              ? <><b>La trame a changé depuis la semaine {visee}</b><ul>{resumeDeLEcart(apercu!.week, apercu!.diff, t).map((l, i) => <li key={i}>{l}</li>)}</ul></>
              : <>{depart && <b>{depart}</b>}{empeche && <p className="mut">{empeche}</p>}</>}</div>
            {reportable && <button type="button" className="b o" disabled={application || !enLigne} onClick={() => void reporter(draft)}>Reporter sur la semaine {visee}</button>}
          </div>
        )}

        {!kine && (
          <section className="card ba-type" aria-label="Semaine type">
            <div className="ba-reg">
              <span className="ba-dates"><span>Semaine 1</span><Champ type="date" label="Début de la semaine 1" valeur={draft.s1StartDate ?? ''} onValider={v => ecrire(datesDeS1(draft, 's1StartDate', v))} /><i>au</i>
                <Champ type="date" label="Fin de la semaine 1" min={draft.s1StartDate ?? undefined} valeur={draft.s1EndDate ?? ''} onValider={v => ecrire(datesDeS1(draft, 's1EndDate', v))} /></span>
              <span className="pasn"><button type="button" aria-label="Une semaine de moins" disabled={semaines <= 1} onClick={() => changerLesSemaines(semaines - 1)}>−</button><b aria-live="polite">{plur(semaines, 'semaine')}</b>
                <button type="button" aria-label="Une semaine de plus" disabled={semaines >= SEMAINES_MAX} onClick={() => changerLesSemaines(semaines + 1)}>+</button></span>
              <Menu align="end" entrees={() => (objectifs.length ? [{ h: 'Objectifs du bloc' }, ...objectifs.map((o, k) => {
                const i = portes.indexOf(k);
                return { t: <span className="ba-cr">{i >= 0 ? <Pastille tier={principles[i].tier} /> : <Ic n="cup" />}<span>{nomEx(o.exercise)}<small>{ditObjectif(o)}</small></span></span>, f: () => { if (i >= 0) setFiche(`p${i}`); else setObjectif({ o, index: k }); } };
              })] : [{ h: 'Coche « Objectif du bloc » dans la fiche d’une principale' }])}>
                <button type="button" className="b ba-obs"><Ic n="cup" />{objectifs.length ? plur(objectifs.length, 'objectif') : 'Objectifs'}</button></Menu>
            </div>
            {mouvements.length > 0 ? <div className="ba-gd"><div className={`ba-gr ${tel ? '' : `plein ${serre ? 'serre' : ''}`}`} style={{ '--j': jours.length, ...(tel ? {} : { gridTemplateColumns: `minmax(118px,auto) ${jours.map(d => `minmax(${occupe(d) ? 'max-content' : serre ? '36px' : '44px'},1fr)`).join(' ')}` }) } as CSSProperties}>
              <div className="ba-b h"><span />{jours.map(d => <Menu key={d.day} align="center" entrees={[{ h: vide(d) ? `${nomDe(d)}, repos` : nomDe(d) }, !vide(d) && !parMouvement && { t: 'Aller à la journée', ic: 'cal', f: () => allerAuJour(d) }, { t: 'Renommer', ic: 'pen', f: () => setJourNomme(d) }]}>
                <button type="button" className={`ba-jh ${occupe(d) ? '' : 'off'}`} title={nomDe(d)} aria-label={nomDe(d)}>{tel || (fins && !occupe(d)) ? courtDe(d) : nomDe(d)}</button></Menu>)}</div>
              {mouvements.map((m, i) => (
                <div key={m} className="ba-b">
                  <Menu entrees={[{ t: 'Monter', ic: 'haut', off: i === 0, f: () => deplacerLeMouvement(i, i - 1) }, { t: 'Descendre', ic: 'chev', off: i === mouvements.length - 1, f: () => deplacerLeMouvement(i, i + 1) },
                    { t: 'Retirer de la trame', ic: 'bin', x: true, f: () => void retirerLeMouvement(m) }]}>
                    <button type="button" className="ba-mv">{nomEx(m)}{!jours.some(d => d.tiers[m]) && <small className="hot">aucun jour</small>}</button></Menu>
                  {jours.map(d => {
                    const r = d.tiers[m] ?? 0;
                    const cl = `q${r} ${occupe(d) ? '' : 'off'}`;
                    const dit = `${nomEx(m)}, ${nomDe(d)} : ${ROLES[r as Role] ?? 'rien'}`;
                    if (tel || !r) return <Menu key={d.day} align="center" entrees={() => choixDuRole(m, d)}><button type="button" className={`ba-q ${cl}`} aria-label={dit} title={r ? undefined : `Ajouter ${nomEx(m)}, ${ditLe(d)}`}><span>{r || <Ic n="plus" />}</span></button></Menu>;
                    const L = lignesDe(m, r);
                    return (
                      <div key={d.day} className={`ba-q pleine ${cl}`}><Menu entrees={() => choixDuRole(m, d)}><button type="button" className="ba-qr" aria-label={dit}><span>{r}</span></button></Menu>
                        <div>{L.map(({ p, i: k }) => ditLaCase(p, k))}
                          {!L.length && <button type="button" className="ba-qc hot" onClick={() => nouvellePrincipale(m, r)}>Ajouter</button>}</div></div>);
                  })}
                </div>
              ))}
            </div></div> : <p className="mut">Ajoute un mouvement principal pour commencer.</p>}
            <div className="ba-pied">
              <Menu recherche="Chercher un mouvement" entrees={() => ajoutables().map(m => ({ t: nomEx(m), f: () => ecrire({ selectedPrincipaux: [...mouvements, m] }) }))}><button type="button" className="b p"><Ic n="plus" />Mouvement</button></Menu>
              <span className="ba-leg">{([1, 2, 3] as const).map(r => <span key={r}><Pastille tier={r} />{ROLES[r].toLowerCase()}</span>)}</span>
              <span className="pasn"><button type="button" aria-label="Un jour de moins" disabled={cycle <= CYCLE_MIN} onClick={() => void retirerUnJour()}>−</button><b aria-live="polite">Cycle de {plur(cycle, 'jour')}</b>
                <button type="button" aria-label="Un jour de plus" disabled={cycle >= CYCLE_MAX} onClick={ajouterUnJour}>+</button></span>
            </div>
          </section>
        )}

        <div className="ba-lect"><h2>{kine ? 'Mes exercices' : parMouvement ? 'Principaux' : 'Jour par jour'}</h2>
          {!kine && <><button type="button" className="b" onClick={() => nouvellePrincipale()}><Ic n="plus" />Principale</button>
            <Seg<Lecture> label="Ranger les lignes" valeur={lecture} choix={[['jour', 'Par jour'], ['mouvement', 'Par mouvement']]} onChoisir={setLecture} /></>}</div>

        {parMouvement && <>{mouvements.map(m => {
          const L = lignesDe(m).sort((a, b) => a.p.tier - b.p.tier);
          return (
            <section key={m} aria-label={nomEx(m)} className="card ba-jour" style={styleDeCarte}><header className="ba-t"><span className="ba-j">{nomEx(m)}</span>{entetes}
              <button type="button" className="i ba-plus" aria-label={`Ajouter une ligne, ${nomEx(m)}`} onClick={() => nouvellePrincipale(m, L[0]?.p.tier ?? 1)}><Ic n="plus" /></button></header>
              {L.map(({ p, i }, k) => ligneP(p, i, { jour: { nom: joursDuRole(m, p.tier) || 'Aucun jour', role: ROLES[p.tier as Role].toLowerCase() }, suite: k > 0 && L[k - 1].p.tier === p.tier }))}
              {!L.length && <p className="mut ba-rien">Aucune ligne.</p>}</section>);
        })}<h2 className="ba-h">Renforcement</h2></>}
        {parJour}
        {!parMouvement && sansJour.length > 0 && <section aria-label="Sans jour" className="card ba-jour" style={styleDeCarte}><header className="ba-t"><span className="ba-j hot">Sans jour</span></header>{sansJour.map(({ p, i }) => ligneP(p, i))}</section>}

        {!kine && (apercu?.canPropose || proposition) && (
          <div className="repris"><DescriptionDeTrame proposition={proposition} echange={echange} change={apercu && aJour ? apercu.diff.changed : null} reporte={!!apercu?.alignable} enLigne={enLigne}
            redaction={redaction.isPending} application={application} onDecrire={decrire} onAppliquer={() => void appliquer()} onAbandonner={fermerLaProposition}
            onCreer={nom => creer.mutate({ category: 'exercices', name: nom }, { onSuccess: () => sansLInconnu(nom), onError: toastSaveError })}
            onRemplacer={(nom, par) => sansLInconnu(nom, b => ({ ...b, principles: b.principles.map(l => (l.name === nom ? { ...l, name: par } : l)), accessories: (b.accessories ?? []).map(l => (l.name === nom ? { ...l, name: par } : l)) }))} /></div>
        )}

        {/* La semaine en entier ne se montre que quand elle dit ce qui y changerait : sinon, c'est la trame au-dessus. */}
        {(proposition || reportable) && (
          <div className="tr-p"><h2 className="ba-h">La semaine {visee} deviendrait</h2>
            {S.length > 0 ? <div className="cols">{S.map((s, i) => <SeancePrevue key={s.id || i} s={s as SessionEditing} ecart={apercu?.diff.sessions[i]} />)}</div>
              : <p className="mut">{enLigne ? "L'aperçu se calcule…" : "L'aperçu s'affichera au retour du réseau."}</p>}
          </div>
        )}
      </div>

      {tel && feuille && ligneF && <FeuilleDeLigne key={`${feuille}-${forme}`} l={ligneF} tier={feuille.startsWith('p') ? (ligneF as Principle).tier : 0} n={semaines} disques={disques} vise={feuille.startsWith('p') && portes[rangF] >= 0}
        natures={feuille.startsWith('p') || possibles.length > 1} enGroupe={feuille.startsWith('a') && placeDe(rangF).enGroupe} sansRepos={feuille.startsWith('a') && reposCommun(rangF)}
        patch={x => (feuille.startsWith('p') ? changerLaPrincipale(rangF, x) : changerLaLigne(rangF, x))} preciser={() => setFiche(feuille)} semaines={feuille.startsWith('p') ? () => setFiche(feuille) : undefined}
        dupliquer={() => (feuille.startsWith('p') ? restructurer({ principles: dupliquerPrincipe(principles, rangF) }) : restructurer({ accessories: dupliquerAccessoire(accessories, rangF) }))}
        supprimer={() => void (feuille.startsWith('p') ? supprimerLaPrincipale(rangF) : supprimerLaLigne(rangF))}
        menu={() => (feuille.startsWith('p') ? menuP(rangF) : menuA(rangF)).filter(e => !(e && 't' in e && (e.t === 'Dupliquer' || e.t === 'Supprimer')))} onFermer={() => setFeuille(null)} />}
      {(neuve || principles[rangP]) && <FicheDePrincipale key={neuve ? 'neuve' : `${fiche}-${forme}`} depart={neuve?.depart ?? principles[rangP]} vivante={neuve ? undefined : principles[rangP]} jourDici={neuve?.jour}
        {...{ tel, disques, jours, nomDe, courtDe, mouvements, lib, pastBlocks, objectifs }} n={semaines} autresMouvements={ajoutables} principes={principles} naturesPossibles={possibles}
        porte={neuve ? undefined : objectifs[portes[rangP]]} objectifsAuto={!!draft.autoObjectives} peutViser={!!onAjouterObjectif}
        patch={(x, vise) => changerLaPrincipale(rangP, x, vise)} ecrireJours={(m, R) => ecrire({ daySplit: avecRoles(m, R) })} menu={() => menuP(rangP)}
        onAjouter={ajouterLaPrincipale} onFermer={() => { setNeuve(null); setFiche(null); }} />}
      {accessories[rangA] && (() => {
        const a = accessories[rangA];
        const { enGroupe, rang } = placeDe(rangA);
        const nature = natureDe(a);
        return <PrecisionsDeTrame l={a} lib={lib} exercices={enGroupe && nature === 'dropset' && rang > 0 ? undefined : a.name && !exercices.includes(a.name) ? [a.name, ...exercices] : exercices} naturesPossibles={possibles} chrono={enGroupe && estChronometre(nature)}
          ecrire={(f, v) => changerLaLigne(rangA, { [f]: v })} onNature={k => changerLaLigne(rangA, { kind: kindToWrite(k) ?? null })} onFermer={() => setFiche(null)} />;
      })()}
      {jourNomme && <FenetreTexte titre="Renommer le jour" aide="Vide : il reprend son nom d'origine." label="Nom" valeur={jourNomme.label ?? ''} onFermer={() => setJourNomme(null)} onValider={n => renommerLeJour(jourNomme.day, n)} />}
      {objectif && onAjouterObjectif && (
        <ObjectifDialog initial={objectif.o} nouveau={objectif.index === null} exerciseOptions={[...new Set([...lib.principaux, ...lib.renforcement])]} variantOptions={lib.variantes} assistanceOptions={lib.assistances}
          phrase={phrase} progression={objectif.ligne ? n => progressionSurSemaines(objectif.ligne!, n) : undefined} semainesInitiales={semaines} onClose={() => setObjectif(null)}
          onSave={o => {
            if (objectif.index === null) { onAjouterObjectif(o); toast.success(`Objectif ajouté à ${blockLabel}.`); } else onModifierObjectif?.(objectif.index, o);
            setObjectif(null);
          }} />
      )}
    </>
  );
}

type Ecart = WeekDiff['sessions'][number];

/** Une séance que la trame donnerait : chaque ligne en entier, et ce qui y change. brokkr compare, l'écran dit. */
function SeancePrevue({ s, ecart }: { s: SessionEditing; ecart?: Ecart }) {
  const { t } = useTranslation();
  const noms = nomsDesChamps(t);
  const rang = new Map(s.exercises.map((x, i) => [x, i]));
  const dit = (x: ExerciseEditing) => {
    const m = ecart?.lines[rang.get(x) ?? -1];
    if (!m || ecart?.added) return null;
    if (m.added) return 'Ajouté';
    const champs = [...new Set(m.fields.map(c => noms[c] ?? c))].join(', ');
    return [m.movedFrom && `Venu de ${m.movedFrom}`, champs && `Change : ${champs}`].filter(Boolean).join(', ') || null;
  };
  return (
    <section className="co4"><header><h3>{s.name}</h3><span>{ecart?.added ? 'ajoutée' : souleve(s.exercises)}</span></header>
      {s.exercises.length === 0 && <p className="vide">Repos</p>}
      {groupes(s).map((g, k) => {
        const L = g.exercices.map(({ exercice: x }, q) => {
          const change = dit(x);
          const details = [...precisions(x), x.rest && !g.id && `repos ${mmss(x.rest) || x.rest}`].filter(Boolean).join(', ');
          return (
            <div key={x.id || q} className="ci" style={{ cursor: 'default' }}><span>{g.id && <span className="lt">{g.lettre}{q + 1}</span>}<b>{nomEx(x.name)}</b></span>
              <span className="rp">{x.aimedRPE && `RPE visé ${x.aimedRPE.replace('.', ',')}`}</span><span className="q">{volume(x)}</span>
              {details && <em>{details}</em>}{change && <em className="ac">{change}</em>}</div>
          );
        });
        return g.id ? <div key={g.id} className={`grp ${g.chrono ? 'chr' : ''}`}><TitreDeGroupe g={g} />{L}</div> : <div key={k}>{L}</div>;
      })}
      {(ecart?.removed ?? []).map((x, k) => <div key={`r${k}`} className="ci" style={{ cursor: 'default' }}><s className="ter">{nomEx(x.line.name)}</s><span className="rp">Retiré</span></div>)}
    </section>
  );
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import './trame.css';
import { useApercuSemaine } from '@/api/hooks/use-apercu-semaine';
import { useCreateLibraryEntry } from '@/api/hooks/use-library';
import { useProposition } from '@/api/hooks/use-proposition';
import type { BaseAccessory, BlockBase, BlockEditing, BlockObjective, DayTiers, ExerciseEditing, ExerciseKind, IncrementUnit, Principle, ProposalTurn, SessionEditing, TrameProposal, WeekDiff } from '@/api/types';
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
import { kindToWrite, parseTier } from '@/lib/exercise-kind';
import { champsDeGroupe, estChronometre, natureDe, type NatureDeGroupe } from '@/lib/groupe';
import { natureDeLigne, naturesOffertes } from '@/lib/natures';
import { chargesParSemaine, departPourObjectif, semainesDuBloc } from '@/lib/objectif-de-base';
import { memeLien, objectifDepuisLaLigne, progressionSurSemaines } from '@/lib/objectif-depuis-ligne';
import { orderedPrincipaux } from '@/lib/principaux';
import { datesDeS1 } from '@/lib/program-selection';
import { semaineDuPic } from '@/lib/regles-par-semaine';
import { useEnLigne } from '@/lib/reseau';
import { nomsDesChamps, resumeDeLEcart } from '@/lib/resume-de-l-ecart';
import { toastSaveError } from '@/lib/save-error';
import { Carte, Champ, FenetreTexte, Menu, plur, Vide } from './briques';
import { souleve, TitreDeGroupe } from './colonnes';
import { court, long } from './dates';
import { Ic } from './icones';
import { groupes, mmss, nomEx, precisions, volume } from './seance';
import { LigneDeRegle, LigneDeRenfo, ROLES, TeteDeGroupeDeTrame, type Role } from './trame-lignes';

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
  onChange: (base: BlockBase) => void; onGenerate: () => void; onReporter: (base: BlockBase, numero: number) => Promise<boolean>;
  hasPendingWrites: () => boolean; pastBlocks: BlockEditing[]; disques?: readonly number[];
  objectifs: BlockObjective[]; onAjouterObjectif?: (o: BlockObjective) => void; onModifierObjectif?: (i: number, o: BlockObjective) => void;
}

/** La semaine type du bloc : quel mouvement quel jour, à quelle charge, et ce que la semaine 1 en fera.
 *
 *  Le brouillon vit ici, chaque geste s'enregistre ; la semaine, elle, ne bouge
 *  qu'au bouton — générer, ou reporter. Le kiné n'y voit et n'y écrit que ses lignes. */
/** Rien n'y est encore posé. Le serveur rend toujours une trame, vide pour un bloc neuf. */
const estVierge = (b: BlockBase) => !b.principles?.length && !b.accessories?.length && !b.s1StartDate && !b.daySplit?.some(j => Object.keys(j.tiers ?? {}).length > 0);

export function Trame({ entete, naturesEcrites, domaine, blockLabel, programId, blockId, base, lib, canGenerate, onChange, onGenerate, onReporter, hasPendingWrites, pastBlocks, disques = [], objectifs, onAjouterObjectif, onModifierObjectif }: Props) {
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
  const poser = (b: BlockBase) => { fermerLaProposition(); setDraft(b); onChange(b); };
  const ecrire = (patch: Partial<BlockBase>) => poser({ ...draft, daySplit: jours, principles, ...patch });

  // Une ligne neuve reçoit son identifiant après coup : la clé est son rang, pour ne pas
  // perdre une saisie en cours. Ajouter, retirer ou déplacer change la forme, donc les clés.
  const [forme, setForme] = useState(0);
  const restructurer = (patch: Partial<BlockBase>) => { setForme(n => n + 1); ecrire(patch); };

  const [reports, setReports] = useState(0);
  const [application, setApplication] = useState(false);
  const montree = proposition?.base ?? draft;
  const possibles = naturesOffertes(naturesEcrites);
  const apercu = useApercuSemaine(montree, blockId, programId, proposition ? draft : null, reports, possibles);
  const aJour = !!apercu && apercu.pour === montree;
  const visee = kine ? 1 : apercu?.targetWeek ?? 1;

  /* ── Le cycle ── */
  const nomDe = (d: { day: string; label?: string | null }) => nomDuJour(d, cycle);
  const [jourNomme, setJourNomme] = useState<DayTiers | null>(null);
  const renommerLeJour = (day: string, nom: string) => ecrire({ daySplit: jours.map(d => (d.day !== day ? d : nom ? { ...d, label: nom } : { day: d.day, tiers: d.tiers })) });
  const changerLaCase = (day: string, m: string) => ecrire({ daySplit: jours.map(d => {
    if (d.day !== day) return d;
    const tiers = { ...d.tiers };
    const suivant = ((tiers[m] ?? 0) + 1) % 4;
    if (suivant) tiers[m] = suivant; else delete tiers[m];
    return { ...d, tiers };
  }) });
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
  const retirerLeMouvement = async (m: string) => {
    const n = principles.filter(p => p.name === m).length;
    if (!await confirmer({ title: `Retirer ${nomEx(m)} ?`, description: n ? 'Ses jours, ses séries et ses charges partent avec lui.' : 'Ses jours partent avec lui.', confirmLabel: 'Retirer', tone: 'destructive' })) return;
    setOuverte(null);
    restructurer({
      daySplit: jours.map(d => { const tiers = { ...d.tiers }; delete tiers[m]; return { ...d, tiers }; }),
      principles: principles.filter(p => p.name !== m), selectedPrincipaux: mouvements.filter(x => x !== m),
    });
  };
  const ajoutables = () => [...new Set([...lib.principaux, ...lib.renforcement])].filter(m => !mouvements.includes(m)).sort((a, b) => a.localeCompare(b));
  const joursParRole = (m: string) => Object.fromEntries(([1, 2, 3] as const).map(r => [r, jours.filter(d => d.tiers[m] === r).map(nomDe).join(', ')])) as Record<Role, string>;
  const roles = (m: string) => new Set(jours.map(d => d.tiers[m]).filter((r): r is number => !!r));

  /* ── Les principaux ── */
  const [ouverte, setOuverte] = useState<number | null>(null);
  const regles = mouvements.flatMap(m => principles.flatMap((p, i) => (p.name === m ? [{ p, i }] : [])));
  const changerLaRegle = (i: number, patch: Partial<Principle>) => ecrire({ principles: principles.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const ajouterUneRegle = (m: string) => {
    const r = roles(m);
    ecrire({ principles: [...principles, { ...LIGNE_VIDE, kind: null, weekRules: [], name: m, tier: ([1, 2, 3] as const).find(x => r.has(x)) ?? 1 }] });
  };
  const echangerLesRegles = (i: number, j: number | undefined) => (j === undefined ? undefined : () => { const L = [...principles]; [L[i], L[j]] = [L[j], L[i]]; setOuverte(j); restructurer({ principles: L }); });
  const changerLesSemaines = (n: number) => {
    const borne = Math.min(SEMAINES_MAX, Math.max(1, n));
    ecrire({ weeksPlanned: borne, ...(draft.autoObjectives ? { principles: principles.map(p => {
      // L'objectif est ce que le coach a posé : la durée change, le départ suit.
      const vise = chargesParSemaine(p, semaines) ? progressionSurSemaines(p, semaines).weightMin : null;
      const depart = vise ? departPourObjectif(vise, p.increment, semaineDuPic(p, borne)) : null;
      return depart === null ? p : { ...p, weight: depart };
    }) } : {}) });
  };

  /* ── Le renforcement ── */
  const miensDeLaListe = useMemo(() => exercicesDeLaTrame(lib, false), [lib]);
  const autres = useMemo(() => { const M = new Set(miensDeLaListe); return exercicesDeLaTrame(lib, true).filter(e => !M.has(e)); }, [lib, miensDeLaListe]);
  const exercices = useMemo(() => [...miensDeLaListe, ...autres], [miensDeLaListe, autres]);
  const miennes = accessories.map((a, i) => ({ a, i })).filter(({ a }) => naturesEcrites.has(natureDeLigne(a)))
    .sort((x, y) => rangDeCycle(x.a.day) - rangDeCycle(y.a.day) || x.i - y.i);
  const changerLaLigne = (i: number, champ: keyof BaseAccessory, v: string | null | string[] | boolean) => {
    const gid = gidDe(accessories[i]);
    const commun = !!gid && champsDeGroupe(natureDe(accessories[i])).has(champ) && accessories.filter(x => gidDe(x) === gid).length > 1;
    const L = accessories.map((a, k) => ((commun ? gidDe(a) === gid : k === i) ? { ...a, [champ]: v } : a));
    // Changer de jour, c'est quitter son groupe : un groupe tient dans une séance.
    ecrire({ accessories: champ === 'day' ? sansGroupesSeuls(L.map((a, k) => (k === i ? { ...a, groupId: '', groupKind: null, unbroken: false } : a))) : L });
  };
  const ajouterUneLigne = (day: string, name: string) => ecrire({ accessories: [...accessories, { ...LIGNE_VIDE, kind: kine ? 'rehab' : null, groupId: '', groupKind: null, unbroken: false, day, name }] });
  const supprimerLaLigne = async (i: number) => {
    const a = accessories[i];
    if (await confirmer({ title: `Supprimer ${nomEx(a.name) || 'cette ligne'} ?`, description: gidDe(a) ? 'Un groupe qui n’a plus qu’un exercice se délie.' : undefined, confirmLabel: 'Supprimer', tone: 'destructive' })) {
      restructurer({ accessories: sansGroupesSeuls(accessories.filter((_, k) => k !== i)) });
    }
  };
  const echangerLesLignes = (i: number, j: number | undefined) => (j === undefined ? undefined : () => { const L = [...accessories]; L.splice(j, 0, ...L.splice(i, 1)); restructurer({ accessories: L }); });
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

  /* ── Un objectif du bloc depuis une ligne ── */
  const [objectif, setObjectif] = useState<{ o: BlockObjective; index: number | null; ligne?: Principle | BaseAccessory } | null>(null);
  const viser = (l: Principle | BaseAccessory, source: 'principe' | 'renfo') => {
    const o = objectifDepuisLaLigne(l, source, semaines);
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
    if (await valider(false)) poser(proposition.base);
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
  const reprendre = () => { if (precedente?.base) poser({ ...structuredClone(precedente.base), s1StartDate: '', s1EndDate: '' }); };

  const tete = entete(
    <button type="button" className="b o" disabled={!!empeche} title={empeche ?? undefined} onClick={() => void generer()}>{kine ? 'Générer mon bloc' : `Générer la semaine ${visee}`}</button>);

  if (!kine && !partie && estVierge(draft)) {
    return <>{entete()}<Vide ic="grille" titre="Ce bloc n'a pas encore de trame" action={<>
      <button type="button" className="b" onClick={() => setPartie(true)}>Partir de zéro</button>
      {precedente && <> <button type="button" className="b o" onClick={reprendre}>Reprendre celle de « {precedente.name || `Bloc ${precedente.blockNumber}`} »</button></>}</>}>
      La trame, c'est la semaine type : quel mouvement quel jour, à quelle charge.</Vide></>;
  }

  const joursNommes = jours.map(d => ({ day: d.day, nom: nomDe(d) }));
  const nullePart = mouvements.filter(m => !roles(m).size);
  const S = apercu?.week.sessions ?? [];
  return (
    <>
      {tete}
      <div className="corps">
        {(depart || empeche || reportable) && (
          <div className="card c12 tr-s">
            <div>{reportable
              ? <><b>La trame a changé depuis la semaine {visee}</b><ul>{resumeDeLEcart(apercu!.week, apercu!.diff, t).map((l, i) => <li key={i}>{l}</li>)}</ul></>
              : <>{depart && <b>{depart}</b>}{empeche && <p className="mut">{empeche}</p>}</>}</div>
            {reportable && <button type="button" className="b o" disabled={application || !enLigne} onClick={() => void reporter(draft)}>Reporter sur la semaine {visee}</button>}
          </div>
        )}

        {!kine && (
          <section className="card c12"><div className="tr-r">
            <label>Début de la semaine 1<Champ type="date" className="in" label="Début de la semaine 1" valeur={draft.s1StartDate ?? ''} onValider={v => ecrire(datesDeS1(draft, 's1StartDate', v))} /></label>
            <label>Fin de la semaine 1<Champ type="date" className="in" label="Fin de la semaine 1" min={draft.s1StartDate ?? undefined} valeur={draft.s1EndDate ?? ''} onValider={v => ecrire(datesDeS1(draft, 's1EndDate', v))} /></label>
            <label className="pl2">Semaines du bloc<span className="pasn">
              <button type="button" aria-label="Une semaine de moins" disabled={semaines <= 1} onClick={() => changerLesSemaines(semaines - 1)}>−</button><b aria-live="polite">{semaines}</b>
              <button type="button" aria-label="Une semaine de plus" disabled={semaines >= SEMAINES_MAX} onClick={() => changerLesSemaines(semaines + 1)}>+</button></span></label>
            <button type="button" className="sw pl2" role="switch" aria-checked={!!draft.autoObjectives} onClick={() => ecrire({ autoObjectives: !draft.autoObjectives })}>
              <span>Partir de l'objectif<small>Tu saisis la charge de la dernière semaine, celle de départ se déduit. Les mouvements primaires deviennent les objectifs du bloc.</small></span><i /></button>
          </div></section>
        )}

        {!kine && (
          <Carte titre="Répartition" tab droite={<span className="ter pt">{plur(jours.filter(d => Object.keys(d.tiers).length).length, 'jour')} sur {cycle}</span>}>
            <div className="def"><table className="t cyc"><thead><tr><th>Jour</th>{mouvements.map((m, i) => (
              <th key={m}><Menu align="center" entrees={[
                { t: 'Avancer', ic: 'haut', off: i === 0, f: () => deplacerLeMouvement(i, i - 1) }, { t: 'Reculer', ic: 'chev', off: i === mouvements.length - 1, f: () => deplacerLeMouvement(i, i + 1) },
                { t: 'Retirer de la trame', ic: 'bin', x: true, f: () => void retirerLeMouvement(m) },
              ]}><button type="button" className="fil">{nomEx(m)}</button></Menu></th>))}</tr></thead>
              <tbody>{jours.map(d => {
                const vide = !Object.keys(d.tiers).length;
                return (
                  <tr key={d.day} className={vide ? 'rep' : ''}>
                    <td><button type="button" className="nomb" onClick={() => setJourNomme(d)}>{nomDe(d)}</button>{nomDe(d) !== d.day && <span className="ter pt">{d.day}</span>}</td>
                    {mouvements.map(m => <td key={m}><button type="button" className={`q q${d.tiers[m] ?? 0}`} onClick={() => changerLaCase(d.day, m)}
                      aria-label={`${nomEx(m)}, ${nomDe(d)} : ${ROLES[d.tiers[m] as Role] ?? 'rien'}`}>{d.tiers[m] || '–'}</button></td>)}
                  </tr>
                );
              })}</tbody></table></div>
            <p className="mut">{nullePart.length > 0 && <span className="hot">{nullePart.length === 1 ? `${nomEx(nullePart[0])} n'est placé aucun jour. ` : `${nullePart.map(nomEx).join(', ')} : aucun jour. `}</span>}
              {mouvements.length ? `1 primaire, 2 secondaire, 3 tertiaire. Touche une case pour changer. Après ${nomDe(jours[cycle - 1])}, on recommence à ${nomDe(jours[0])}.` : 'Ajoute un mouvement principal pour commencer.'}</p>
            <div className="ma" style={{ paddingTop: 0 }}>
              <Menu recherche="Chercher un mouvement" entrees={() => ajoutables().map(m => ({ t: nomEx(m), f: () => ecrire({ selectedPrincipaux: [...mouvements, m] }) }))}><button type="button" className="b p"><Ic n="plus" />Mouvement</button></Menu>
              <span className="duree">Durée du cycle<span className="pasn">
                <button type="button" aria-label="Un jour de moins" disabled={cycle <= CYCLE_MIN} onClick={() => void retirerUnJour()}>−</button><b aria-live="polite">{plur(cycle, 'jour')}</b>
                <button type="button" aria-label="Un jour de plus" disabled={cycle >= CYCLE_MAX} onClick={ajouterUnJour}>+</button></span></span>
            </div>
          </Carte>
        )}

        {!kine && (
          <Carte titre="Principaux" tab>
            <p className="mut chapo">Ce que tu demandes en semaine 1, et ce qui s'ajoute ensuite. Touche les semaines d'une ligne pour en changer une seule.</p>
            <div className="def"><table className="t tr-t"><thead><tr><th>Mouvement</th><th>Jour</th><th className="n">Séries</th><th className="n">Reps</th><th className="n">Kg, semaine 1</th><th className="n">Ajout par semaine</th>
              {draft.autoObjectives && <th className="n">Semaine {semaines}</th>}<th className="n">Semaine par semaine</th><th className="n">Repos</th><th className="n">RPE</th><th /></tr></thead>
              <tbody>{regles.map(({ p, i }, rang) => {
                const voisine = (d: 1 | -1) => (regles[rang + d]?.p.name === p.name ? regles[rang + d].i : undefined);
                return <LigneDeRegle key={`${forme}-${i}`} p={p} lib={lib} joursParRole={joursParRole(p.name ?? '')} semaines={semaines} objectifSaisi={!!draft.autoObjectives} disques={disques} naturesPossibles={possibles} pastBlocks={pastBlocks}
                  ouverte={ouverte === i} onOuvrir={() => setOuverte(o => (o === i ? null : i))} monter={echangerLesRegles(i, voisine(-1))} descendre={echangerLesRegles(i, voisine(1))}
                  onPatch={x => changerLaRegle(i, x)} onEcrire={(f, v) => changerLaRegle(i, f === 'tier' ? { tier: parseTier(Number(v)) } : f === 'incrementUnit' ? { incrementUnit: v as IncrementUnit } : { [f]: v })}
                  onNature={k => changerLaRegle(i, { kind: kindToWrite(k) ?? null })} onObjectif={onAjouterObjectif && (() => viser(p, 'principe'))}
                  onDupliquer={() => restructurer({ principles: dupliquerPrincipe(principles, i) })}
                  onSupprimer={async () => { if (await confirmer({ title: 'Supprimer cette ligne ?', description: `${nomEx(p.name)}, ${(ROLES[p.tier as Role] ?? '').toLowerCase()}`, confirmLabel: 'Supprimer', tone: 'destructive' })) { setOuverte(null); restructurer({ principles: principles.filter((_, k) => k !== i) }); }; }} />;
              })}{regles.length === 0 && <tr><td colSpan={11} className="mut">Aucune ligne.</td></tr>}</tbody></table></div>
            <Menu align="center" entrees={mouvements.length ? mouvements.map(m => ({ t: nomEx(m), f: () => ajouterUneRegle(m) })) : [{ h: "Ajoute d'abord un mouvement principal" }]}>
              <button type="button" className="addl"><Ic n="plus" />Ajouter une ligne</button></Menu>
          </Carte>
        )}

        <Carte titre={kine ? 'Mes exercices' : 'Renforcement'} tab>
          <div className="def"><table className="t tr-t"><thead><tr><th>Exercice</th><th className="n">Séries</th><th className="n">Reps</th><th className="n">Kg, semaine 1</th><th className="n">Ajout par semaine</th><th className="n">Repos</th><th className="n">RPE</th><th /></tr></thead>
            <tbody>{jours.map(d => {
              const L = miennes.filter(x => x.a.day === d.day);
              let lettre = -1;
              return [
                <tr key={d.day} className={`jr ${L.length || Object.keys(d.tiers).length ? '' : 'off'}`}><td colSpan={7}><span>{nomDe(d)}{!L.length && !Object.keys(d.tiers).length && <span className="ter pt" style={{ marginLeft: 8 }}>repos</span>}</span></td>
                  <td className="n"><Menu align="end" recherche="Chercher un exercice" entrees={() => { const E = (L: string[]) => L.map(e => ({ t: nomEx(e), f: () => ajouterUneLigne(d.day, e) })); return [...E(miensDeLaListe), ...(autres.length ? [{ h: kine ? 'Exercices du coach' : 'Exercices de kiné' }, ...E(autres)] : [])]; }}>
                    <button type="button" className="i" aria-label={`Ajouter un exercice, ${nomDe(d)}`}><Ic n="plus" /></button></Menu></td></tr>,
                ...L.flatMap(({ a, i }, k) => {
                  const gid = gidDe(a);
                  const membres = gid ? L.filter(x => gidDe(x.a) === gid) : [];
                  const enGroupe = membres.length > 1;
                  const premier = enGroupe && gidDe(L[k - 1]?.a ?? ({} as BaseAccessory)) !== gid;
                  const dernier = enGroupe && gidDe(L[k + 1]?.a ?? ({} as BaseAccessory)) !== gid;
                  if (premier) lettre += 1;
                  const suivante = L[k + 1];
                  const liable = suivante && !gidDe(suivante.a) && (!enGroupe || dernier);
                  return [
                    premier && <TeteDeGroupeDeTrame key={`g-${gid}`} a={a} taille={membres.length} ecrire={(f, v) => changerLaLigne(i, f, v)} onNature={n => changerLaNature(gid, n)} onDelier={() => delier(gid)} />,
                    <LigneDeRenfo key={`${forme}-${i}`} a={a} enGroupe={enGroupe} suite={enGroupe && !premier} dernierDuGroupe={dernier} lettre={enGroupe ? `${'ABCDEFGHIJ'[lettre] ?? 'Z'}${membres.findIndex(x => x.i === i) + 1}` : ''}
                      lib={lib} exercices={a.name && !exercices.includes(a.name) ? [a.name, ...exercices] : exercices} disques={disques} naturesPossibles={possibles} jours={joursNommes}
                      gestes={{
                        monter: echangerLesLignes(i, L[k - 1]?.i), descendre: echangerLesLignes(i, suivante?.i), lier: liable ? () => lier(i, suivante.i) : undefined,
                        dupliquer: () => restructurer({ accessories: dupliquerAccessoire(accessories, i) }), supprimer: () => void supprimerLaLigne(i), objectif: onAjouterObjectif && (() => viser(a, 'renfo')),
                      }}
                      onEcrire={(f, v) => changerLaLigne(i, f, v)} onNature={n => ecrire({ accessories: accessories.map((x, q) => (q === i ? { ...x, kind: kindToWrite(n) ?? null } : x)) })} />,
                  ];
                }),
              ];
            })}</tbody></table></div>
        </Carte>

        {!kine && (apercu?.canPropose || proposition) && (
          <div className="c12 repris"><DescriptionDeTrame proposition={proposition} echange={echange} change={apercu && aJour ? apercu.diff.changed : null} reporte={!!apercu?.alignable} enLigne={enLigne}
            redaction={redaction.isPending} application={application} onDecrire={decrire} onAppliquer={() => void appliquer()} onAbandonner={fermerLaProposition}
            onCreer={nom => creer.mutate({ category: 'exercices', name: nom }, { onSuccess: () => sansLInconnu(nom), onError: toastSaveError })}
            onRemplacer={(nom, par) => sansLInconnu(nom, b => ({ ...b, principles: b.principles.map(l => (l.name === nom ? { ...l, name: par } : l)), accessories: (b.accessories ?? []).map(l => (l.name === nom ? { ...l, name: par } : l)) }))} /></div>
        )}

        <div className="c12 tr-p">
          <div className="tl" style={{ margin: '8px 0 4px' }}><h2 style={{ fontSize: 22 }}>{proposition ? `La semaine ${visee} deviendrait` : kine ? 'Ta semaine donnera' : `La semaine ${visee} donnera`}</h2></div>
          {S.length > 0 ? <div className="cols">{S.map((s, i) => <SeancePrevue key={s.id || i} s={s as SessionEditing} ecart={proposition || reportable ? apercu?.diff.sessions[i] : undefined} />)}</div>
            : <p className="mut">{rempli ? (enLigne ? "L'aperçu se calcule…" : "L'aperçu s'affichera au retour du réseau.") : 'Rien à montrer tant que la trame est vide.'}</p>}
        </div>
      </div>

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

import type { BlockEditing, ExerciseEditing, SessionEditing, WeekEditing } from '@/api/types';
import { lignesCorrespondantes } from '@/components/training/exercise-progression-data';
import { formatEcrit, formatMinute } from '@/components/training/format';
import { isFreeRest } from '@/components/training/rest';
import { RPE_OPTIONS, rpeToNumber } from '@/lib/rpe';
import { parseSeconds } from '@/lib/time';
import { chargeSaisie } from '@/lib/weight';

/** CE QUE L'ÉCRAN DE SÉANCE DE L'ATHLÈTE LIT D'UNE LIGNE, sans React.
 *
 *  Tout ce qui décide d'un chiffre ou d'une couleur à l'écran vit ici, pour
 *  qu'une spec le voie sans monter le composant. Les mots, eux, restent au
 *  composant (`t()`). */

/* ── Les nombres ──────────────────────────────────────────────────────────── */

/** « 102.5 », « 105 » : pas de zéro inutile, le point comme dans tout l'app. */
export function nombre(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** Une durée en secondes comme la salle la dit : « 3' », « 3'30 », « 45" ». */
export function enMinutes(secondes: number): string {
  if (!Number.isFinite(secondes) || secondes <= 0) return '';
  const s = Math.round(secondes);
  if (s < 60) return `${s}"`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m}'${String(r).padStart(2, '0')}` : `${m}'`;
}

const texte = (v: string | null | undefined): string => (v ?? '').trim();

/* ── Noté ou pas ──────────────────────────────────────────────────────────── */

/** ⚠️ UN RPE SUFFIT POUR DIRE « FAIT » (décision du 15/12) : ni la charge ni
 *  les reps ne comptent, et le détail par série compte dès sa première note. */
export function estNotee(ex: ExerciseEditing): boolean {
  return texte(ex.feltRPE) !== '' || ex.feltRPEBySet.some(v => texte(v) !== '');
}

/** Les lignes que l'athlète note : l'échauffement ne se note pas. */
export function lignesANoter(session: SessionEditing): ExerciseEditing[] {
  return session.exercises.filter(e => e.kind !== 'warmup');
}

export function compteDeLaSeance(session: SessionEditing): { notees: number; total: number } {
  const lignes = lignesANoter(session);
  return { notees: lignes.filter(estNotee).length, total: lignes.length };
}

/** La ligne qui s'ouvre d'elle-même : la première pas encore notée. */
export function premiereANoter(session: SessionEditing): number | null {
  const i = session.exercises.findIndex(e => e.kind !== 'warmup' && !estNotee(e));
  return i >= 0 ? i : null;
}

/* ── Le clavier de RPE ────────────────────────────────────────────────────── */

const ECHELLE = RPE_OPTIONS.filter(v => v !== '');
const LARGEUR = 7;

/** Sept touches centrées sur le visé — sur 7 sans visé —, décalées par les
 *  flèches. 96 % des saisies tombent à 1,5 point du visé (mesuré le 15/12) :
 *  les sept touches les couvrent, les flèches donnent le reste de l'échelle. */
export function fenetreRPE(vise: string | null | undefined, decalage: number):
  { touches: string[]; debut: number; avant: boolean; apres: boolean } {
  const iVise = ECHELLE.indexOf(texte(vise));
  const centre = iVise >= 0 ? iVise : ECHELLE.indexOf('7');
  const max = ECHELLE.length - LARGEUR;
  const debut = Math.min(max, Math.max(0, centre - 3 + decalage));
  return { touches: ECHELLE.slice(debut, debut + LARGEUR), debut, avant: debut > 0, apres: debut < max };
}

/** Le décalage qui montre `valeur` — une note hors des sept touches reste
 *  visible, choisie, quand la ligne se rouvre. */
export function decalagePour(vise: string | null | undefined, valeur: string): number {
  const i = ECHELLE.indexOf(texte(valeur));
  if (i < 0) return 0;
  const { debut } = fenetreRPE(vise, 0);
  if (i < debut) return i - debut;
  if (i >= debut + LARGEUR) return i - (debut + LARGEUR - 1);
  return 0;
}

/** La couleur de l'échelle — les seuils de `rpeDotColor`, en noms de classe. */
export function couleurRPE(rpe: string | null | undefined): 'vert' | 'orange' | 'rouge' | null {
  const v = texte(rpe);
  const n = rpeToNumber(v);
  if (n === null) return null;
  if (v === 'FAIL' || n > 8.5) return 'rouge';
  if (n > 7.5) return 'orange';
  return 'vert';
}

/* ── La prescription ──────────────────────────────────────────────────────── */

/** Les répétitions telles qu'on les lit : « 6-8 », « 45 s », « 250 m ». */
export function repsLues(reps: string | null | undefined, unite: ExerciseEditing['repsUnit']): string {
  const r = texte(reps);
  if (!r || unite !== 'sec') return r;
  const s = parseSeconds(r);
  if (!s) return `${r} s`;
  return s < 60 ? `${s} s` : enMinutes(s);
}

/** « 3×5 » ; « 3 × 10-12 » dès qu'un des deux côtés n'est pas un seul mot. */
export function seriesFoisReps(sets: string | null | undefined, reps: string): string {
  const s = texte(sets);
  if (!s) return reps;
  if (!reps) return s;
  return /[\s\-/]/.test(s + reps) ? `${s} × ${reps}` : `${s}×${reps}`;
}

/** Le nombre de séries d'une ligne, borné : « 3-4 » se lit 4, rien se lit 1. */
export function nombreDeSeries(ex: Pick<ExerciseEditing, 'sets'>): number {
  const nums = texte(ex.sets).match(/\d+/g)?.map(Number) ?? [];
  const n = nums.length ? Math.max(...nums) : 1;
  return Math.min(10, Math.max(1, n));
}

/** La charge d'une série : ce que l'athlète a noté, sinon le prescrit. */
function chargesEffectives(ex: ExerciseEditing): number[] {
  const prescrit = chargeSaisie(ex.weight);
  if (ex.weightDoneBySet.some(v => texte(v) !== '')) {
    return Array.from({ length: Math.max(nombreDeSeries(ex), ex.weightDoneBySet.length) },
      (_, i) => chargeSaisie(ex.weightDoneBySet[i]) ?? prescrit)
      .filter((n): n is number => n !== null);
  }
  const fait = chargeSaisie(ex.weightDone);
  return fait !== null ? [fait] : prescrit !== null ? [prescrit] : [];
}

/** Le format qui se lit avant la prescription repliée : bleu s'il est minuté. */
export function formatDeLaLigne(ex: ExerciseEditing): { texte: string; bleu: boolean } | null {
  const ecrit = formatEcrit(ex);
  if (!ecrit) return null;
  const f = texte(ex.format).toUpperCase();
  if (f === 'CLUSTER') return { texte: ecrit.replace(/^CLUSTER/i, 'Cluster'), bleu: false };
  if (f === 'EMOM') {
    const total = parseSeconds(ex.clusterMode) * (parseInt(texte(ex.sets), 10) || 0);
    return { texte: total ? `EMOM ${enMinutes(total)}` : 'EMOM', bleu: true };
  }
  return { texte: f === 'AMRAP' ? ecrit : texte(ex.format), bleu: formatMinute(ex.format) };
}

export interface Repliee {
  format: { texte: string; bleu: boolean } | null;
  /** « 4×6 », « 15 reps », « 250 m » */
  volume: string;
  /** « 30 kg », « 102.5 → 107.5 kg », en or ; `null` sans charge. */
  charge: string | null;
  /** « prévu 30 » quand le fait s'écarte du prescrit. */
  prevu: string | null;
  /** La durée du repos à afficher (« 3' »), ou `null`. */
  repos: string | null;
}

/** LA LIGNE REPLIÉE.
 *
 *  ⚠️ UNE LIGNE NOTÉE NE REDIT PAS SON REPOS : il a été pris. Elle dit en
 *  revanche ce qui s'est écarté — la fourchette des charges quand elles ont
 *  varié, « prévu 30 » quand la seule charge diffère du prescrit. */
export function ligneRepliee(ex: ExerciseEditing, opts: { dansUnChrono: boolean; reposDuGroupe: boolean }): Repliee {
  const reps = repsLues(ex.repsDone || ex.reps, ex.repsUnit);
  const volume = opts.dansUnChrono
    ? (/^\d+$/.test(reps) && ex.repsUnit !== 'sec' ? `${reps} reps` : reps)
    : seriesFoisReps(ex.sets, reps);
  const prescrit = chargeSaisie(ex.weight);
  let charge: string | null = null;
  let prevu: string | null = null;
  if (estNotee(ex)) {
    const faites = chargesEffectives(ex);
    if (faites.length) {
      const min = Math.min(...faites);
      const max = Math.max(...faites);
      if (min !== max) charge = `${nombre(min)} → ${nombre(max)} kg`;
      else {
        charge = `${nombre(min)} kg`;
        if (prescrit !== null && prescrit !== min) prevu = nombre(prescrit);
      }
    }
  } else if (texte(ex.weight)) {
    charge = prescrit !== null ? `${nombre(prescrit)} kg` : `${texte(ex.weight)} kg`;
  }
  if (charge === '0 kg') charge = null;
  const rest = texte(ex.rest);
  const repos = !estNotee(ex) && !opts.reposDuGroupe && rest && !isFreeRest(rest)
    ? enMinutes(parseSeconds(rest)) || rest : null;
  return { format: formatDeLaLigne(ex), volume, charge, prevu, repos };
}

export interface Gros {
  series: string;
  reps: { valeur: string; ecart: boolean; secondes: boolean };
  /** `null` : pas de « à … kg ». */
  charge: { valeur: string; ecart: boolean } | null;
  /** Ce qui s'est écarté, au prescrit : « 30 kg », « 6 reps ». */
  prevu: { reps: string | null; charge: string | null };
}

/** LA PRESCRIPTION EN GROS, telle que l'athlète l'a faite : un chiffre corrigé
 *  prend la place du prescrit, en or, et le prescrit passe dessous. */
export function prescriptionEnGros(ex: ExerciseEditing): Gros {
  const secondes = ex.repsUnit === 'sec';
  const repsPrescrites = texte(ex.reps);
  const repsFaites = texte(ex.repsDone);
  const ecartReps = repsFaites !== '' && repsFaites !== repsPrescrites;
  const brut = (v: string) => (secondes ? (repsLues(v, 'sec').replace(/ s$/, '')) : v);
  const prescrit = chargeSaisie(ex.weight);
  const fait = chargeSaisie(ex.weightDone);
  const ecartCharge = fait !== null && fait !== prescrit;
  const montrerCharge = fait !== null || (prescrit !== null && prescrit > 0);
  return {
    series: texte(ex.sets),
    reps: { valeur: brut(ecartReps ? repsFaites : repsPrescrites), ecart: ecartReps, secondes },
    charge: montrerCharge ? { valeur: nombre((ecartCharge ? fait : prescrit) ?? 0), ecart: ecartCharge } : null,
    prevu: {
      reps: ecartReps ? repsLues(repsPrescrites, ex.repsUnit) : null,
      charge: ecartCharge && prescrit !== null ? `${nombre(prescrit)} kg` : null,
    },
  };
}

/** Le minuteur qu'une ligne propose : un EMOM ou un AMRAP de ligne se LANCE,
 *  le reste propose son repos. `null` : rien à lancer. */
export function minuteurDeLaLigne(ex: ExerciseEditing, reposDuGroupe: string | null):
  { genre: 'emom'; intervalle: number; tours: number } | { genre: 'amrap'; duree: number } | { genre: 'repos'; duree: number } | null {
  const f = texte(ex.format).toUpperCase();
  if (f === 'AMRAP') {
    const d = parseSeconds(ex.clusterMode);
    return d ? { genre: 'amrap', duree: d } : null;
  }
  if (formatMinute(f)) {
    const dans = f.match(/^E(.+)MOM$/)?.[1] ?? '';
    const intervalle = parseSeconds(ex.clusterMode) || parseSeconds(dans.replace(/'(\d+)$/, ':$1').replace(/'$/, ':00')) || 60;
    return { genre: 'emom', intervalle, tours: parseInt(texte(ex.sets), 10) || 1 };
  }
  const rest = reposDuGroupe ?? texte(ex.rest);
  if (!rest || isFreeRest(rest)) return null;
  const d = parseSeconds(rest);
  return d ? { genre: 'repos', duree: d } : null;
}

/* ── Série par série ──────────────────────────────────────────────────────── */

export interface Serie {
  reps: string; repsEcart: boolean;
  charge: string; chargeEcart: boolean;
  rpe: string;
}

/** Une rangée par série, pré-remplie avec le prévu. */
export function seriesDeLaLigne(ex: ExerciseEditing): Serie[] {
  const n = Math.max(nombreDeSeries(ex), ex.feltRPEBySet.length, ex.repsDoneBySet.length, ex.weightDoneBySet.length);
  const reps = texte(ex.reps);
  const prescrit = chargeSaisie(ex.weight);
  return Array.from({ length: n }, (_, i) => {
    const r = texte(ex.repsDoneBySet[i]);
    const c = chargeSaisie(ex.weightDoneBySet[i]);
    return {
      reps: r || reps,
      repsEcart: r !== '' && r !== reps,
      charge: c !== null ? nombre(c) : prescrit !== null && prescrit > 0 ? nombre(prescrit) : '',
      chargeEcart: c !== null && c !== prescrit,
      rpe: texte(ex.feltRPEBySet[i]),
    };
  });
}

/** La série qui attend son RPE : la première sans, sinon la dernière. */
export function serieEnCours(series: Serie[]): number {
  const i = series.findIndex(s => s.rpe === '');
  return i >= 0 ? i : series.length - 1;
}

/* ── La fin ───────────────────────────────────────────────────────────────── */

const moyenne = (ns: number[]): number | null => ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null;

/** LE CONSTAT DE FIN : le RPE moyen face au visé, et ce qui s'est écarté.
 *
 *  L'écart d'une ligne est la série la plus LOIN du prescrit, avec son signe :
 *  une série à +5 kg ne s'efface pas derrière deux séries au prévu. */
export function bilanDeLaSeance(session: SessionEditing): {
  rpeMoyen: number | null; viseMoyen: number | null; ecarts: { nom: string; delta: number }[];
} {
  const lignes = lignesANoter(session).filter(estNotee);
  const ressentis = lignes.map(e => rpeToNumber(e.feltRPE)).filter((n): n is number => n !== null);
  const vises = lignes.map(e => rpeToNumber(e.aimedRPE)).filter((n): n is number => n !== null);
  const ecarts: { nom: string; delta: number }[] = [];
  for (const e of lignes) {
    const prescrit = chargeSaisie(e.weight);
    if (prescrit === null) continue;
    const deltas = chargesEffectives(e).map(c => c - prescrit);
    const loin = deltas.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
    if (loin !== 0) ecarts.push({ nom: (texte(e.name).split(/\s+/)[0] ?? '').toLowerCase(), delta: loin });
  }
  return { rpeMoyen: moyenne(ressentis), viseMoyen: moyenne(vises), ecarts };
}

/** « +5 kg », « −2.5 kg » — le vrai signe moins. */
export function deltaLu(delta: number): string {
  return `${delta > 0 ? '+' : '−'}${nombre(Math.abs(delta))} kg`;
}

/* ── L'historique ─────────────────────────────────────────────────────────── */

/** Une semaine du volet d'historique : un point de chaque courbe, une rangée
 *  des chiffres. */
export interface SemaineDuVolet {
  label: string;
  numero: number;
  /** Faux pour une semaine passée où la ligne existe sans trace : elle tient
   *  sa place sur l'axe, sans point ni chiffre. */
  notee: boolean;
  /** « 4×3 », « 3 × 10-12 ». */
  volume: string;
  /** La charge de travail : la plus lourde des séries. */
  charge: number | null;
  /** « 100 », ou « 100–105 » quand les séries n'ont pas porté la même charge. */
  chargeLue: string | null;
  /** Les RPE notés, série par série (un seul quand la ligne est notée d'un bloc). */
  rpes: number[];
  /** Leur moyenne, au dixième. */
  rpe: number | null;
  vise: number | null;
  /** La semaine qu'on est en train de faire : sa charge est celle prévue. */
  courante: boolean;
  /** Les reps faites série par série, quand l'athlète les a notées ; `null` sinon. */
  repsParSerie: RepsDeSerie[] | null;
  /** Le repos pris, « 2'45 » ; `null` s'il n'a pas été noté. */
  repos: string | null;
  /** Le mot laissé sur la ligne. */
  mot: string | null;
}

/** Une case vide vaut le prescrit : l'écran n'écrit que ce que l'athlète tape. */
export interface RepsDeSerie { valeur: string; ecart: boolean }

/** Le repos pris tel qu'on le lit : des secondes deviennent « 2'45 », un texte
 *  libre reste tel quel, zéro ne dit rien. */
function reposLu(v: string | null | undefined): string | null {
  const r = texte(v);
  if (!r) return null;
  if (/^\d+(:\d+)?$/.test(r)) return enMinutes(parseSeconds(r)) || null;
  return r;
}

/** Ce qui s'écrit sous les chiffres d'une semaine : reps par série, repos, mot. */
function aCoteDesChiffres(ligne: ExerciseEditing): Pick<SemaineDuVolet, 'repsParSerie' | 'repos' | 'mot'> {
  const prescrites = texte(ligne.reps);
  const repsParSerie = ligne.repsDoneBySet.some(v => texte(v))
    ? Array.from({ length: Math.max(nombreDeSeries(ligne), ligne.repsDoneBySet.length) }, (_, i) => {
        const r = texte(ligne.repsDoneBySet[i]);
        return { valeur: r || prescrites, ecart: r !== '' && r !== prescrites };
      })
    : null;
  return { repsParSerie, repos: reposLu(ligne.restActual), mot: texte(ligne.athleteFeedback) || null };
}

const porteUneTrace = (s: SemaineDuVolet) => s.notee || s.repsParSerie !== null || s.repos !== null || s.mot !== null;

const auDixieme = (n: number) => Math.floor(n * 10 + 0.5) / 10;

function semaineDuVolet(numero: number, ligne: ExerciseEditing, courante: boolean, notee = true): SemaineDuVolet {
  const label = `S${numero}`;
  const aCote = courante ? { repsParSerie: null, repos: null, mot: null } : aCoteDesChiffres(ligne);
  if (!notee) {
    return { label, numero, notee, volume: seriesFoisReps(ligne.sets, repsLues(ligne.reps, ligne.repsUnit)),
             charge: null, chargeLue: null, rpes: [], rpe: null, vise: rpeToNumber(texte(ligne.aimedRPE)), courante, ...aCote };
  }
  const notes = ligne.feltRPEBySet.some(v => texte(v)) ? ligne.feltRPEBySet : [ligne.feltRPE];
  const rpes = notes.map(v => rpeToNumber(texte(v))).filter((n): n is number => n !== null);
  const charges = chargesEffectives(ligne).filter(c => c > 0);
  const bas = charges.length ? Math.min(...charges) : null;
  const haut = charges.length ? Math.max(...charges) : null;
  return {
    label,
    numero,
    notee,
    // Les reps série par série s'écrivent dessous : le volume garde le prescrit.
    volume: seriesFoisReps(ligne.sets, repsLues((aCote.repsParSerie ? null : ligne.repsDone) || ligne.reps, ligne.repsUnit)),
    charge: haut,
    chargeLue: haut === null ? null : bas !== haut ? `${nombre(bas!)}–${nombre(haut)}` : nombre(haut),
    rpes,
    rpe: rpes.length ? auDixieme(rpes.reduce((a, b) => a + b, 0) / rpes.length) : null,
    vise: rpeToNumber(texte(ligne.aimedRPE)),
    courante,
    ...aCote,
  };
}

/** Les semaines passées de la ligne, de la plus ancienne à la plus récente,
 *  puis la semaine en cours. Aucune semaine passée : rien du tout.
 *
 *  ⚠️ LE SUIVI N'AFFICHE QUE CE QUI PORTE UNE TRACE : une semaine passée où la
 *  ligne n'a ni RPE ni charge notée ne montre ni charge ni RPE — seulement ce
 *  que l'athlète a écrit (reps par série, repos, mot). Entre deux semaines
 *  tracées, elle garde sa place (« pas notée ») : sans elle, deux semaines
 *  d'écart se liraient comme une. La semaine en cours dit ce qui est prévu —
 *  elle se lit comme telle, jamais comme un réalisé. */
export function historiqueDuVolet(session: SessionEditing, exerciseIndex: number,
  blockWeeks: WeekEditing[], semaineCourante: number): SemaineDuVolet[] {
  const avant = blockWeeks.filter(w => w.weekNumber < semaineCourante);
  const toutes = lignesCorrespondantes(session, exerciseIndex, avant).flatMap(({ semaine, ligne }) => {
    if (!ligne) return [];
    const traceDeCharge = texte(ligne.weightDone) !== '' || ligne.weightDoneBySet.some(v => texte(v));
    return [semaineDuVolet(semaine.weekNumber, ligne, false, estNotee(ligne) || traceDeCharge)];
  });
  const premiere = toutes.findIndex(porteUneTrace);
  const ici = session.exercises[exerciseIndex];
  if (premiere < 0 || !ici) return [];
  return [...toutes.slice(premiere), semaineDuVolet(semaineCourante, ici, true)];
}

/** LA DERNIÈRE FOIS : la semaine passée la plus récente qui porte une trace —
 *  ce que la ligne ouverte rappelle avant de refaire l'exercice. */
export function derniereFois(semaines: SemaineDuVolet[]): SemaineDuVolet | null {
  const passees = semaines.filter(s => !s.courante && porteUneTrace(s));
  return passees[passees.length - 1] ?? null;
}

/** « 7 → 8 » quand le RPE a bougé d'une série à l'autre, sinon la moyenne. */
export function rpeDeLaSemaine(s: Pick<SemaineDuVolet, 'rpes' | 'rpe'>): string | null {
  const premier = s.rpes[0], dernier = s.rpes[s.rpes.length - 1];
  if (s.rpes.length > 1 && premier !== dernier) return `${nombre(premier)} → ${nombre(dernier)}`;
  return s.rpe !== null ? nombre(s.rpe) : null;
}

/* ── Le repos pris ────────────────────────────────────────────────────────── */

const ECHELLE_DE_REPOS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 270, 300, 360, 480, 600, 900];

/** Neuf touches : deux sous le prescrit, le prescrit, puis au-dessus — le
 *  repos mesuré par le minuteur y entre à sa place. */
export function touchesDuRepos(prescrit: number, mesure: number | null): number[] {
  const p = prescrit > 0 ? prescrit : 120;
  const toutes = [...new Set([...ECHELLE_DE_REPOS, p, ...(mesure && mesure > 0 ? [mesure] : [])])].sort((a, b) => a - b);
  const i = toutes.indexOf(p);
  const debut = Math.max(0, i - 2);
  return toutes.slice(debut, debut + 9);
}

/* ── Corriger un chiffre ──────────────────────────────────────────────────── */

/** Les reps proposées : celles d'une fourchette (« 6-8 » → 6, 7, 8), sinon le
 *  prescrit et ses voisins. */
export function touchesDeReps(reps: string | null | undefined): string[] {
  const r = texte(reps);
  const f = r.match(/^(\d+)\s*[-/]\s*(\d+)$/);
  if (f) {
    const a = Number(f[1]);
    const b = Number(f[2]);
    if (b > a && b - a <= 8) {
      const bas = Math.max(0, a - 1);
      return Array.from({ length: Math.min(9, b - bas + 2) }, (_, i) => String(bas + i));
    }
  }
  const n = parseInt(r, 10);
  if (!Number.isFinite(n)) return Array.from({ length: 9 }, (_, i) => String(i + 1));
  const debut = Math.max(0, n - 4);
  return Array.from({ length: 9 }, (_, i) => String(debut + i));
}

/** Les charges proposées : le prescrit au milieu, par 2.5 kg. */
export function touchesDeCharge(weight: string | null | undefined): string[] {
  const p = chargeSaisie(weight) ?? 20;
  const debut = Math.max(0, p - 4 * 2.5);
  return Array.from({ length: 9 }, (_, i) => nombre(debut + i * 2.5));
}

/* ── Le volet de semaine ──────────────────────────────────────────────────── */

export function compteDeLaSemaine(week: WeekEditing): { notees: number; total: number } {
  return (week.sessions ?? []).reduce((acc, s) => {
    const c = compteDeLaSeance(s);
    return { notees: acc.notees + c.notees, total: acc.total + c.total };
  }, { notees: 0, total: 0 });
}

export type EtatDuBloc = 'termine' | 'en-cours' | 'a-venir';

/** L'état d'un bloc par ses dates, sinon par celles de ses semaines.
 *
 *  ⚠️ SANS AUCUNE DATE, C'EST SA PLACE QUI PARLE : un bloc rangé avant celui
 *  qu'on regarde est fini, un bloc rangé après est à venir. Dire « en cours »
 *  de chacun en mettrait plusieurs en cours à la fois. */
export function etatDuBloc(bloc: Pick<BlockEditing, 'startDate' | 'endDate' | 'weeks'>, aujourdhui: string,
                           place: 'avant' | 'apres' | null = null): EtatDuBloc {
  const semaines = bloc.weeks ?? [];
  const debut = bloc.startDate || semaines[0]?.startDate || null;
  const fin = bloc.endDate || semaines[semaines.length - 1]?.endDate || null;
  if (fin && fin < aujourdhui) return 'termine';
  if (debut && debut > aujourdhui) return 'a-venir';
  if (debut || fin || !place) return 'en-cours';
  return place === 'avant' ? 'termine' : 'a-venir';
}

/** La semaine qu'on ouvre en choisissant un autre bloc : la dernière d'un bloc
 *  fini, la première d'un bloc à venir, celle du jour sinon. */
export function semaineAOuvrir(bloc: Pick<BlockEditing, 'startDate' | 'endDate' | 'weeks'>, aujourdhui: string,
                               place: 'avant' | 'apres' | null = null): WeekEditing | undefined {
  const semaines = bloc.weeks ?? [];
  const etat = etatDuBloc(bloc, aujourdhui, place);
  if (etat === 'termine') return semaines[semaines.length - 1];
  if (etat === 'a-venir') return semaines[0];
  return semaines.find(w => (w.startDate ?? '') <= aujourdhui && aujourdhui <= (w.endDate ?? '9999'))
    ?? semaines[semaines.length - 1];
}

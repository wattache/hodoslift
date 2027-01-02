import type { ExerciseEditing, SessionEditing, WeekEditing } from '@/api/types';
import { formatEcrit } from '@/components/training/format';
import type { Groupe } from '@/lib/groupe';
import { grouperExercices, libelleGroupe, estChronometre } from '@/lib/groupe';
import { derniereSerieNotee } from '@/lib/par-serie';
import { ligneEstFaite } from '@/lib/realise';
import { isTraining } from '@/lib/exercise-kind';
import { ecartDesRessentis, rpeToNumber } from '@/lib/rpe';
import { parseSeconds } from '@/lib/time';
import { exerciseTonnage, tonnagePrevu } from '@/lib/tonnage';
import { afficherVariantes } from '@/lib/variantes';
import { chargeSaisie } from '@/lib/weight';

/* Ce que les écrans de la bêta lisent d'une ligne. Aucune écriture ici. */

const txt = (v: string | null | undefined) => (v ?? '').trim();

/** « 82,5 » : la virgule, et jamais plus de deux décimales. */
export const fr = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
export const demi = (n: number) => fr(Math.round(n * 2) / 2);
/** Une charge saisie, relue avec la virgule ; le texte tel quel s'il n'est pas un nombre. */
export const kg = (v: string | null | undefined) => {
  const n = chargeSaisie(v);
  return n === null ? txt(v) : /^\s*\d+([.,]\d+)?\s*$/.test(v ?? '') ? fr(n) : txt(v);
};

export function tours(x: Pick<ExerciseEditing, 'sets'>): number {
  const nums = txt(x.sets).match(/\d+/g)?.map(Number) ?? [];
  return Math.min(20, Math.max(1, nums.length ? Math.max(...nums) : 1));
}

/** Les séries qui comptent : celles que l'athlète dit avoir faites, sinon les prévues. */
export const nbSeries = (x: Pick<ExerciseEditing, 'sets' | 'seriesFaites'>) => x.seriesFaites ?? tours(x);

export interface SerieLue {
  reps: string; kg: string; rpe: string;
  /** Le ressenti, et rien d'autre : la même règle que `ligneEstFaite`, série par série. */
  faite: boolean;
  /** Ce que l'athlète a écrit sans l'avoir encore noté : ni fait, ni le prévu. */
  kgEcrit: boolean; repsEcrites: boolean;
}

/** Les séries, une par une : le réel s'il est saisi, le prévu sinon.
 *  Une valeur unique sur la ligne vaut pour toutes ses séries ; dès qu'un détail
 *  existe, une série sans valeur a été faite comme prévu. */
export function series(x: ExerciseEditing): SerieLue[] {
  const n = Math.max(nbSeries(x), derniereSerieNotee(x));
  const lit = (detail: string[], seul: string | null, i: number) =>
    detail.some(v => txt(v)) ? txt(detail[i]) : txt(seul);
  return Array.from({ length: n }, (_, i) => {
    const rpe = lit(x.feltRPEBySet, x.feltRPE, i);
    const r = lit(x.repsDoneBySet, x.repsDone, i);
    const k = lit(x.weightDoneBySet, x.weightDone, i);
    return { reps: r || txt(x.reps), kg: kg(k || x.weight), rpe, faite: rpe !== '', kgEcrit: k !== '', repsEcrites: r !== '' };
  });
}
/** « n sur … », lu par le coach : le nombre prévu, même quand l'athlète en a fait moins. */
export const seriesAttendues = (x: ExerciseEditing) => (x.seriesFaites != null ? tours(x) : series(x).length);

export type Ecart = '' | 'green' | 'hot' | 'red';
const TON = { echec: 'red', depasse: 'hot', tenu: 'green', 'sans-cible': '' } as const;

/** Le visé tenu : vert. Dépassé : orange. Raté : rouge. Sans visé, aucune couleur. */
export function ecart(rpe: string, vise: string | null | undefined): Ecart {
  return rpe ? TON[ecartDesRessentis([{ feltRPE: rpe, aimedRPE: txt(vise).replace(',', '.') }])] : '';
}
/** Le même code pour une moyenne, face à la moyenne visée. */
export const ecartMoyen = (m: number | null, v: number | null): Ecart => (m === null || v === null ? '' : m > v + 0.05 ? 'hot' : 'green');

/** Hors de ce que le coach avait écrit. Une fourchette (« 8/10 », « 8-10 ») se tient de bout en bout,
 *  « 8+ » n'a pas de plafond ; sans nombre prévu, il n'y a pas d'écart possible. */
export function horsPlan(fait: string, prevu: string | null | undefined): boolean {
  const nombres = (v: string) => (v.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => parseFloat(n.replace(',', '.')));
  const plan = nombres(txt(prevu));
  if (!plan.length || txt(fait) === txt(prevu)) return false;
  const haut = /\+\s*$/.test(txt(prevu)) ? Infinity : Math.max(...plan);
  return nombres(fait).some(n => n < Math.min(...plan) || n > haut);
}

export const ditRPE = (r: string) => (r === 'FAIL' ? 'Raté' : r === 'Sub5' ? '< 5' : r.replace('.', ','));

export function rpeDeLaLigne(x: ExerciseEditing): number | null {
  return x.feltRPE === 'FAIL' ? null : rpeToNumber(x.feltRPE);
}

/** Ce que dit une ligne faite : « RPE 8 », « Raté » ; rien tant qu'elle ne l'est pas. */
export function etat(x: ExerciseEditing): { texte: string; ton: Ecart } | null {
  if (!ligneEstFaite(x)) return null;
  if (x.feltRPE === 'FAIL' || x.feltRPEBySet.includes('FAIL')) return { texte: 'Raté', ton: 'red' };
  const n = rpeToNumber(x.feltRPE);
  if (n === null) return { texte: 'Sans RPE', ton: 'hot' };
  return { texte: x.feltRPE === 'Sub5' ? 'RPE < 5' : `RPE ${demi(n)}`, ton: ecart(String(n), x.aimedRPE) };
}

export const estFaite = ligneEstFaite;
/** Toutes ses séries sont faites : ce que « 3 sur 7 » compte, partout. */
export const finie = (x: ExerciseEditing) => series(x).every(s => s.faite);
export const reps = (x: Pick<ExerciseEditing, 'reps' | 'repsUnit'>) =>
  txt(x.reps) ? `${txt(x.reps)}${x.repsUnit === 'sec' ? ' s' : ''}` : '–';

/** « 3 × 8 × 82,5 kg » */
export function volume(x: ExerciseEditing, charge = true): string {
  const k = kg(x.weight);
  return `${txt(x.sets) || '1'} × ${reps(x)}${charge && k && k !== '0' ? ` × ${k}${/\d$/.test(k) ? ' kg' : ''}` : ''}`;
}

const NATURES: Record<string, string> = { warmup: 'Échauffement', rehab: 'Kiné' };

export function precisions(x: ExerciseEditing, nature = true): string[] {
  return [
    afficherVariantes(x.variant),
    formatEcrit(x),
    txt(x.tempo) && `Tempo ${txt(x.tempo)}`,
    txt(x.assistance) && `${txt(x.assistance)}${x.assistanceResiste ? ', résiste' : ''}`,
    nature && NATURES[x.kind ?? ''],
  ].filter((v): v is string => !!v);
}

export function mmss(v: string | number | null | undefined): string {
  const s = typeof v === 'number' ? v : parseSeconds(v);
  if (!s) return '';
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/* ── Volume : la règle est dans `lib/tonnage`, le fait et le prévu séparés ── */
export const volumeFait = (x: ExerciseEditing) => (ligneEstFaite(x) ? exerciseTonnage(x) : 0);
export const volumePrevu = (x: ExerciseEditing) => (isTraining(x) ? tonnagePrevu(x) ?? 0 : 0);
export const tonnes = (k: number) => (k >= 1000 ? `${fr(Math.round(k / 100) / 10)} t` : `${Math.round(k)} kg`);

export const moyenne = (l: (number | null)[]): number | null => {
  const v = l.filter((n): n is number => n !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/* ── Groupes ── */
export interface GroupeLu extends Groupe { lettre: string; chrono: boolean; nom: string; dit: string }

/** Les blocs de la séance, bisets et chronos nommés, une lettre par groupe. */
export function groupes(s: SessionEditing): GroupeLu[] {
  let g = 0;
  return grouperExercices(s).map(b => {
    if (!b.id) return { ...b, lettre: '', chrono: false, nom: '', dit: '' };
    const x = b.exercices[0].exercice;
    const chrono = estChronometre(b.nature);
    const n = txt(b.sets) || '1';
    const t = `${n} tour${n === '1' ? '' : 's'}`;
    const r = mmss(b.rest);
    const deux = b.exercices.length === 2 ? 'les deux' : 'le dernier';
    const dit = b.nature === 'amrap' ? `le plus de tours en ${mmss(x.clusterMode) || '?'}`
      : b.nature === 'emom' ? `${t}, un départ toutes les ${parseSeconds(x.clusterMode) || '?'} s`
      : b.nature === 'dropset' ? `${t}, on baisse la charge sans repos`
      : `${t}${r ? `, repos ${r} après ${deux}` : ''}`;
    return { ...b, lettre: 'ABCDEFGHIJ'[g++] ?? 'Z', chrono, nom: libelleGroupe(b.exercices.length, b.nature), dit };
  });
}

/* ── La même ligne, une autre semaine ── */
const cle = (x: ExerciseEditing) =>
  `${txt(x.name).toUpperCase()}|${[...(x.variant ?? [])].map(v => v.toUpperCase()).sort().join('+')}|${x.tier ?? ''}`;

/** La ligne correspondante d'une autre semaine : même séance (par son nom, sinon
 *  son rang), même exercice, même rang parmi ses semblables. */
export function trouve(w: WeekEditing | undefined, s: SessionEditing, si: number, x: ExerciseEditing): ExerciseEditing | null {
  if (!w || !txt(x.name)) return null;
  const nom = txt(s.name).toLowerCase();
  const S = w.sessions ?? [];
  const autre = S.find(y => nom && txt(y.name).toLowerCase() === nom) ?? S[si];
  if (!autre) return null;
  const rang = s.exercises.filter(y => cle(y) === cle(x)).indexOf(x);
  return autre.exercises.filter(y => cle(y) === cle(x))[Math.max(0, rang)] ?? null;
}

export const sansAccent = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
/** Les noms de la bibliothèque sont en capitales ; l'écran les lit en phrase. */
export const nomEx = (n: string | null | undefined) => {
  const t = txt(n);
  return t && t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t;
};

/** « 3:30 » et « 3'30 » tapés à la main deviennent des secondes ; le reste passe tel quel. */
export function repos(v: string): string {
  const m = v.trim().match(/^(\d+)\s*[:'’h]\s*(\d{1,2})$/);
  return m ? String(+m[1] * 60 + +m[2]) : v.trim();
}
export const point = (v: string) => v.trim().replace(',', '.');
export const reposPris = (x: ExerciseEditing) => { const v = txt(x.restActual); return v && (mmss(v) || v); };

/** L'échelle du ressenti, et ce que chaque note veut dire. */
export const ECHELLE: [string, string][] = [
  ['Sub5', 'Échauffement, ou presque'], ['5', 'Très facile'], ['5.5', 'Très facile'], ['6', 'Facile'], ['6.5', 'Trois ou quatre reps en réserve'], ['7', 'Trois reps en réserve'], ['7.5', 'Deux ou trois reps en réserve'],
  ['8', 'Deux reps en réserve'], ['8.5', 'Une ou deux reps en réserve'], ['9', 'Une rep en réserve'], ['9.5', 'Peut-être une rep en réserve'], ['10', 'Plus rien en réserve'], ['FAIL', 'Série pas terminée'],
];

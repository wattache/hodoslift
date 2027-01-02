import type { ExerciseEditing, SessionEditing } from '@/api/types';
import i18n from '@/i18n';
import { isTraining } from "@/lib/exercise-kind";

/** Ce que le calcul lit d'une ligne, qu'elle vienne de l'arbre, de l'éditeur ou
 *  du tableau de bloc. */
type LignePesee = {
  sets?: string | null; seriesFaites?: number | null; reps?: string | null; repsUnit?: string | null; weight?: string | null;
  repsDone?: string | null; weightDone?: string | null; feltRPE?: string | null;
  feltRPEBySet?: string[] | null; repsDoneBySet?: string[] | null; weightDoneBySet?: string[] | null;
};

/** Le premier nombre d'une saisie, virgule ou point — `ff_num`. Une fourchette
 *  « 8-10 » vaut donc sa borne basse. */
function nombre(v: string | null | undefined): number | null {
  const lu = /-?\d+(?:\.\d+)?/.exec((v ?? '').replaceAll(',', '.'));
  return lu ? Number(lu[0]) : null;
}
const estEchec = (v: string | null | undefined) => (v ?? '').trim().toUpperCase() === 'FAIL';

/** Les séries TENUES, par position (`ff_ressentis`, `ff_positions_tenues`). Sans
 *  échec, toutes les séries que l'athlète dit avoir faites, à défaut les
 *  prescrites (`ff_series_comptees`) ; dès qu'un échec est noté par série,
 *  seules les cases remplies hors échec. */
function positionsTenues(x: LignePesee): number[] | null {
  const sets = x.seriesFaites ?? nombre(x.sets);
  const saisi = x.feltRPEBySet ?? [];
  const detail = saisi.length === 0 && sets === 1 && estEchec(x.feltRPE) ? ['FAIL'] : saisi;
  if (detail.some(estEchec)) return detail.flatMap((v, i) => ((v ?? '').trim() && !estEchec(v) ? [i] : []));
  if (sets === null) return null;
  return Array.from({ length: Math.max(0, Math.round(sets)) }, (_, i) => i);
}

/** Ce que vaut une série sans valeur à elle. ⚠️ Saisi par série, le scalaire est la
 *  MOYENNE des cases remplies : une case vide vaut alors sa consigne, pas elle. */
function aDefaut(parSerie: string[] | null | undefined, fait: string | null | undefined, prevu: string | null | undefined): number | null {
  const detaille = (parSerie ?? []).some(v => nombre(v) !== null);
  return detaille ? nombre(prevu) ?? nombre(fait) : nombre(fait) ?? nombre(prevu);
}

/** LE TONNAGE D'UNE LIGNE : reps × charge de chaque série tenue, additionnés. Le
 *  réalisé prime sur le prescrit.
 *
 *  ⚠️ LA MÊME RÈGLE QUE `ff_tonnage`, et `docs/tonnage-par-serie.json` les tient
 *  ensemble : ne pas en écrire une troisième dans un écran.
 *
 *  `null` : pas de tonnage (charge inconnue, poids du corps, secondes). `0` : on
 *  sait que rien n'a été déplacé. */
export function tonnageDeLaLigne(x: LignePesee): number | null {
  if (x.repsUnit === 'sec') return null;
  const tenues = positionsTenues(x);
  if (tenues === null) return null;
  const reps = aDefaut(x.repsDoneBySet, x.repsDone, x.reps);
  const charge = aDefaut(x.weightDoneBySet, x.weightDone, x.weight);
  let kg = 0;
  for (const i of tenues) {
    const r = nombre(x.repsDoneBySet?.[i]) ?? reps;
    const c = nombre(x.weightDoneBySet?.[i]) ?? charge;
    if (r === null || c === null) return null;
    kg += r * c;
  }
  return kg;
}

/** Le même, sur la seule consigne. */
export function tonnagePrevu({ sets, reps, repsUnit, weight }: LignePesee): number | null {
  return tonnageDeLaLigne({ sets, reps, repsUnit, weight });
}

/** Ce qu'une ligne ajoute à un total. Un échauffement ou une ligne de kiné
 *  déplace une charge, mais ce n'est pas du volume d'entraînement : brokkr les
 *  exclut de ses agrégats (FRE-10). */
export function exerciseTonnage(ex: ExerciseEditing): number {
  return isTraining(ex) ? tonnageDeLaLigne(ex) ?? 0 : 0;
}

export function sessionTonnage(s: SessionEditing): number {
  return s.exercises.reduce((t, ex) => t + exerciseTonnage(ex), 0);
}



export function formatKg(kg: number): string {
  // Dans la langue de l'écran : « 12,5 t » en français, pas « 12.5 t ».
  if (kg >= 1000) return `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(kg / 1000)} t`;
  return `${Math.round(kg)} kg`;
}

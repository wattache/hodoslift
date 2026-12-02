import type { ExerciseKind } from '@/api/types';

/** À QUI EST UNE LIGNE — le pendant de `perimetre.NATURES_PAR_ROLE` (brokkr).
 *
 *  Une ligne `rehab` est au kiné ASSIGNÉ à l'athlète, les autres à son coach.
 *  Chacun édite les siennes et LIT celles de l'autre : l'écran n'offre donc un
 *  champ que sur les lignes que brokkr laissera écrire (règle d'affordance).
 *
 *  ⚠️ Ce module ne décide pas QUI écrit quoi — `athlete-selection` le dit, à
 *  partir des liens. Il ne fait que partager une séance en deux. */

export const TOUTES_LES_NATURES: ReadonlySet<ExerciseKind> = new Set(['training', 'warmup', 'rehab']);

type Ligne = { kind?: ExerciseKind | null };

/** Une ligne sans `kind` est de l'entraînement — comme partout (`exercise-kind`). */
export const natureDeLigne = (ligne: Ligne): ExerciseKind => ligne.kind || 'training';

/** La semaine porte-t-elle déjà une ligne de ces natures ? Tant que non, celui
 *  qui les écrit peut y GÉNÉRER les siennes — même si l'autre a déjà généré
 *  (brokkr, `generate-week`). */
export const porteUneLigneDe = (
  seances: readonly { exercises?: readonly Ligne[] }[], natures: ReadonlySet<ExerciseKind>,
): boolean => seances.some(seance => (seance.exercises ?? []).some(ligne => natures.has(natureDeLigne(ligne))));

/** Les semaines telles que le KINÉ les lit : celles de ses blocs, à SON numéro.
 *
 *  Le kiné a ses blocs dans les semaines du coach, et brokkr sert le numéro de
 *  chacune (`kineNumber`, absent avant son premier bloc). Ici on ne calcule
 *  rien : on écarte celles qui ne sont pas à lui, et on affiche son numéro.
 *
 *  ⚠️ POUR L'AFFICHAGE SEULEMENT : l'éditeur écrit par index et par id dans la
 *  liste ENTIÈRE. */
export function semainesDuKine<W extends { weekNumber: number; kineNumber?: number | null }>(weeks: readonly W[]): W[] {
  return weeks.filter(w => w.kineNumber != null).map(w => ({ ...w, weekNumber: w.kineNumber! }));
}

export interface PartDuVisiteur<L> {
  /** Les lignes qu'il écrit, dans l'ordre de la séance. */
  miennes: L[];
  /** Celles qu'il lit seulement. */
  autres: L[];
  /** Rang dans `miennes` → rang dans la séance ENTIÈRE, celui que l'éditeur attend. */
  versVrai: number[];
  /** Où tombe, dans la séance entière, le rang `i` de `miennes` — y compris
   *  `miennes.length`, « après ma dernière ligne ». */
  rangVrai: (i: number) => number;
}

/** Partage une séance entre ce que le visiteur écrit et ce qu'il lit.
 *
 *  ⚠️ LES RANGS SE TRADUISENT, ILS NE SE RECALCULENT PAS : l'éditeur désigne une
 *  ligne par sa place dans la séance entière. La vue du visiteur n'en montre
 *  qu'une partie, et chaque geste repasse par `versVrai` avant de l'atteindre. */
export function partDuVisiteur<L extends Ligne>(lignes: readonly L[], natures: ReadonlySet<ExerciseKind>): PartDuVisiteur<L> {
  const miennes: L[] = [];
  const autres: L[] = [];
  const versVrai: number[] = [];
  lignes.forEach((ligne, rang) => {
    if (natures.has(natureDeLigne(ligne))) { miennes.push(ligne); versVrai.push(rang); }
    else autres.push(ligne);
  });
  // Sans ligne à soi : le kiné commence en TÊTE de séance, le coach à la fin —
  // l'ordre que brokkr tient (`ranger_les_natures`).
  const debut = natures.has('rehab') && !natures.has('training') ? 0 : lignes.length;
  const rangVrai = (i: number) =>
    i < versVrai.length ? versVrai[i] : (versVrai.length ? versVrai[versVrai.length - 1] + 1 : debut);
  return { miennes, autres, versVrai, rangVrai };
}

/** Les lignes du kiné EN TÊTE, sans changer l'ordre de chacune des deux suites.
 *
 *  L'écho local de `ranger_les_natures` (brokkr), pour que le brouillon soit
 *  dans l'ordre où la séance sera relue : un rang envoyé au serveur se compte
 *  dans cet ordre-là. Trie EN PLACE (le tri de `Array` est stable). */
export function rangerLesNatures<L extends Ligne>(lignes: L[]): void {
  lignes.sort((a, b) => Number(natureDeLigne(b) === 'rehab') - Number(natureDeLigne(a) === 'rehab'));
}

/** Les natures qu'un visiteur peut DONNER à une ligne, dans l'ordre du cycle. */
export function naturesOffertes(natures: ReadonlySet<ExerciseKind>): ExerciseKind[] {
  return (['training', 'warmup', 'rehab'] as const).filter(k => natures.has(k));
}

import type { BlockEditing, ExerciseKind, MacrocycleEditing } from '@/api/types';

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

/** L'`id` du macro unique que `programmeDuKine` rend — il n'existe pas en base. */
export const MACRO_DU_KINE = 'kine';

/** Le programme tel que le KINÉ le lit : SES blocs et leurs semaines, sans macro.
 *
 *  Le kiné a ses blocs dans les semaines du coach, et un de ses blocs enjambe
 *  ceux du coach — voire ses macros. brokkr sert sur chaque semaine le rang de
 *  ce bloc (`kineBlock`) et son numéro dedans (`kineNumber`), absents avant son
 *  premier bloc. Ici on ne calcule rien : on range ses semaines par bloc, à son
 *  numéro. Vide tant qu'il n'a démarré aucun bloc.
 *
 *  ⚠️ POUR L'AFFICHAGE SEULEMENT. Une semaine garde son `id` ; le macro et les
 *  blocs rendus n'existent pas en base, et l'éditeur écrit par index et par id
 *  dans l'arbre du coach — `placeDeLaSemaine` dit où une semaine y vit. */
export function programmeDuKine(macros: readonly MacrocycleEditing[]): MacrocycleEditing[] {
  const blocs = new Map<number, BlockEditing>();
  for (const macro of macros) for (const bloc of macro.blocks) for (const semaine of bloc.weeks) {
    if (semaine.kineBlock == null || semaine.kineNumber == null) continue;
    // Le bloc du coach ne prête que sa FORME, que le type exige : de lui, la
    // barre ne lit rien — ni nom, ni trame.
    const sien = blocs.get(semaine.kineBlock)
      ?? { ...bloc, id: `${MACRO_DU_KINE}-${semaine.kineBlock}`, name: '', blockNumber: semaine.kineBlock, base: undefined, weeks: [] };
    sien.weeks.push({ ...semaine, weekNumber: semaine.kineNumber });
    blocs.set(semaine.kineBlock, sien);
  }
  if (blocs.size === 0) return [];
  const ranges = [...blocs.values()].sort((a, b) => a.blockNumber - b.blockNumber);
  for (const sien of ranges) sien.weeks.sort((a, b) => a.weekNumber - b.weekNumber);
  return [{ ...macros[0], id: MACRO_DU_KINE, name: '', blocks: ranges }];
}

/** Où une semaine vit dans l'arbre du COACH — les trois ids que la sélection et
 *  l'éditeur attendent. `null` si elle n'y est pas. */
export function placeDeLaSemaine(
  macros: readonly MacrocycleEditing[], weekId: string,
): { macroId: string; blockId: string; weekId: string } | null {
  for (const macro of macros) for (const bloc of macro.blocks) {
    if (weekId && bloc.weeks.some(w => w.id === weekId)) return { macroId: macro.id ?? '', blockId: bloc.id ?? '', weekId };
  }
  return null;
}


/** OÙ VIT LA TRAME D'UN BLOC DU KINÉ, dans l'arbre du coach : à la place de SA
 *  semaine 1 — celle du bloc qui porte la semaine donnée, ou de son dernier
 *  bloc quand elle n'est dans aucun.
 *
 *  ⚠️ LA TRAME EST RANGÉE PAR BLOC DU COACH, et un bloc du kiné en enjambe
 *  plusieurs : la sienne reste où il l'a écrite, dans le bloc du coach qui
 *  porte sa semaine 1. Depuis une semaine plus loin, la trame du bloc du coach
 *  COURANT est celle d'un bloc où il n'a rien écrit. */
export function placeDeLaTrameDuKine(
  macros: readonly MacrocycleEditing[], weekId: string | undefined,
): { macroId: string; blockId: string; weekId: string } | null {
  const siens = programmeDuKine(macros)[0]?.blocks ?? [];
  const sien = siens.find(b => b.weeks.some(w => w.id === weekId)) ?? siens[siens.length - 1];
  return placeDeLaSemaine(macros, sien?.weeks[0]?.id ?? '');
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

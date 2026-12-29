import type { BlockObjective, Principle } from '@/api/types';
import { memeLien, objectifDepuisLaLigne } from '@/lib/objectif-depuis-ligne';

/** L'OBJECTIF D'UNE LIGNE DE TRAME, choisi ligne par ligne (la bêta) : il vise ce que
 *  la ligne atteint au pic, et la suit tant qu'il dit la même chose qu'elle.
 *
 *  Un objectif corrigé à la main ne suit plus les chiffres, seulement l'identité de sa
 *  ligne (variantes, tempo, rôle) : sans elle, son avancement ne se lirait plus. */

const enKilos = (l: Principle) => (l.incrementUnit || 'kg') === 'kg';
const cible = (l: Principle, semaines: number) => objectifDepuisLaLigne(l, 'principe', semaines);
const lu = (v: string | null | undefined) => (v ?? '').trim().replace(',', '.');

/** Une ligne se vise quand elle a de quoi remplir un objectif, qui ne porte pas de RPE. */
export const estVisable = (l: Principle) =>
  !!lu(l.name) && !!lu(l.reps) && l.incrementUnit !== 'rpe' && (!!lu(l.weight) || !enKilos(l));

/** L'objectif dit-il exactement ce que la ligne vise ? */
export const ditLaLigne = (o: BlockObjective, l: Principle, semaines: number) => {
  const c = cible(l, semaines);
  return (['sets', 'reps', 'weightMin'] as const).every(f => lu(o[f]) === lu(c[f]));
};

/** Pour chaque ligne, le rang de l'objectif qu'elle porte, ou -1. Deux lignes de même
 *  identité n'ont qu'un objectif (brokkr refuse le second) : c'est celle dont il dit les chiffres. */
export function objectifsPortes(lignes: readonly Principle[], objectifs: readonly BlockObjective[], semaines: number): number[] {
  const cibles = lignes.map(l => cible(l, semaines));
  const portes = lignes.map(() => -1);
  objectifs.forEach((o, k) => {
    const siennes = cibles.flatMap((c, i) => (memeLien(o, c) ? [i] : []));
    const i = siennes.find(j => ditLaLigne(o, lignes[j], semaines)) ?? siennes[0];
    if (i !== undefined && portes[i] < 0) portes[i] = k;
  });
  return portes;
}

/** Où chaque ligne d'`avant` se retrouve dans `apres` : elle-même, sinon la même identité,
 *  sinon la seule ligne changée. -1 : elle est partie. */
function heritieres(avant: readonly Principle[], apres: readonly Principle[], semaines: number): number[] {
  const prises = new Set<number>();
  const vers = avant.map(l => { const j = apres.indexOf(l); if (j >= 0) prises.add(j); return j; });
  const memeLigne = (a: Principle, b: Principle) => memeLien(cible(a, semaines), cible(b, semaines));
  avant.forEach((l, i) => {
    if (vers[i] >= 0) return;
    const j = !prises.has(i) && apres[i] && memeLigne(l, apres[i]) ? i : apres.findIndex((x, q) => !prises.has(q) && memeLigne(l, x));
    if (j >= 0) { vers[i] = j; prises.add(j); }
  });
  const seules = vers.flatMap((j, i) => (j < 0 ? [i] : []));
  const libres = apres.flatMap((_, j) => (prises.has(j) ? [] : [j]));
  if (seules.length === 1 && libres.length === 1) vers[seules[0]] = libres[0];
  return vers;
}

/** La liste d'objectifs après un geste sur la trame, ou `null` s'il n'y a rien à écrire.
 *
 *  Une ligne qui part, ou qui passe au RPE, emmène son objectif, sauf s'il est atteint :
 *  c'est alors un résultat. `garder` : la trame entière est remplacée, rien ne se retire. */
export function objectifsSuivis(avant: readonly Principle[], apres: readonly Principle[], objectifs: readonly BlockObjective[],
                                semaines: number, { ensuite = semaines, garder = false }: { ensuite?: number; garder?: boolean } = {}): BlockObjective[] | null {
  const liste: (BlockObjective | null)[] = [...objectifs];
  const vers = heritieres(avant, apres, semaines);
  objectifsPortes(avant, objectifs, semaines).forEach((k, i) => {
    if (k < 0) return;
    const o = objectifs[k];
    const l = apres[vers[i]];
    if (!l || (l.incrementUnit === 'rpe' && avant[i].incrementUnit !== 'rpe')) { if (!garder && !o.atteintLe) liste[k] = null; return; }
    const c = cible(l, ensuite);
    // Une ligne encore sans charge n'avait rien à dire : son objectif la suit dès qu'elle parle.
    const suit = estVisable(l) && (ditLaLigne(o, avant[i], semaines) || !estVisable(avant[i]));
    const { sets, reps, weightMin } = suit ? c : o;
    const maj: BlockObjective = { ...o, ...c, id: o.id, sets, reps, weightMin, weightMax: o.weightMax, atteintLe: o.atteintLe };
    const pareil = (Object.keys(maj) as (keyof BlockObjective)[]).every(f => (typeof maj[f] === 'string' || maj[f] == null ? lu(maj[f] as string) === lu(o[f] as string) : maj[f] === o[f]));
    if (pareil) return;
    // L'identité où la ligne arrive a déjà son objectif : celui-là reste, il ne peut y en avoir deux.
    liste[k] = liste.some((x, q) => q !== k && x && memeLien(x, maj)) ? (o.atteintLe ? o : null) : maj;
  });
  return liste.every((o, k) => o === objectifs[k]) ? null : liste.filter((o): o is BlockObjective => o !== null);
}

/** Pose l'objectif de cette ligne, à la place de celui de la même identité, ou le retire. */
export function objectifsAvec(lignes: readonly Principle[], i: number, vise: boolean, objectifs: readonly BlockObjective[], semaines: number): BlockObjective[] {
  const c = cible(lignes[i], semaines);
  const k = objectifs.findIndex(o => memeLien(o, c));
  if (!vise) return objectifs.filter((_, q) => q !== k);
  return k < 0 ? [...objectifs, c] : objectifs.map((o, q) => (q === k ? { ...c, id: o.id } : o));
}

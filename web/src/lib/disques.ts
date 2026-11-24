/** LES DISQUES TECHNIQUES DE LA SALLE — un rappel au coach, pas un calcul : la
 *  génération applique l'incrément tel qu'écrit, et l'écran avertit quand il ne
 *  se charge pas avec ces disques. */

/** Les disques qu'une salle peut porter, en kg (le CHECK de `athletes`). */
export const DISQUES_TECHNIQUES = [0.25, 0.5, 1, 1.25, 1.5, 2, 2.5] as const;

/** À la barre, un disque se met DE CHAQUE CÔTÉ : il compte double.
 *  ⚠️ brokkr tient la même liste pour arrondir (`regles_par_semaine.A_LA_BARRE`) ;
 *  `test_regles_par_semaine.py` compare les deux. */
export const A_LA_BARRE = new Set(['SQUAT', 'BENCH PRESS', 'DEADLIFT']);

/** Les disques ajoutent toujours un multiple de 0,25 kg : on raisonne en quarts
 *  de kilo, des entiers, pour que 1,25 + 2,5 vaille exactement 3,75. */
const QUARTS = 4;

/** L'incrément `kg` se charge-t-il avec ces disques, sur ce mouvement ?
 *
 *  Les gros disques (5, 10…) n'entrent pas dans le compte : ils couvrent tout ce
 *  qui dépasse, par multiples de 5 kg. Ce qui reste doit se faire avec les
 *  disques techniques, en en prenant autant qu'on veut. Rien à avertir pour une
 *  décharge, un zéro, ou une salle sans disque coché. */
export function incrementChargeable(kg: number, disques: readonly number[], mouvement: string): boolean {
  if (!(kg > 0) || disques.length === 0) return true;
  const facteur = A_LA_BARRE.has(mouvement.trim().toUpperCase()) ? 2 : 1;
  const cible = Math.round(kg * QUARTS);
  if (Math.abs(cible - kg * QUARTS) > 1e-6) return false;
  const pas = disques.map(d => Math.round(d * QUARTS * facteur)).filter(p => p > 0);
  const gros = 5 * QUARTS * facteur;
  const atteint = new Array<boolean>(cible + 1).fill(false);
  atteint[0] = true;
  for (let v = 1; v <= cible; v++) {
    atteint[v] = [...pas, gros].some(p => p <= v && atteint[v - p]);
  }
  return atteint[cible];
}

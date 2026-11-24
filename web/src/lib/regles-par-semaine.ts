import type { Principle, RegleDeSemaine } from '@/api/types';
import { A_LA_BARRE } from '@/lib/disques';
import { nombre } from '@/lib/objectif-depuis-ligne';

/** LES SEMAINES QU'UNE LIGNE DE TRAME ENGENDRE (FRE-272), projetées dans l'éditeur.
 *
 *  ⚠️ UNE ESTIMATION, ET UNE SECONDE ÉCRITURE DE LA GÉNÉRATION : brokkr part de ce
 *  que l'athlète a FAIT (`semaine_suivante.py`), l'éditeur ne connaît que le
 *  prescrit. Les deux calculs jouent les mêmes cas
 *  (`api-python/tests/cas_regles_par_semaine.json`).
 *
 *  Seules les lignes à incrément en kilos (ou sans incrément) se projettent :
 *  avec les unités `sets` et `reps`, la ligne de semaine perd sa trame dès la
 *  première progression, et ses règles ne jouent plus. */

export type SemaineProjetee = {
  semaine: number;
  sets: string;
  /** La charge prescrite cette semaine, telle que la génération l'écrirait ; `null` effacée. */
  weight: string | null;
  regle: RegleDeSemaine | null;
};

type Ligne = Pick<Principle, 'name' | 'sets' | 'weight' | 'weightLocked' | 'increment' | 'incrementUnit' | 'weekRules'>;

/** Le pas de la salle sans disque technique coché. */
const PAS_PAR_DEFAUT = 2.5;

/** Le plus petit écart de charge que la salle permet, sur ce mouvement : le plus
 *  petit disque coché, doublé à la barre. Sans disque coché, 2,5 kg. */
export function pasDeDisque(mouvement: string | null | undefined, disques: readonly number[]): number {
  if (!disques.length) return PAS_PAR_DEFAUT;
  return Math.min(...disques) * (A_LA_BARRE.has((mouvement ?? '').trim().toUpperCase()) ? 2 : 1);
}

/** Au multiple de `pas` le plus proche ; à égale distance, vers le haut. */
export function arrondiAuDisque(kg: number, pas: number): number {
  return Math.round(Math.floor(kg / pas + 0.5) * pas * 100) / 100;
}

export const projetable = (l: Pick<Principle, 'incrementUnit'>) => ((l.incrementUnit ?? '') || 'kg') === 'kg';

export const regleDeLaSemaine = (l: Pick<Principle, 'weekRules'>, semaine: number) =>
  (l.weekRules ?? []).find(r => r.week === semaine) ?? null;

/** Les semaines 1 à `semaines`, ou `null` quand la ligne ne se projette pas. */
export function semainesProjetees(l: Ligne, semaines: number, disques: readonly number[]): SemaineProjetee[] | null {
  if (!projetable(l)) return null;
  const inc = nombre(l.increment);
  const pas = pasDeDisque(l.name, disques);
  let sets = l.sets ?? '';
  let texte: string | null = l.weight ?? null;
  let charge = nombre(texte);
  const sortie: SemaineProjetee[] = [{ semaine: 1, sets, weight: texte, regle: null }];
  for (let k = 2; k <= semaines; k++) {
    const regle = regleDeLaSemaine(l, k);
    if (regle?.loadPercent != null) {
      // Le pourcentage remplace l'incrément, et s'arrondit au disque. Sans
      // charge chiffrée, rien ne bouge.
      if (charge !== null) charge = arrondiAuDisque((charge * regle.loadPercent) / 100, pas);
    } else if ((l.increment ?? '').trim()) {
      if (charge !== null && inc !== null) charge = Math.round((charge + inc) * 100) / 100;
    } else if (!l.weightLocked) {
      // Sans incrément, la charge s'efface : rien ne la porte.
      charge = null;
      texte = null;
    }
    if (regle?.sets != null) sets = String(regle.sets);
    sortie.push({ semaine: k, sets, weight: charge !== null ? String(charge) : texte, regle });
  }
  return sortie;
}

/** La semaine du PIC : la dernière avant la première semaine allégée du bloc,
 *  ou la dernière du bloc. C'est elle que l'objectif vise. */
export function semaineDuPic(l: Pick<Principle, 'weekRules'>, semaines: number): number {
  const allegees = (l.weekRules ?? []).filter(r => r.loadPercent != null && r.week <= semaines).map(r => r.week);
  return allegees.length ? Math.min(...allegees) - 1 : semaines;
}

/** Les séries que la ligne porte en semaine `semaine` d'après ses règles. */
export function seriesALaSemaine(l: Pick<Principle, 'sets' | 'weekRules'>, semaine: number): string {
  let sets = l.sets ?? '';
  for (const r of [...(l.weekRules ?? [])].sort((a, b) => a.week - b.week)) {
    if (r.week <= semaine && r.sets != null) sets = String(r.sets);
  }
  return sets;
}

/** Les règles une fois celle de la semaine `semaine` posée (ou retirée, à `null`),
 *  triées. Une règle sans séries ni pourcentage n'existe pas. */
export function avecLaRegle(
  regles: readonly RegleDeSemaine[], semaine: number, regle: Omit<RegleDeSemaine, 'week'> | null,
): RegleDeSemaine[] {
  const autres = regles.filter(r => r.week !== semaine);
  const garde = regle && (regle.sets != null || regle.loadPercent != null);
  return [...autres, ...(garde ? [{ week: semaine, ...regle }] : [])].sort((a, b) => a.week - b.week);
}

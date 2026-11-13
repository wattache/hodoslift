import type { BlockObjective, Principle } from '@/api/types';
import {
  memeLien, nombre, objectifDepuisLaLigne, progressionSurSemaines, SEMAINES_PAR_DEFAUT,
} from '@/lib/objectif-depuis-ligne';

/** L'OBJECTIF DANS LA BASE (FRE-267) — le coach saisit l'objectif et l'incrément,
 *  le départ se déduit. La semaine 1 porte le départ : sur N semaines, N − 1
 *  incréments. Rien n'est arrondi ; un départ négatif se montre, il ne se corrige
 *  pas.
 *
 *  ⚠️ CES CALCULS VIVENT AU FRONT, ET LES OBJECTIFS AUTOMATIQUES AUSSI. La trame
 *  part par la file hors ligne et les objectifs par un envoi versionné : écrits
 *  par brokkr à l'enregistrement de la trame, ils périmeraient la version que
 *  l'éditeur tient, et son prochain envoi serait refusé. */

/** Le nombre de semaines du bloc pour ces calculs — quatre quand il ne dit rien. */
export function semainesDuBloc(base: { weeksPlanned?: number | null } | null | undefined): number {
  return base?.weeksPlanned ?? SEMAINES_PAR_DEFAUT;
}

type Ligne = Pick<Principle, 'weight' | 'increment' | 'incrementUnit'>;

const enKilos = (l: Ligne) => ((l.incrementUnit ?? '') || 'kg') === 'kg';
const arrondi = (n: number) => Math.round(n * 100) / 100;

/** La charge de chaque semaine, de S1 à la dernière. `null` quand la ligne n'a
 *  pas de charge chiffrée, pas d'incrément, ou un incrément hors des kilos. */
export function chargesParSemaine(l: Ligne, semaines: number): number[] | null {
  const depart = nombre(l.weight);
  const inc = nombre(l.increment);
  if (!enKilos(l) || depart === null || inc === null || !inc) return null;
  return Array.from({ length: semaines }, (_, i) => arrondi(depart + i * inc));
}

/** Le départ qui mène à `objectif` en dernière semaine. Sans incrément, on part
 *  de l'objectif. `null` quand l'objectif ou l'incrément ne se lit pas comme un
 *  nombre — une frappe en cours (« 2, ») ne doit rien écrire. */
export function departPourObjectif(
  objectif: string, increment: string | null | undefined, semaines: number,
): string | null {
  const cible = nombre(objectif);
  if (cible === null) return null;
  const brut = (increment ?? '').trim();
  if (!brut) return objectif.trim();
  const inc = nombre(brut);
  if (inc === null) return null;
  const valeur = String(arrondi(cible - (semaines - 1) * inc));
  return objectif.includes(',') || brut.includes(',') ? valeur.replace('.', ',') : valeur;
}

/** La liste d'objectifs une fois ceux des principes de TIER 1 tenus à jour, ou
 *  `null` s'il n'y a rien à écrire.
 *
 *  Un objectif tient à sa ligne par son identité (`memeLien`). Une ligne MODIFIÉE
 *  — variante, tempo… — emmène son objectif : on le retrouve par l'identité
 *  qu'elle avait au même rang dans `avant`, seulement si plus aucune ligne ne la
 *  porte (sinon c'est un décalage de rang, pas une modification). Ce que le coach
 *  a posé reste : borne haute, date d'atteinte.
 *
 *  ⚠️ L'OBJECTIF PART AVEC SA LIGNE, ET SEULEMENT AVEC ELLE : il est retiré quand
 *  une ligne de tier 1 d'`avant` n'a plus AUCUNE héritière dans `apres` — partie,
 *  ou sortie du tier 1. Une ligne restée là sans cible (charge ou incrément en
 *  cours de frappe) garde le sien : sinon la borne haute du coach sauterait à
 *  chaque champ vidé. Un objectif ATTEINT reste : c'est un résultat, plus une
 *  cible. Un objectif qu'aucune ligne d'`avant` ne portait n'est jamais touché. Et jamais deux objectifs sur la même ligne — brokkr refuse le
 *  doublon. */
export function objectifsSynchronises(
  avant: readonly Principle[] | undefined, apres: readonly Principle[],
  objectifs: readonly BlockObjective[], semaines: number,
): BlockObjective[] | null {
  const vise = (p: Principle) => objectifDepuisLaLigne(p, 'principe', semaines);
  const aUneCible = (p: Principle) =>
    p.tier === 1 && !!(p.name ?? '').trim() && 'weightMin' in progressionSurSemaines(p, semaines);
  const liste = [...objectifs];
  const pris = new Set<number>();
  let change = false;

  apres.forEach((p, i) => {
    if (!aUneCible(p)) return;
    const cible = vise(p);
    let k = liste.findIndex((o, j) => !pris.has(j) && memeLien(o, cible));
    if (k < 0) {
      const ancienne = avant?.[i];
      if (ancienne && ancienne.tier === 1) {
        const identite = vise(ancienne);
        const encorePortee = apres.some(q => q.tier === 1 && memeLien(vise(q), identite));
        if (!encorePortee) k = liste.findIndex((o, j) => !pris.has(j) && memeLien(o, identite));
      }
    }
    if (k >= 0) {
      pris.add(k);
      // Ce que le coach a posé — borne haute, date d'atteinte — et l'identité
      // serveur restent ceux de l'objectif existant.
      const maj = { ...cible, id: liste[k].id, weightMax: liste[k].weightMax, atteintLe: liste[k].atteintLe,
                    ...('avancement' in liste[k] ? { avancement: liste[k].avancement } : {}) };
      if (JSON.stringify(maj) !== JSON.stringify(liste[k])) { liste[k] = maj; change = true; }
    } else if (!liste.some(o => memeLien(o, cible))) {
      pris.add(liste.push(cible) - 1);
      change = true;
    }
  });

  const partis = new Set<number>();
  (avant ?? []).forEach(ancienne => {
    if (ancienne.tier !== 1) return;
    const identite = vise(ancienne);
    if (apres.some(q => memeLien(vise(q), identite))) return;
    const k = liste.findIndex((o, j) =>
      !pris.has(j) && !partis.has(j) && !o.atteintLe && memeLien(o, identite));
    if (k >= 0) partis.add(k);
  });
  if (partis.size) return liste.filter((_, j) => !partis.has(j));
  return change ? liste : null;
}

import type { ProposalTurn, TrameProposal } from '@/api/types';

/** L'ÉCHANGE AUTOUR D'UNE PROPOSITION DE TRAME — le coach décrit, lit la grille,
 *  puis corrige ou complète sans repartir de zéro.
 *
 *  ⚠️ BROKKR NE GARDE RIEN ENTRE DEUX TOURS. La suite d'un échange lui renvoie la
 *  trame PROPOSÉE et les tours déjà joués ; c'est donc ici que l'échange vit. */

/** Ce que brokkr accepte de tours précédents (`BaseProposal.previous`). Les plus
 *  anciens sautent : la trame envoyée porte déjà ce qu'ils ont fait. */
export const TOURS_ENVOYES = 10;

export function toursAEnvoyer(echange: readonly ProposalTurn[]): ProposalTurn[] {
  return echange.slice(-TOURS_ENVOYES);
}

/** La proposition d'un tour de plus, avec les exercices inconnus encore dedans.
 *
 *  ⚠️ BROKKR NE SIGNALE QUE LES INCONNUS DU TOUR QU'IL VIENT DE JOUER. Celui
 *  d'un tour d'avant, ni créé ni remplacé, est toujours dans la trame : sans ce
 *  report, « Appliquer » se rallumerait sur une trame que l'enregistrement
 *  refuse (`mouvement_inconnu`). Un inconnu dont la ligne a disparu s'en va. */
export function propositionSuivante(avant: TrameProposal | null, suite: TrameProposal): TrameProposal {
  const noms = new Set([...suite.base.principles, ...suite.base.accessories].map(l => l.name));
  const dejaDits = new Set(suite.unknownMovements.map(m => m.name));
  const restes = (avant?.unknownMovements ?? []).filter(m => noms.has(m.name) && !dejaDits.has(m.name));
  return restes.length ? { ...suite, unknownMovements: [...restes, ...suite.unknownMovements] } : suite;
}

import { useMutation } from '@tanstack/react-query';

import { api } from '@/api/client';
import type { BaseProposal, BlockBase, ProposalTurn, TrameProposal } from '@/api/types';

/** LA TRAME QUE BROKKR PROPOSE POUR DES RETOUCHES DÉCRITES.
 *
 *  ⚠️ HORS DE LA FILE HORS LIGNE, et c'est voulu : ce n'est pas une écriture.
 *  La route ne persiste rien — elle rend une trame que le coach lit dans la
 *  grille avant de l'appliquer. Rejouée plus tard, la description porterait sur
 *  une trame qui aurait changé entre-temps.
 *
 *  ⚠️ ELLE N'EXISTE PAS EN MAQUETTE : il n'y a pas de modèle à qui demander, et
 *  l'éditeur ne montre la zone que si brokkr annonce la brique allumée
 *  (`canPropose` de `week-diff`). */
export function useProposition(programId: string | null | undefined, blockId: string) {
  return useMutation({
    mutationFn: (corps: { text: string; base: BlockBase; previous: ProposalTurn[] }) =>
      api.post<TrameProposal, BaseProposal>(
        `/programs/${programId}/blocks/${blockId}/base/proposal`, corps, 0),
  });
}

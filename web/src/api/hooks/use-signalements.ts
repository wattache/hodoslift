import { useQuery } from '@tanstack/react-query';

import { api } from '@/api/client';
import { mockLesSignalements, mockResolve } from '@/api/mock';
import { isFirebaseConfigured } from '@/firebase';
import type { Signalement } from '@/api/types';
import { useSlugCourant } from '@/api/hooks/use-structure-choisie';

const isMock = !isFirebaseConfigured;

/** GET /athletes/signalements — ce que MES athlètes ont rapporté, tous confondus.
 *
 *  Une route et pas un appel par athlète : la question « qui va mal en ce
 *  moment ? » se répond en une requête côté serveur, et le tri chronologique en
 *  fait partie. Rassembler ça côté client demanderait N appels puis un tri, pour
 *  le même résultat en plus lent.
 *
 *  Aucun paramètre d'athlète : c'est le LIEN (`coach_uid` / `kine_uid`) qui
 *  décide, donc quiconque ne staffe personne reçoit une liste vide.
 *
 *  ⚠️ DANS LA STRUCTURE SÉLECTIONNÉE (FRE-13), comme les patients : brokkr
 *  borne, et le slug est dans la clé. */
export function useSignalements(jours = 30) {
  const { slug, pret } = useSlugCourant();
  return useQuery<Signalement[]>({
    queryKey: ['signalements', jours, slug],
    enabled: pret,
    queryFn: () => {
      if (isMock) return mockResolve(mockLesSignalements());
      const structure = slug ? `&structure=${encodeURIComponent(slug)}` : '';
      return api.get<Signalement[]>(`/athletes/signalements?jours=${jours}${structure}`);
    },
    staleTime: 30_000,
  });
}

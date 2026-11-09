import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { mockResolve } from '@/api/mock';
import type { VariantesComptees } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';

const isMock = !isFirebaseConfigured;
const chemin = (slug: string) => `/structures/${encodeURIComponent(slug)}/variantes-comptees`;

const MOCK: VariantesComptees = {
  mouvements: (['MUSCLE UP', 'PULL UP', 'CHIN UP', 'DIPS', 'SQUAT', 'BENCH PRESS', 'DEADLIFT'] as const)
    .map(mouvement => ({ mouvement, variantes: ['COMP', 'FREE', 'FULL STIFF SLEEVES', 'RAW'] })),
};

/** La règle des records d'une structure (FRE-264) — admin seulement. */
export function useVariantesComptees(slug: string | null | undefined, enabled: boolean) {
  return useQuery<VariantesComptees>({
    queryKey: ['variantes-comptees', slug],
    queryFn: () => (isMock ? mockResolve(MOCK) : api.get<VariantesComptees>(chemin(slug!))),
    enabled: enabled && Boolean(slug),
  });
}

/** Remplace la règle des mouvements envoyés. Les records et le palmarès en
 *  dépendent : leurs caches se périment avec elle. */
export function usePoserVariantesComptees(slug: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (corps: VariantesComptees) => {
      if (!isMock) return api.put<VariantesComptees, VariantesComptees>(chemin(slug!), corps);
      // Comme brokkr : les mouvements envoyés remplacés, les autres rendus tels quels.
      const avant = qc.getQueryData<VariantesComptees>(['variantes-comptees', slug]) ?? MOCK;
      return mockResolve({ mouvements: avant.mouvements.map(m =>
        corps.mouvements.find(c => c.mouvement === m.mouvement) ?? m) });
    },
    onSuccess: (regle) => {
      qc.setQueryData(['variantes-comptees', slug], regle);
      qc.invalidateQueries({ queryKey: ['records'] });
      qc.invalidateQueries({ queryKey: ['palmares'] });
    },
  });
}

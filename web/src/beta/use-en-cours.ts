import { useQuery } from '@tanstack/react-query';

import { api } from '@/api/client';
import type { components } from '@/api/brokkr.gen';
import { mockAthletes, mockResolve } from '@/api/mock';
import { isFirebaseConfigured } from '@/firebase';
import { addDays, AUJ } from './dates';

export type AthleteEnCours = components['schemas']['AthleteEnCours'];

/** Où en est chaque athlète suivi, en un seul appel. Une erreur laisse la liste
 *  debout sans ces colonnes : un brokkr plus ancien ne connaît pas la route. */
export function useEnCours(actif = true) {
  return useQuery<AthleteEnCours[]>({
    queryKey: ['guichet', 'athletes'],
    queryFn: () => (isFirebaseConfigured ? api.get<AthleteEnCours[]>('/guichet/athletes') : mockResolve(demo())),
    enabled: actif,
    retry: false,
    staleTime: 30_000,
  });
}

function demo(): AthleteEnCours[] {
  const etats = ['prete', 'a_ecrire', 'masquee'] as const;
  return mockAthletes.map((a, i) => {
    const suivante = etats[i % 3];
    const debut = addDays(AUJ(), -16);
    return {
      athleteId: a.id, programId: a.programId ?? '', blockName: ['Intensification', 'Accumulation', 'Pic'][i % 3],
      semaine: 3, semaines: 4,
      frise: Array.from({ length: suivante === 'a_ecrire' ? 3 : 4 }, (_, k) => ({
        debut: addDays(debut, k * 7), fin: addDays(debut, k * 7 + 6), masquee: k === 3 && suivante === 'masquee',
      })),
      derniereSeance: addDays(AUJ(), i % 3 === 1 ? -9 : -1), seancesFaites: 14 - i, seancesPrevues: 16, suivante,
    };
  });
}

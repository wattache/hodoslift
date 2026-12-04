import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { invalider } from '@/api/cles';
import {
  mockChoisirSonKine, mockKinesDisponibles, mockPatients, mockRangerLeSuivi, mockResolve,
} from '@/api/mock';
import type { KineChoisi, KinesDisponibles, Patient, SuiviKine } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';

const isMock = !isFirebaseConfigured;

/** GET /pole-sante/patients — ceux que JE suis comme kiné, suivis en cours ET
 *  terminés : `suiviTermineLe` les sépare.
 *
 *  ⚠️ L'ORDRE ET LE COMPTE DES SÉANCES VIENNENT DU SERVEUR. « 1/3 » veut dire
 *  une séance où TOUS les exercices kiné sont faits : la règle vit dans brokkr,
 *  on ne la refait pas ici. */
export function usePatients() {
  return useQuery<Patient[]>({
    queryKey: ['patients'],
    queryFn: () => (isMock ? mockResolve(mockPatients()) : api.get<Patient[]>('/pole-sante/patients')),
    staleTime: 30_000,
  });
}

/** PATCH /athletes/{id}/suivi-kine — ranger un patient en « suivi terminé », ou
 *  le reprendre. Rien n'est retiré : il change de liste.
 *
 *  ⚠️ OPTIMISTE : l'interrupteur répond sous le doigt, la relecture corrige. Le
 *  tableau des signalements porte la même marque, il se relit avec. */
export function useRangerLeSuivi() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ athleteId, termine }: { athleteId: string } & SuiviKine) => (isMock
      ? mockResolve(mockRangerLeSuivi(athleteId, termine))
      : api.patch<unknown, SuiviKine>(`/athletes/${athleteId}/suivi-kine`, { termine })),
    onMutate: async ({ athleteId, termine }) => {
      await qc.cancelQueries({ queryKey: ['patients'] });
      const avant = qc.getQueryData<Patient[]>(['patients']);
      qc.setQueryData<Patient[]>(['patients'], liste => liste?.map(p => (p.athleteId === athleteId
        ? { ...p, suiviTermineLe: termine ? new Date().toISOString() : null } : p)));
      return { avant };
    },
    onError: (_e, _v, contexte) => { qc.setQueryData(['patients'], contexte?.avant); },
    onSettled: () => invalider(qc, [['patients'], ['signalements']]),
  });
}

/** GET /athletes/{id}/kines-disponibles — à qui l'athlète peut signaler, et
 *  s'il a déjà un kiné attitré. Lu par l'ATHLÈTE seul (`owner`). */
export function useKinesDisponibles(athleteId: string | null | undefined, actif = true) {
  return useQuery<KinesDisponibles>({
    queryKey: ['kines-disponibles', athleteId],
    queryFn: () => (isMock
      ? mockResolve(mockKinesDisponibles())
      : api.get<KinesDisponibles>(`/athletes/${athleteId}/kines-disponibles`)),
    enabled: Boolean(athleteId) && actif,
    staleTime: 5 * 60_000,
  });
}

/** PUT /athletes/{id}/kine-choisi — l'athlète sans kiné attitré choisit le sien. */
export function useChoisirSonKine(athleteId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kineUid: string) => (isMock
      ? mockResolve(mockChoisirSonKine(kineUid))
      : api.put<unknown, KineChoisi>(`/athletes/${athleteId}/kine-choisi`, { kineUid })),
    onSuccess: () => invalider(qc, [['kines-disponibles', athleteId], ['athletes']]),
  });
}

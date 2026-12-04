import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { invalider } from '@/api/cles';
import {
  mockChoisirSonKine, mockKinesDisponibles, mockPatients, mockRangerLeSuivi, mockResolve,
} from '@/api/mock';
import type { KineChoisi, KinesDisponibles, Patient, SuiviKine } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';
import { useSlugCourant } from '@/api/hooks/use-structure-choisie';

const isMock = !isFirebaseConfigured;

/** `?structure=` — la liste bornée à la structure sélectionnée (FRE-13). */
const dans = (slug: string | null) => (slug ? `?structure=${encodeURIComponent(slug)}` : '');

/** GET /pole-sante/patients — ceux dont JE suis le kiné attitré, suivis en cours
 *  ET terminés : `suiviTermineLe` les sépare.
 *
 *  ⚠️ DANS LA STRUCTURE SÉLECTIONNÉE : un kiné de deux structures a deux listes,
 *  et le patient de l'une ne paraît pas dans l'autre. C'est brokkr qui borne ;
 *  le slug est dans la clé, donc changer de structure ne mélange rien.
 *
 *  ⚠️ L'ORDRE ET LE COMPTE DES SÉANCES VIENNENT DU SERVEUR. « 1/3 » veut dire
 *  une séance où TOUS les exercices kiné sont faits : la règle vit dans brokkr,
 *  on ne la refait pas ici. */
export function usePatients() {
  const { slug, pret } = useSlugCourant();
  return useQuery<Patient[]>({
    queryKey: ['patients', slug],
    enabled: pret,
    queryFn: () => (isMock ? mockResolve(mockPatients()) : api.get<Patient[]>(`/pole-sante/patients${dans(slug)}`)),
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
      // Par PRÉFIXE : la clé porte la structure, et le patient n'est que dans une.
      const avant = qc.getQueriesData<Patient[]>({ queryKey: ['patients'] });
      qc.setQueriesData<Patient[]>({ queryKey: ['patients'] }, liste => liste?.map(p => (p.athleteId === athleteId
        ? { ...p, suiviTermineLe: termine ? new Date().toISOString() : null } : p)));
      return { avant };
    },
    onError: (_e, _v, contexte) => { contexte?.avant.forEach(([cle, liste]) => { qc.setQueryData(cle, liste); }); },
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

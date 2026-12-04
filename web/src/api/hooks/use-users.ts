import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/api/client';
import { mockResolve, mockUsers } from '@/api/mock';
import type { EquipeAjout, Kine, UserAdminStructureSet, UserCoachSet, UserKineSet, UserRow } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';

const isMock = !isFirebaseConfigured;

/** Les comptes de l'écran Admin (403 sinon).
 *
 *  ⚠️ L'ADMIN DE LA PLATEFORME LES LIT TOUS (`structure` absente), ET C'EST VOULU
 *  (William, 19/09) : l'écran n'y trie personne, il affiche chacun avec son
 *  contexte — « coache chez SCAPPULIFT », « athlète chez French Forge ». Un
 *  athlète d'une autre structure reste trouvable ; la borne le ferait disparaître.
 *
 *  L'admin d'UNE structure nomme la sienne : brokkr ne lui rend que ceux qui y
 *  ont un rôle ou une fiche, et lui refuse la liste entière. */
export function useUsers(enabled: boolean, structure?: string) {
  return useQuery<UserRow[]>({
    queryKey: ['users', structure ?? null],
    queryFn: () => (isMock ? mockResolve(mockUsers)
      : api.get<UserRow[]>(`/users${structure ? `?structure=${encodeURIComponent(structure)}` : ''}`)),
    enabled,
    staleTime: 60_000,
  });
}

/** GET /kines?athlete= — les kinés qu'on peut attribuer à CETTE fiche : ceux de
 *  sa structure, et son kiné attitré d'où qu'il vienne.
 *
 *  ⚠️ LA FICHE, PAS LA STRUCTURE AFFICHÉE : la fiche qu'on ouvre peut être d'une
 *  autre structure que celle sélectionnée (accès support, admin), et lui offrir
 *  les kinés d'ailleurs attribuerait un kiné qui n'y exerce pas. */
export function useKines(athleteId: string, enabled: boolean) {
  return useQuery<Kine[]>({
    queryKey: ['kines', athleteId],
    queryFn: () => (isMock ? mockResolve([]) : api.get<Kine[]>(`/kines?athlete=${encodeURIComponent(athleteId)}`)),
    enabled,
    staleTime: 60_000,
  });
}

/** POST /structures/{slug}/equipe — ajoute à l'équipe de la structure le compte
 *  qui porte cet email, comme coach ou comme kiné. Pas de compte à cette
 *  adresse : 404 `utilisateur_introuvable`. */
export function useAjouterALEquipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ structure, ...corps }: { structure: string } & EquipeAjout) => {
      if (!isMock) return api.post<UserRow, EquipeAjout>(`/structures/${encodeURIComponent(structure)}/equipe`, corps);
      const trouve = mockUsers.find(u => u.email === corps.email.trim().toLowerCase());
      return trouve ? mockResolve(trouve)
                    : Promise.reject(new ApiError(404, 'mock', 'utilisateur_introuvable'));
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['kines'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

/** PUT /users/{uid}/kine — l'ajoute aux kinés d'une structure, ou l'en retire
 *  (son admin, ou celui de la plateforme). Le retrait d'un kiné qui y suit
 *  encore des athlètes rend 409 : « détache d'abord ses athlètes ». */
export function useSetUserKine() {
  const qc = useQueryClient();
  return useMutation({
    // `structure` : celle où on l'ajoute, ou dont on le retire (FRE-13).
    mutationFn: ({ uid, isKine, structure }: { uid: string; isKine: boolean; structure?: string }) =>
      isMock ? mockResolve({ ok: true, isKine })
             : api.put<unknown, UserKineSet>(`/users/${uid}/kine`, structure ? { isKine, structure } : { isKine }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['kines'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

/** PUT /users/{uid}/admin-structure — donne ou retire l'administration d'UNE
 *  structure (FRE-265, admin de la plateforme). */
export function useSetUserAdminStructure() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (corps: { uid: string } & UserAdminStructureSet) => {
      const { uid, ...rest } = corps;
      return isMock ? mockResolve({ ok: true, ...rest })
                    : api.put<unknown, UserAdminStructureSet>(`/users/${uid}/admin-structure`, rest);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

/** PUT /users/{uid}/coach — l'ajoute aux coachs d'une structure, ou l'en retire
 *  (son admin, ou celui de la plateforme). */
export function useSetUserCoach() {
  const qc = useQueryClient();
  return useMutation({
    // `structure` : celle où on l'ajoute, ou dont on le retire (FRE-13).
    mutationFn: ({ uid, isCoach, structure }: { uid: string; isCoach: boolean; structure?: string }) =>
      isMock ? mockResolve({ ok: true, isCoach })
             : api.put<unknown, UserCoachSet>(`/users/${uid}/coach`, structure ? { isCoach, structure } : { isCoach }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

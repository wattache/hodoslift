import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { useMe } from '@/api/hooks/use-me';
import { mockResolve } from '@/api/mock';
import type { Me, Preferences, PreferencesPatch } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';
import type { EtatDeLaPreference } from '@/lib/preference-progression';

/** L'ESSAI DU NOUVEL ÉCRAN DE SÉANCE, AU CHOIX DE CHAQUE ATHLÈTE (William, 16/12).
 *
 *  Un interrupteur du profil, aller et retour : l'écran actuel reste celui de
 *  tout le monde tant que la personne n'a rien choisi. Comme le rendu de la
 *  progression, brokkr porte le choix et le disque ne fait que l'avancer — il
 *  suit la personne d'un appareil à l'autre, et tient hors ligne. */

const CLE = 'eitri-nouvelle-seance';

function luSurLeDisque(): boolean | null {
  try {
    const v = localStorage.getItem(CLE);
    return v === '1' ? true : v === '0' ? false : null;
  } catch { return null; }
}

function poserSurLeDisque(active: boolean) {
  try { localStorage.setItem(CLE, active ? '1' : '0'); } catch { /* privé, plein : le serveur porte */ }
}

/** Le choix retenu : brokkr d'abord, le disque en repli, l'écran actuel sinon. */
export function nouvelleSeanceRetenue(me: Me | undefined): boolean {
  const serveur = me?.preferences?.nouvelleSeance;
  if (typeof serveur === 'boolean') return serveur;
  return luSurLeDisque() ?? false;
}

export function usePreferenceNouvelleSeance(): {
  active: boolean; choisir: (active: boolean) => void; etat: EtatDeLaPreference;
} {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const { mutate, status } = useMutation({
    mutationFn: (patch: PreferencesPatch) =>
      isFirebaseConfigured ? api.patch<Preferences, PreferencesPatch>('/users/me/preferences', patch)
                           : mockResolve<Preferences>({ ...me?.preferences, nouvelleSeance: patch.nouvelleSeance ?? null }),
    onSuccess: (preferences) => {
      qc.setQueryData<Me>(['me'], (ancien) => ancien ? { ...ancien, preferences: { ...ancien.preferences, ...preferences } } : ancien);
    },
  });
  const choisir = useCallback((active: boolean) => {
    poserSurLeDisque(active);
    qc.setQueryData<Me>(['me'], (ancien) => ancien ? { ...ancien, preferences: { ...ancien.preferences, nouvelleSeance: active } } : ancien);
    mutate({ nouvelleSeance: active });
  }, [mutate, qc]);
  return {
    active: nouvelleSeanceRetenue(me),
    choisir,
    etat: status === 'pending' ? 'enregistrement' : status === 'success' ? 'enregistre' : status === 'error' ? 'echec' : 'repos',
  };
}

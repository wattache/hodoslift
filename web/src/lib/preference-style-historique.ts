import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { useMe } from '@/api/hooks/use-me';
import { mockResolve } from '@/api/mock';
import type { Me, Preferences, PreferencesPatch, StyleHistorique } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';
import type { EtatDeLaPreference } from '@/lib/preference-progression';

/** L'HABILLAGE DU VOLET D'HISTORIQUE, AU CHOIX DE CHACUN.
 *
 *  Choisi depuis le volet lui-même. brokkr porte le choix et le disque ne fait
 *  que l'avancer, comme les autres préférences : il suit la personne d'un
 *  appareil à l'autre, et tient hors ligne. */

export const STYLES_HISTORIQUE = ['neon', 'editorial', 'carnet', 'aurore', 'noir_or', 'synthwave'] as const satisfies readonly StyleHistorique[];

export const STYLE_PAR_DEFAUT: StyleHistorique = 'neon';

const estUnStyle = (v: unknown): v is StyleHistorique => (STYLES_HISTORIQUE as readonly unknown[]).includes(v);

const CLE = 'eitri-style-historique';

function luSurLeDisque(): StyleHistorique | null {
  try {
    const v = localStorage.getItem(CLE);
    return estUnStyle(v) ? v : null;
  } catch { return null; }
}

function poserSurLeDisque(style: StyleHistorique) {
  try { localStorage.setItem(CLE, style); } catch { /* privé, plein : le serveur porte */ }
}

/** Le style retenu : brokkr d'abord, le disque en repli, le néon sinon. */
export function styleRetenu(me: Me | undefined): StyleHistorique {
  const serveur = me?.preferences?.styleHistorique;
  if (estUnStyle(serveur)) return serveur;
  return luSurLeDisque() ?? STYLE_PAR_DEFAUT;
}

export function usePreferenceStyleHistorique(): {
  style: StyleHistorique; choisir: (style: StyleHistorique) => void; etat: EtatDeLaPreference;
} {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const { mutate, status } = useMutation({
    mutationFn: (patch: PreferencesPatch) =>
      isFirebaseConfigured ? api.patch<Preferences, PreferencesPatch>('/users/me/preferences', patch)
                           : mockResolve<Preferences>({ ...me?.preferences, styleHistorique: patch.styleHistorique ?? null }),
    onSuccess: (preferences) => {
      qc.setQueryData<Me>(['me'], (ancien) => ancien ? { ...ancien, preferences: { ...ancien.preferences, ...preferences } } : ancien);
    },
  });
  const choisir = useCallback((style: StyleHistorique) => {
    poserSurLeDisque(style);
    qc.setQueryData<Me>(['me'], (ancien) => ancien ? { ...ancien, preferences: { ...ancien.preferences, styleHistorique: style } } : ancien);
    mutate({ styleHistorique: style });
  }, [mutate, qc]);
  return {
    style: styleRetenu(me),
    choisir,
    etat: status === 'pending' ? 'enregistrement' : status === 'success' ? 'enregistre' : status === 'error' ? 'echec' : 'repos',
  };
}

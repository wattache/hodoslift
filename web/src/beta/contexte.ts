import { createContext, createElement, useContext, useState, type ReactNode } from 'react';

import { useAthleteSelection } from '@/lib/athlete-selection';
import { useLocalStorageState } from '@/lib/storage';
import type { ExerciseKind } from '@/api/types';

export type Mode = 'athlete' | 'coach' | 'kine';
const estMode = (v: unknown): v is Mode => v === 'athlete' || v === 'coach' || v === 'kine';

export const NATURES: Record<'coach' | 'kine', ExerciseKind[]> = { coach: ['training', 'warmup'], kine: ['rehab'] };
export type Domaine = keyof typeof NATURES;

/** À quel titre on ouvre la fiche affichée.
 *
 *  ⚠️ LE LIEN, PAS LE RÔLE : un coach est athlète sur sa propre fiche, et peut y
 *  être son propre coach. Quand plusieurs titres valent, le choix est gardé —
 *  le même que celui de l'app (`eitri-mode-entrainement`). */
function useLectureDuRegard() {
  const sel = useAthleteSelection();
  const peutCoach = sel.canManage && sel.naturesEcrites.has('training');
  const peutKine = sel.canManage && sel.naturesEcrites.has('rehab');
  const possibles: Mode[] = [
    ...(sel.isSelf || sel.canManage ? ['athlete' as const] : []),
    ...(peutCoach ? ['coach' as const] : []),
    ...(peutKine ? ['kine' as const] : []),
  ];
  const [garde, setGarde] = useLocalStorageState<Mode>(`eitri-mode-entrainement:${sel.me?.uid ?? 'anonyme'}`, 'athlete', estMode);
  // Sur la fiche d'un autre, « Vue athlète » est un coup d'œil : elle ne vaut que pour lui, et ne se garde pas.
  const [vuComme, setVuComme] = useState<string | null>(null);
  const titres = sel.isSelf ? possibles : possibles.filter(m => m !== 'athlete');
  const mode: Mode = !sel.isSelf && vuComme === sel.selectedId ? 'athlete' : titres.includes(garde) ? garde : titres[0] ?? 'athlete';
  const setMode = (m: Mode) => {
    if (sel.isSelf) { setGarde(m); return; }
    setVuComme(m === 'athlete' ? sel.selectedId : null);
    if (m !== 'athlete') setGarde(m);
  };
  // L'accès support donne une fiche à qui n'est ni coach ni kiné : il lui faut la liste pour l'ouvrir.
  const staff = Boolean(sel.me?.isCoach || sel.me?.isKine) || sel.athletes.length > 1;
  return { ...sel, mode, setMode, possibles, staff, kineSeul: Boolean(sel.me?.isKine && !sel.me.isCoach) };
}

type Regard = ReturnType<typeof useLectureDuRegard>;
const RegardContext = createContext<Regard | null>(null);

/** Un seul choix pour toute la coque : l'en-tête et l'écran lisent le même. */
export function FournisseurDeRegard({ children }: { children: ReactNode }) {
  return createElement(RegardContext.Provider, { value: useLectureDuRegard() }, children);
}
export function useRegard(): Regard {
  const r = useContext(RegardContext);
  if (!r) throw new Error('useRegard hors de FournisseurDeRegard');
  return r;
}

import { toast } from 'sonner';

import i18n from '@/i18n';
import type { CibleSupprimable } from '@/lib/file-hors-ligne';

/** Le temps laissé pour se raviser. C'est le délai du BANDEAU : le serveur,
 *  lui, garde ce qu'il a supprimé bien plus longtemps. */
export const DELAI_POUR_ANNULER_MS = 8_000;

const SUPPRIME: Record<CibleSupprimable, () => string> = {
  exercises: () => i18n.t('suppression.exercises'),
  sessions: () => i18n.t('suppression.sessions'),
  weeks: () => i18n.t('suppression.weeks'),
  blocks: () => i18n.t('suppression.blocks'),
  macros: () => i18n.t('suppression.macros'),
};

/** Propose d'annuler la suppression que le serveur vient de garder.
 *
 *  ⚠️ UN SEUL BANDEAU, CELUI DU DERNIER GESTE. Une suppression retouche ses
 *  voisins — leur numéro, leur position — et l'annuler leur rend la valeur
 *  D'AVANT. Annuler l'avant-dernière après la dernière rendrait des places que
 *  la dernière a déjà redistribuées : la suivante remplace donc le bandeau. */
export function proposerDAnnuler(cible: CibleSupprimable, annuler: () => void): void {
  toast(SUPPRIME[cible](), {
    id: 'suppression',
    duration: DELAI_POUR_ANNULER_MS,
    action: { label: i18n.t('suppression.annuler'), onClick: annuler },
  });
}

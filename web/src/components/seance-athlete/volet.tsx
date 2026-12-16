import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Croix } from './icones';

/** UN VOLET PAR LE BAS, sous le pouce — celui des maquettes.
 *
 *  Radix pour ce qui ne se voit pas : le focus piégé, Échap, le défilement de
 *  la page bloqué, le retour du focus au bouton qui l'a ouvert. La forme est
 *  celle de la feuille (`.feuille`), et le portail porte `.sa` pour garder les
 *  jetons de l'écran. */
export function Volet({ ouvert, onFermer, titre, petit, haute = false, decrit, classe, action, children }: {
  ouvert: boolean;
  onFermer: () => void;
  titre: ReactNode;
  /** Le petit libellé à côté du titre : la variante, l'exercice visé. */
  petit?: ReactNode;
  /** Le volet monte presque en haut et son contenu défile. */
  haute?: boolean;
  /** Le sous-titre, lu aussi comme description du dialogue. */
  decrit?: ReactNode;
  /** Une classe de plus sur la feuille : l'habillage d'un volet. */
  classe?: string;
  /** Un bouton de la tête, avant la croix. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={ouvert} onOpenChange={o => { if (!o) onFermer(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="sa voile" />
        <Dialog.Content className={`sa feuille${haute ? ' haute' : ''}${classe ? ` ${classe}` : ''}`}
                        {...(decrit ? {} : { 'aria-describedby': undefined })}>
          <div className="poignee" aria-hidden />
          <div className="tete">
            <Dialog.Title asChild><h3>{titre}</h3></Dialog.Title>
            {petit && <small>{petit}</small>}
            {action}
            <Dialog.Close className="fermer" aria-label={t('seanceAthlete.fermer')}><Croix /></Dialog.Close>
          </div>
          {decrit && <Dialog.Description className="soustitre">{decrit}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

import { describe, expect, it } from 'vitest';

import { incrementChargeable } from '@/lib/disques';

/** UN INCRÉMENT SE CHARGE-T-IL AVEC LES DISQUES DE LA SALLE ? — William, 11/11.
 *  Un rappel, pas un calcul : l'écran avertit, la génération applique l'incrément
 *  tel qu'écrit.
 *
 *  MUTATION QUI ROUGIT : ne pas doubler pour la barre — +1,25 au squat passe. */
describe('incrementChargeable', () => {
  it('+2,5 se charge avec 1,5 et 2,5, même s’il n’est pas un multiple de 1,5', () => {
    expect(incrementChargeable(2.5, [1.5, 2.5], 'DIPS')).toBe(true);
  });
  it('+2 ne se charge pas avec 1,25 et 2,5', () => {
    expect(incrementChargeable(2, [1.25, 2.5], 'PULL UP')).toBe(false);
  });
  it('les disques se combinent : +3,75 = 1,25 + 2,5', () => {
    expect(incrementChargeable(3.75, [1.25, 2.5], 'DIPS')).toBe(true);
  });
  it('à la barre, un disque de chaque côté : +1,25 ne se charge pas, +2,5 oui', () => {
    expect(incrementChargeable(1.25, [1.25, 2.5], 'SQUAT')).toBe(false);
    expect(incrementChargeable(2.5, [1.25, 2.5], 'BENCH PRESS')).toBe(true);
  });
  it('ce qui se charge en gros disques passe toujours : +5 avec 2,5 seul', () => {
    expect(incrementChargeable(5, [2.5], 'PULL UP')).toBe(true);
  });
  it('zéro ou négatif : rien à avertir (une décharge se retire)', () => {
    expect(incrementChargeable(0, [1.25], 'DIPS')).toBe(true);
    expect(incrementChargeable(-2.5, [1.25, 2.5], 'DIPS')).toBe(true);
  });
  it('sans disque coché, rien à avertir', () => {
    expect(incrementChargeable(2, [], 'DIPS')).toBe(true);
  });
});

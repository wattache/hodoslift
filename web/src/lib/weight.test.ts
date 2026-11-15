import { describe, expect, it } from 'vitest';

import { chargeEtAssistance } from './weight';

/** Ce qui s'affiche dans la colonne « charge » — la règle partagée par l'Aperçu et
 *  le Détail depuis le 20/08.
 *
 *  Ces cas existent tous en production : 208 lignes portent une assistance, dont 7
 *  avec une charge réelle. Le cas qui a motivé la reprise est le troisième. */

// ⚠️ `weightDone` VAUT `''` PAR DÉFAUT, il n'est pas absent : le serveur envoie
// toujours la clé, vide quand rien n'a été réalisé. La signature d'avant la
// rendait facultative et faisait donc tester une forme qui n'arrive jamais.
const ex = (weight: string, assistance = '', weightDone = '', assistanceResiste = false) =>
  ({ weight, assistance, weightDone, assistanceResiste });

describe('charge et assistance', () => {
  it('rend la charge seule quand il n’y a pas d’assistance', () => {
    expect(chargeEtAssistance(ex('60'))).toEqual({ charge: '60 kg', elastique: null });
  });

  it('rend l’assistance seule quand la charge est vide', () => {
    expect(chargeEtAssistance(ex('', 'RB35'))).toEqual({ charge: '', elastique: { bande: 'RB35', resiste: false } });
  });

  it('LE DÉFAUT : une charge à ZÉRO ne mange plus l’assistance', () => {
    // `'0'` est une chaîne non vide — donc truthy — mais ne s'affiche pas. Le
    // Détail prenait la branche « charge » d'un ternaire et n'affichait RIEN,
    // pendant que l'Aperçu montrait la bande. Constaté sur un athlète réel.
    expect(chargeEtAssistance(ex('0', 'RB15'))).toEqual({ charge: '', elastique: { bande: 'RB15', resiste: false } });
  });

  it('rend LES DEUX quand les deux existent', () => {
    // 7 lignes de production : un lesté avec bande est une vraie prescription.
    expect(chargeEtAssistance(ex('20', 'RB15'))).toEqual({ charge: '20 kg', elastique: { bande: 'RB15', resiste: false } });
  });

  it('rend le réalisé quand il diffère du prescrit, assistance comprise', () => {
    expect(chargeEtAssistance(ex('60', 'RB15', '65'))).toEqual({ charge: '60 kg → 65 kg', elastique: { bande: 'RB15', resiste: false } });
  });

  it('ne rend RIEN quand il n’y a ni charge ni assistance', () => {
    // La vue affiche alors son propre tiret — elle ne reçoit pas une chaîne vide
    // qu'elle devrait distinguer de l'absence.
    expect(chargeEtAssistance(ex('', '   '))).toEqual({ charge: '', elastique: null });
  });

  it('écrit « 0 kg » pour un 0 PRESCRIT sans bande — au poids du corps, pas un tiret', () => {
    // MUTATION QUI ROUGIT : retirer le repli `zero` de `chargeEtAssistance`.
    expect(chargeEtAssistance(ex('0', '   '))).toEqual({ charge: '0 kg', elastique: null });
  });
});

/** FRE-266 : un élastique dit son sens en toutes lettres (William, 15/11 : un
 *  signe ne se lisait pas). MUTATION QUI ROUGIT : ignorer `assistanceResiste`. */
describe('le sens d’un élastique', () => {
  it('en résistance, il se lit à côté de la charge', () => {
    expect(chargeEtAssistance(ex('100', 'RB25', '', true))).toEqual({ charge: '100 kg', elastique: { bande: 'RB25', resiste: true } });
  });
  it('sans charge, en résistance', () => {
    expect(chargeEtAssistance(ex('', 'RB25', '', true))).toEqual({ charge: '', elastique: { bande: 'RB25', resiste: true } });
  });
  it('en aide', () => {
    expect(chargeEtAssistance(ex('20', 'RB15', '', false))).toEqual({ charge: '20 kg', elastique: { bande: 'RB15', resiste: false } });
    expect(chargeEtAssistance(ex('', 'RB30', '', false))).toEqual({ charge: '', elastique: { bande: 'RB30', resiste: false } });
  });
});

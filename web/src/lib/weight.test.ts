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
    expect(chargeEtAssistance(ex('60'))).toEqual(['60 kg']);
  });

  it('rend l’assistance seule quand la charge est vide', () => {
    expect(chargeEtAssistance(ex('', 'RB35'))).toEqual(['− RB35']);
  });

  it('LE DÉFAUT : une charge à ZÉRO ne mange plus l’assistance', () => {
    // `'0'` est une chaîne non vide — donc truthy — mais ne s'affiche pas. Le
    // Détail prenait la branche « charge » d'un ternaire et n'affichait RIEN,
    // pendant que l'Aperçu montrait la bande. Constaté sur un athlète réel.
    expect(chargeEtAssistance(ex('0', 'RB15'))).toEqual(['− RB15']);
  });

  it('rend LES DEUX quand les deux existent', () => {
    // 7 lignes de production : un lesté avec bande est une vraie prescription.
    expect(chargeEtAssistance(ex('20', 'RB15'))).toEqual(['20 kg − RB15']);
  });

  it('rend le réalisé quand il diffère du prescrit, assistance comprise', () => {
    expect(chargeEtAssistance(ex('60', 'RB15', '65'))).toEqual(['60 kg → 65 kg − RB15']);
  });

  it('ne rend RIEN quand il n’y a ni charge ni assistance', () => {
    // La vue affiche alors son propre tiret — elle ne reçoit pas une chaîne vide
    // qu'elle devrait distinguer de l'absence.
    expect(chargeEtAssistance(ex('', '   '))).toEqual([]);
  });

  it('écrit « 0 kg » pour un 0 PRESCRIT sans bande — au poids du corps, pas un tiret', () => {
    // MUTATION QUI ROUGIT : retirer le repli `zero` de `chargeEtAssistance`.
    expect(chargeEtAssistance(ex('0', '   '))).toEqual(['0 kg']);
  });
});

/** FRE-266 : un élastique qui RÉSISTE s'ajoute à la charge, il ne la remplace
 *  pas. MUTATION QUI ROUGIT : ignorer `assistanceResiste` — « 100 kg · RB25 » se
 *  lit comme un élastique qui aide. */
describe('un élastique en résistance', () => {
  it('se lit « charge + élastique », d’un seul tenant', () => {
    expect(chargeEtAssistance(ex('100', 'RB25', '', true))).toEqual(['100 kg + RB25']);
  });
  it('sans charge, l’élastique se lit en plus du poids du corps', () => {
    expect(chargeEtAssistance(ex('', 'RB25', '', true))).toEqual(['+ RB25']);
  });
  /* William, 15/11 : « pas de signe et un + ça veut dire la même chose pour
     moi, comme en maths ». L'aide porte donc un « − ». MUTATION QUI ROUGIT : une
     aide sans signe. */
  it('en aide, l’élastique se retranche', () => {
    expect(chargeEtAssistance(ex('20', 'RB15', '', false))).toEqual(['20 kg − RB15']);
    expect(chargeEtAssistance(ex('', 'RB30', '', false))).toEqual(['− RB30']);
  });
});

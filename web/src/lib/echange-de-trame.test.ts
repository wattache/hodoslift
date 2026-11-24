import { describe, expect, it } from 'vitest';

import type { TrameProposal } from '@/api/types';
import { propositionSuivante, TOURS_ENVOYES, toursAEnvoyer } from './echange-de-trame';

const proposition = (noms: string[], inconnus: string[]): TrameProposal => ({
  base: { principles: [], accessories: noms.map(name => ({ name })) },
  remarks: [],
  unknownMovements: inconnus.map(name => ({ name, suggestions: [] })),
} as unknown as TrameProposal);

const inconnus = (p: TrameProposal) => p.unknownMovements.map(m => m.name);

/** MUTATIONS QUI ROUGISSENT : rendre `suite` telle quelle (l'inconnu d'avant
 *  s'oublie) ; garder tous les inconnus d'avant (celui dont la ligne est partie
 *  bloque à tort). */
describe('la proposition d’un tour de plus', () => {
  it('garde l’inconnu d’un tour d’avant tant que sa ligne est dans la trame', () => {
    const avant = proposition(['CURL', 'SCAPULAR FLY'], ['SCAPULAR FLY']);
    const suite = proposition(['CURL', 'SCAPULAR FLY', 'ZERCHER'], ['ZERCHER']);
    expect(inconnus(propositionSuivante(avant, suite))).toEqual(['SCAPULAR FLY', 'ZERCHER']);
  });
  it('l’oublie quand le tour suivant a retiré la ligne', () => {
    const avant = proposition(['CURL', 'SCAPULAR FLY'], ['SCAPULAR FLY']);
    expect(inconnus(propositionSuivante(avant, proposition(['CURL'], [])))).toEqual([]);
  });
  it('ne le dit pas deux fois', () => {
    const avant = proposition(['SCAPULAR FLY'], ['SCAPULAR FLY']);
    const suite = proposition(['SCAPULAR FLY', 'SCAPULAR FLY'], ['SCAPULAR FLY']);
    expect(inconnus(propositionSuivante(avant, suite))).toEqual(['SCAPULAR FLY']);
  });
  it('rend la première proposition telle quelle', () => {
    const premiere = proposition(['CURL'], []);
    expect(propositionSuivante(null, premiere)).toBe(premiere);
  });
});

describe('les tours envoyés à brokkr', () => {
  it('sont les derniers, dans la limite que le contrat accepte', () => {
    const echange = Array.from({ length: TOURS_ENVOYES + 3 }, (_, i) => ({ text: `tour ${i}`, remarks: [] }));
    const envoyes = toursAEnvoyer(echange);
    expect(envoyes).toHaveLength(TOURS_ENVOYES);
    expect(envoyes[envoyes.length - 1].text).toBe(`tour ${TOURS_ENVOYES + 2}`);
  });
});

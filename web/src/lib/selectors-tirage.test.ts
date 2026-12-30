import { describe, expect, it } from 'vitest';

import { computeCompetitionPRs } from './selectors';
import type { Competition } from '@/api/types';

describe('les records de compétition suivent le tirage', () => {
  /** Théo tire en chin up : ses essais vivent sur l'emplacement « PULL UP », et
   *  comptaient au pull up. MUTATION QUI ROUGIT : lire `name` au lieu du
   *  mouvement réel servi. */
  it('un chin up sur l’emplacement PULL UP compte au CHIN UP', () => {
    const comp = { name: 'Euros', date: '2026-10-04', participants: [{
      name: 'Théo', uid: 'theo', tirage: 'CHIN UP',
      movements: [{ name: 'PULL UP', mouvementReel: 'CHIN UP', attempts: [{ weight: 97.5, result: 'rep' }] }],
    }] } as unknown as Competition;
    const prs = computeCompetitionPRs([comp], ['theo']);
    expect(prs['CHIN UP']?.weight).toBe(97.5);
    expect(prs['PULL UP']).toBeUndefined();
  });
});

/** Le nom ne sert qu'aux invités : un participant LIÉ se reconnaît à son compte.
 *  MUTATION QUI ROUGIT : comparer le nom d'un participant qui porte un `uid`. */
describe('les records de compétition sont ceux du bon athlète', () => {
  const essai = (weight: number) => [{ name: 'SQUAT', attempts: [{ weight, result: 'rep' }] }];
  const comp = (participants: object[]) =>
    ({ name: 'Open', date: '2026-10-04', participants }) as unknown as Competition;

  it('un homonyme lié à un autre compte ne lui prête pas ses barres', () => {
    const homonyme = { name: 'Léa Martin', uid: 'autre', movements: essai(150) };
    const elle = { name: 'Léa Martin', uid: 'lea', movements: essai(100) };
    expect(computeCompetitionPRs([comp([homonyme, elle])], ['lea'], 'Léa Martin').SQUAT?.weight).toBe(100);
    expect(computeCompetitionPRs([comp([homonyme])], ['lea'], 'Léa Martin').SQUAT).toBeUndefined();
  });

  it('un invité sans compte se reconnaît encore à son nom', () => {
    const invitee = { name: 'lea martin', movements: essai(90) };
    expect(computeCompetitionPRs([comp([invitee])], ['lea'], 'Léa Martin').SQUAT?.weight).toBe(90);
  });
});

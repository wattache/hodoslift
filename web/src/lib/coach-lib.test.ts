import { describe, expect, it } from 'vitest';
import type { LibraryEntry } from '@/api/types';
import { renforcementPour } from './coach-lib';

/** La bibliothèque de French Forge en petit : un lift, du renforcement, un
 *  exercice partagé (Y RAISE), deux exercices du kiné seul. */
const EXERCICES: LibraryEntry[] = [
  { id: '1', name: 'SQUAT', competition: true, domaine: 'coach' },
  { id: '2', name: 'CURL', competition: false, domaine: 'coach' },
  { id: '3', name: 'ABDUCTION POUCE', competition: false, domaine: 'kine' },
  { id: '4', name: 'Y RAISE', competition: false, domaine: 'les_deux' },
  { id: '5', name: 'ROWING', competition: false },
  { id: '6', name: 'EXTENSION POUCE', competition: false, domaine: 'kine' },
];

describe('renforcementPour', () => {
  /** MUTATIONS QUI ROUGISSENT : la liste du coach non filtrée (l'abduction du
   *  pouce y revient) ; un exercice partagé retiré au coach ; la liste du kiné
   *  dans l'ordre de la bibliothèque (ses exercices noyés) ; un exercice du
   *  coach retiré au kiné. */
  it('le coach ne lit pas les exercices du kiné seul — mais lit les partagés', () => {
    expect(renforcementPour(EXERCICES, 'coach')).toEqual(['CURL', 'Y RAISE', 'ROWING']);
  });

  it('le kiné lit tout, les siens d’abord', () => {
    expect(renforcementPour(EXERCICES, 'kine')).toEqual(
      ['ABDUCTION POUCE', 'Y RAISE', 'EXTENSION POUCE', 'CURL', 'ROWING']);
  });

  it('hors de ces deux modes, la liste est entière, dans son ordre', () => {
    expect(renforcementPour(EXERCICES)).toEqual(['CURL', 'ABDUCTION POUCE', 'Y RAISE', 'ROWING', 'EXTENSION POUCE']);
  });

  it('un lift de compétition n’est jamais du renforcement', () => {
    for (const domaine of ['coach', 'kine', null] as const) {
      expect(renforcementPour(EXERCICES, domaine)).not.toContain('SQUAT');
    }
  });
});

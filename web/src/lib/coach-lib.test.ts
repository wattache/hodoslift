import { describe, expect, it } from 'vitest';
import type { LibraryEntry } from '@/api/types';
import { exercicesDeLaTrame, horsDomainePour, renforcementPour } from './coach-lib';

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

describe('exercicesDeLaTrame', () => {
  const lib = (domaine: 'coach' | 'kine' | null) => ({
    principaux: EXERCICES.filter(e => e.competition).map(e => e.name),
    renforcement: renforcementPour(EXERCICES, domaine),
    horsDomaine: horsDomainePour(EXERCICES, domaine),
  });

  /** MUTATIONS QUI ROUGISSENT : rien d'écarté par défaut (le curl revient dans
   *  la liste du kiné) ; un exercice partagé écarté ; « Tous » qui n'ouvre rien ;
   *  un exercice sans domaine tenu pour partagé. */
  it('le kiné ne lit par défaut que SES exercices, partagés compris', () => {
    expect(exercicesDeLaTrame(lib('kine'), false)).toEqual(['ABDUCTION POUCE', 'EXTENSION POUCE', 'Y RAISE']);
  });

  it('« Tous » lui ouvre la bibliothèque entière, lifts compris', () => {
    expect(exercicesDeLaTrame(lib('kine'), true)).toEqual(
      ['ABDUCTION POUCE', 'CURL', 'EXTENSION POUCE', 'ROWING', 'SQUAT', 'Y RAISE']);
  });

  it('le coach lit les siens, et « Tous » lui ajoute ceux du kiné seul', () => {
    expect(exercicesDeLaTrame(lib('coach'), false)).toEqual(['CURL', 'ROWING', 'SQUAT', 'Y RAISE']);
    expect(exercicesDeLaTrame(lib('coach'), true)).toEqual(
      ['ABDUCTION POUCE', 'CURL', 'EXTENSION POUCE', 'ROWING', 'SQUAT', 'Y RAISE']);
  });

  it('hors de ces deux modes, rien n’est écarté', () => {
    expect(horsDomainePour(EXERCICES)).toEqual([]);
    expect(exercicesDeLaTrame(lib(null), false)).toEqual(exercicesDeLaTrame(lib(null), true));
  });
});

import { describe, expect, it } from 'vitest';

import type { ProgressionPoint } from '../exercise-progression-data';
import { lireVolume, volumeEcrit } from './socle';

const point = (p: Partial<ProgressionPoint>): ProgressionPoint => ({
  label: 'S1', sets: '3', setsDone: '', reps: '5', repsDone: '', repsUnit: 'count',
  kg: null, kgDone: null, kgEffective: null, assistance: '', rest: '', restActual: '',
  variante: '', tempo: '', rpe: null, rpeRaw: '', aimedRpeRaw: '', feedback: '', formatEcrit: '', ...p,
});

describe('le volume fait, à côté du prévu', () => {
  /** MUTATION QUI ROUGIT : ne regarder que `repsDone` pour dire l'écart. */
  it.each([
    [{}, '3×5'],
    [{ repsDone: '4' }, '3×5 → 3×4'],
    [{ setsDone: '2' }, '3×5 → 2×5'],
    [{ setsDone: '2', repsDone: '5' }, '3×5 → 2×5'],
    [{ setsDone: '2', repsDone: '4' }, '3×5 → 2×4'],
    // Le détail tapé compte déjà ses séries.
    [{ setsDone: '2', repsDone: '5/4' }, '3×5 → 5/4'],
  ])('%o s’écrit « %s »', (p, attendu) => {
    expect(volumeEcrit(point(p))).toBe(attendu);
  });

  it('la courbe dit les séries faites aussi', () => {
    expect(lireVolume(point({ setsDone: '2' }))).toMatchObject({ reel: '2×5', prescrit: '3×5' });
  });
});

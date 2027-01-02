import { describe, expect, it } from 'vitest';

import type { ExerciseEditing } from '@/api/types';
import { createEmptyExercise } from '@/lib/exercise';
import { finie, series, seriesAttendues } from './seance';

const ligne = (over: object): ExerciseEditing => ({ ...createEmptyExercise(), sets: '3', reps: '5', weight: '100', ...over });

describe('les séries d’une ligne', () => {
  /** MUTATION QUI ROUGIT : lire `tours(x)` dans `series`. */
  it('deux faites sur trois : la ligne est finie avec deux', () => {
    const x = ligne({ feltRPEBySet: ['8', '8'], feltRPE: '8' });
    expect([series(x).length, finie(x)]).toEqual([3, false]);
    const dite = { ...x, seriesFaites: 2 };
    expect([series(dite).length, finie(dite)]).toEqual([2, true]);
    // MUTATION QUI ROUGIT : `series(x).length` — le coach lirait « 2 sur 2 ».
    expect(seriesAttendues(dite)).toBe(3);
  });

  /** MUTATION QUI ROUGIT : compter la longueur des tableaux, cases vides comprises. */
  it('une série ajoutée puis vidée ne reste pas à l’écran', () => {
    expect(series(ligne({ feltRPEBySet: ['8', '8', '8', ''] })).length).toBe(3);
    expect(series(ligne({ feltRPEBySet: ['8', '8', '8', '9'] })).length).toBe(4);
  });
});

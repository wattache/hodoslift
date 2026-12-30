import { describe, expect, it } from 'vitest';

import type { ExerciseEditing } from '@/api/types';
import { volumeFait, volumePrevu } from '@/beta/seance';
import table from '@/lib/__fixtures__/tonnage-par-serie.json';
import { tonnageDeLaSeance } from '@/lib/bloc-tableau';
import { exerciseTonnage, tonnageDeLaLigne } from '@/lib/tonnage';

/** LA MÊME TABLE QUE BROKKR (`docs/tonnage-par-serie.json`) : ce que l'écran
 *  affiche pendant la frappe est ce que le Suivi dira demain. */
describe('le tonnage d’une ligne — table partagée avec brokkr', () => {
  it.each(table.cas)('$dit', ({ ligne, attendu }) => {
    expect(tonnageDeLaLigne(ligne)).toBe(attendu);
  });

  it('porte bien ses cas', () => expect(table.cas.length).toBeGreaterThan(10));
});

const ligne = (over: object): ExerciseEditing => ({
  name: 'SQUAT', sets: '4', reps: '5', weight: '100', kind: null, repsUnit: 'count', repsDone: '', weightDone: '',
  feltRPE: '', feltRPEBySet: [], repsDoneBySet: [], weightDoneBySet: [], ...over,
}) as unknown as ExerciseEditing;

describe('les écrans disent le même chiffre', () => {
  it('4×5 prescrit, 3 répétitions faites : 1 200 kg des deux côtés, 2 000 prévus', () => {
    const x = ligne({ repsDone: '3', feltRPE: '8' });
    expect([exerciseTonnage(x), volumeFait(x), volumePrevu(x)]).toEqual([1200, 1200, 2000]);
  });

  it('une ligne non faite n’a rien soulevé, son prévu reste', () => {
    const x = ligne({});
    expect([volumeFait(x), volumePrevu(x)]).toEqual([0, 2000]);
  });

  it('un échauffement ne compte nulle part', () => {
    const x = ligne({ kind: 'warmup', feltRPE: '6' });
    expect([exerciseTonnage(x), volumeFait(x), volumePrevu(x)]).toEqual([0, 0, 0]);
    expect(tonnageDeLaSeance({ exercises: [x] })).toEqual({ kg: 0, lignesComptees: 0, lignesIgnorees: 0 });
  });
});

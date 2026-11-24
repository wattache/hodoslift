import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Principle } from '@/api/types';
import { avecLaRegle, semaineDuPic, semainesProjetees } from '@/lib/regles-par-semaine';

/** LE MÊME FICHIER DE CAS QUE LA GÉNÉRATION (`test_regles_par_semaine.py`) : une
 *  règle qui change d'un seul côté fait rougir l'un des deux. */
const { cas } = JSON.parse(readFileSync(
  new URL('../../../api-python/tests/cas_regles_par_semaine.json', import.meta.url), 'utf8',
)) as { cas: { nom: string; disques: number[]; ligne: Principle; attendu: [string, string | null][] }[] };

describe('semainesProjetees', () => {
  it.each(cas.map(c => [c.nom, c] as const))('%s', (_nom, c) => {
    const semaines = semainesProjetees(c.ligne, c.attendu.length, c.disques);
    expect(semaines?.map(s => [s.sets, s.weight])).toEqual(c.attendu);
  });

  it('ne projette pas une ligne à incrément de séries', () => {
    expect(semainesProjetees({ ...cas[0].ligne, incrementUnit: 'sets' }, 4, [])).toBeNull();
  });
});

describe('semaineDuPic', () => {
  it('est la semaine avant la première allégée, ou la dernière', () => {
    expect(semaineDuPic({ weekRules: [{ week: 4, loadPercent: 70 }] }, 4)).toBe(3);
    expect(semaineDuPic({ weekRules: [{ week: 2, sets: 3 }] }, 4)).toBe(4);
    // Une règle au-delà du bloc ne compte pas.
    expect(semaineDuPic({ weekRules: [{ week: 6, loadPercent: 70 }] }, 4)).toBe(4);
  });
});

describe('avecLaRegle', () => {
  it('pose, remplace et retire, en gardant l’ordre des semaines', () => {
    const une = avecLaRegle([{ week: 4, loadPercent: 70 }], 2, { sets: 3 });
    expect(une).toEqual([{ week: 2, sets: 3 }, { week: 4, loadPercent: 70 }]);
    expect(avecLaRegle(une, 4, null)).toEqual([{ week: 2, sets: 3 }]);
    // Une règle vide n'existe pas.
    expect(avecLaRegle(une, 2, { sets: null, loadPercent: null })).toEqual([{ week: 4, loadPercent: 70 }]);
  });
});

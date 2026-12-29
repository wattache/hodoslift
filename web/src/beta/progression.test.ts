import { describe, expect, it } from 'vitest';

import type { Principle } from '@/api/types';
import { arriveeDe, changerDUnite, ensuite, picDe, regler, SAISIE_NEUVE, saisir, teinte, type Saisie } from './progression';

const ligne = (x: Partial<Principle> = {}) =>
  ({ name: 'SQUAT', tier: 1, sets: '3', reps: '5', weight: '100', aimedRPE: null, increment: '5', incrementUnit: 'kg', weekRules: [], ...x }) as unknown as Principle;
const vues = (l: Principle, n = 4, disques: number[] = []) => ensuite(l, n, disques)?.map(s => s.v);

describe('les semaines qui suivent', () => {
  it('quatre unités, chacune à son pas et dans ses bornes', () => {
    expect(vues(ligne())).toEqual(['105', '110', '115']);
    expect(vues(ligne({ incrementUnit: 'rpe', aimedRPE: '8', increment: '1' }))).toEqual(['9', '10', '10']);
    expect(vues(ligne({ incrementUnit: 'reps', increment: '1' }))).toEqual(['6', '7', '8']);
    expect(vues(ligne({ incrementUnit: 'sets', increment: '-1' }))).toEqual(['2', '1', '1']);
  });
  it('une valeur absente, une fourchette ou aucun ajout : rien ne monte, rien ne casse', () => {
    for (const incrementUnit of ['kg', 'rpe', 'reps', 'sets'] as const) {
      expect(ensuite(ligne({ incrementUnit, weight: null, aimedRPE: null, reps: null, sets: null }), 4, [])).toBeNull();
      expect(ensuite(ligne({ incrementUnit, increment: null }), 4, [])).toBeNull();
      expect(arriveeDe(ligne({ incrementUnit, weight: null, aimedRPE: null, reps: null, sets: null }), 4, SAISIE_NEUVE, [])).toBe('');
    }
    expect(ensuite(ligne({ incrementUnit: 'reps', reps: '8/10', increment: '1' }), 4, [])).toBeNull();
  });
  it('une règle en % s’arrondit aux disques de l’athlète', () => {
    const l = ligne({ weekRules: [{ week: 4, loadPercent: 90 }] as Principle['weekRules'] });
    expect(vues(l)).toEqual(['105', '110', '100']);
    expect(vues(l, 4, [0.5])).toEqual(['105', '110', '99']);
    expect(picDe(l, 4)).toBe(3);
  });
  it('un bloc d’une semaine', () => { expect(vues(ligne(), 1)).toEqual([]); });
  it('le RPE en cinq teintes', () => { expect(['Sub5', '6', '8', '9', '10', 'FAIL', '', null].map(teinte)).toEqual(['i1', 'i2', 'i3', 'i4', 'i5', 'i5', 'sansrpe', 'sansrpe']); });
});

/** Tape une suite de champs, comme le coach le ferait. */
function taper(l: Principle, ...frappes: [Parameters<typeof saisir>[3], string][]) {
  let s: Saisie = SAISIE_NEUVE;
  for (const [champ, v] of frappes) { const r = saisir(l, 4, s, champ, v, []); s = r.saisie; l = { ...l, ...r.patch }; }
  return { l, s, arrivee: arriveeDe(l, 4, s, []) };
}

describe('deux se tapent, le troisième se calcule', () => {
  it('arrivée puis ajout : le départ se calcule', () => {
    expect(taper(ligne({ weight: '', increment: '' }), ['objectif', '120'], ['increment', '5']).l).toMatchObject({ weight: '105', increment: '5' });
  });
  it('départ puis ajout : l’arrivée se calcule', () => {
    expect(taper(ligne({ weight: '', increment: '' }), ['weight', '100'], ['increment', '2.5'])).toMatchObject({ arrivee: '107.5', s: { calcule: 'objectif' } });
  });
  it('en RPE, un ajout entre deux pas s’arrondit et se dit', () => {
    const r = taper(ligne({ incrementUnit: 'rpe', aimedRPE: '', increment: '' }), ['weight', '7'], ['objectif', '8']);
    expect(r.l).toMatchObject({ aimedRPE: '7', increment: '0.5' });
    expect(r.arrivee).toBe('8.5');
    expect(r.s.mot).toContain("l'ajout passe à 0,5, l'arrivée à 8,5");
  });
  it('en reps : arrivée 8 à +1 part de 5, sans toucher à la charge', () => {
    expect(taper(ligne({ incrementUnit: 'reps', reps: '', increment: '' }), ['objectif', '8'], ['increment', '1']).l).toMatchObject({ reps: '5', weight: '100' });
  });
  it('une semaine allégée avance le pic : l’arrivée tapée tient, le départ suit', () => {
    const { l, s } = taper(ligne({ weight: '', increment: '' }), ['objectif', '120'], ['increment', '5']);
    expect(regler(l, 4, s, [{ week: 4, loadPercent: 90 }] as NonNullable<Principle['weekRules']>).patch).toMatchObject({ weight: '110' });
  });
});

it('essayer une unité puis revenir rend tout : règles, ajout, et la valeur d’avant', () => {
  const l = ligne({ aimedRPE: '7', weekRules: [{ week: 4, sets: 2 }] as Principle['weekRules'] });
  const a = changerDUnite(l, 'rpe', { reglages: {}, avant: {} });
  const enRpe = { ...l, ...a.patch, aimedRPE: '9', increment: '0.5' };
  expect(a.patch).toMatchObject({ incrementUnit: 'rpe', increment: '', weekRules: [] });
  expect({ ...enRpe, ...changerDUnite(enRpe, 'kg', a.memoire).patch }).toEqual(l);
});

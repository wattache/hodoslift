import { describe, expect, it } from 'vitest';

import type { Principle } from '@/api/types';
import { memeLien, objectifDepuisLaLigne, progressionSurSemaines } from './objectif-depuis-ligne';

describe('un objectif depuis une ligne de BASE', () => {
  it('reprend toute la prescription, format et options compris', () => {
    /** MUTATION QUI ROUGIT : oublier `clusterMode` — le défaut signalé (« FORMAT mais pas ses options »). */
    const ligne = { name: 'MUSCLE UP', variant: ['NO DIPS', 'CHEST'], format: 'CLUSTER', clusterMode: '1/1/1',
      clusterRest: '15s', tempo: 'DS', sets: '7', reps: '1', weight: '2,5', assistance: '', tier: 2 } as unknown as Principle;
    expect(objectifDepuisLaLigne(ligne, 'principe')).toMatchObject({
      exercise: 'MUSCLE UP', variant: 'NO DIPS + CHEST', format: 'CLUSTER', clusterMode: '1/1/1', clusterRest: '15s',
      tempo: 'DS', sets: '7', reps: '1', weightMin: '2,5', weightMax: '', atteintLe: null,
      source: 'principe', tier: 2,
    });
  });

  it('un renfo n’a pas de tier', () => {
    const ligne = { name: 'HIP THRUST', variant: [], tier: 1 } as unknown as Principle;
    expect(objectifDepuisLaLigne(ligne, 'renfo')).toMatchObject({ source: 'renfo', tier: null });
  });
});

describe('le lien à une ligne de BASE', () => {
  const pu = { exercise: 'PULL UP', variant: '', format: 'EMOM', tempo: '', source: 'principe', tier: 1 } as never;
  it('reconnaît l’objectif déjà posé sur la même ligne, pas celui d’un autre tier', () => {
    /** MUTATION QUI ROUGIT : ignorer le tier — le tier 2 rouvrirait l’objectif du tier 1. */
    expect(memeLien(pu, { ...(pu as object), weightMin: '7,5' } as never)).toBe(true);
    expect(memeLien(pu, { ...(pu as object), tier: 2 } as never)).toBe(false);
    expect(memeLien({ ...(pu as object), source: null } as never, pu)).toBe(false);
  });
});

/** LA BORNE BASSE SE PROJETTE SUR LES SEMAINES DU BLOC — William, 12/11 : la
 *  charge de la DERNIÈRE semaine, 4 par défaut (un bloc dure souvent 4 semaines),
 *  avec un compteur pour en changer. La semaine 1 porte le départ : sur N
 *  semaines, N − 1 incréments — « 0 · 2,5 · 5 · 7,5, pas 10 ».
 *
 *  MUTATIONS QUI ROUGISSENT : rendre la charge de départ telle quelle ; compter N
 *  incréments au lieu de N − 1 (10 au lieu de 7,5). */
describe('la progression sur N semaines', () => {
  const ligne = (champs: Record<string, unknown>) =>
    ({ name: 'PULL UP', variant: [], tier: 1, ...champs }) as unknown as Principle;

  it('par défaut, quatre semaines : 0, 2,5, 5, 7,5 — la borne vaut 7,5', () => {
    expect(objectifDepuisLaLigne(ligne({ weight: '0', increment: '2,5', incrementUnit: 'kg' }), 'principe'))
      .toMatchObject({ weightMin: '7,5' });
  });
  it('le compteur change le nombre de semaines', () => {
    expect(progressionSurSemaines(ligne({ weight: '100', increment: '2.5', incrementUnit: 'kg' }), 6))
      .toEqual({ weightMin: '112.5' });
  });
  it('un incrément en reps ou en séries fait monter les reps ou les séries', () => {
    expect(progressionSurSemaines(ligne({ reps: '3', increment: '1', incrementUnit: 'reps' }), 4)).toEqual({ reps: '6' });
    expect(progressionSurSemaines(ligne({ sets: '3', increment: '1', incrementUnit: 'sets' }), 2)).toEqual({ sets: '4' });
  });
  it('sans incrément, ou sur une valeur qui n’est pas un nombre, rien ne bouge', () => {
    expect(progressionSurSemaines(ligne({ weight: '100', increment: '' }), 4)).toEqual({});
    expect(progressionSurSemaines(ligne({ weight: 'PDC', increment: '2.5', incrementUnit: 'kg' }), 4)).toEqual({});
    expect(progressionSurSemaines(ligne({ reps: '8-10', increment: '1', incrementUnit: 'reps' }), 4)).toEqual({});
  });
  it('un incrément en RPE ne touche pas l’objectif, qui n’a pas de RPE', () => {
    expect(progressionSurSemaines(ligne({ weight: '100', increment: '0.5', incrementUnit: 'rpe' }), 4)).toEqual({});
  });
});

describe('avec une semaine allégée (FRE-272)', () => {
  /** L'objectif vise le PIC, pas la dernière semaine : 2×3 à 100, +5, trois
   *  séries en S2, 70 % de S3 en S4 → 3×3 à 110. MUTATION QUI ROUGIT : viser la
   *  dernière semaine — 115, ou les séries de la trame — 2. */
  it('vise la charge et les séries du pic', () => {
    const ligne = { name: 'SQUAT', variant: [], sets: '2', reps: '3', weight: '100', increment: '5', incrementUnit: 'kg',
      tier: 1, weekRules: [{ week: 2, sets: 3 }, { week: 4, loadPercent: 70 }] } as unknown as Principle;
    expect(objectifDepuisLaLigne(ligne, 'principe', 4)).toMatchObject({ sets: '3', weightMin: '110' });
  });
});

import { describe, expect, it } from 'vitest';

import type { BlockObjective, Principle } from '@/api/types';
import { objectifDepuisLaLigne } from './objectif-depuis-ligne';
import { estVisable, objectifsAvec, objectifsPortes, objectifsSuivis } from './objectifs-des-lignes';

const ligne = (x: Partial<Principle> = {}) =>
  ({ name: 'SQUAT', variant: [], tier: 1, format: '', tempo: '', sets: '3', reps: '5', weight: '100', increment: '5', incrementUnit: 'kg', weekRules: [], ...x }) as unknown as Principle;
const vise = (l: Principle, x: Partial<BlockObjective> = {}) => ({ ...objectifDepuisLaLigne(l, 'principe', 4), id: 'o1', ...x });

describe('l’objectif suit sa ligne', () => {
  const l = ligne();
  it('la charge monte, la cible aussi ; la borne haute et l’identité serveur restent', () => {
    const apres = [ligne({ weight: '110' })];
    expect(objectifsSuivis([l], apres, [vise(l, { weightMax: '130' })], 4)).toEqual([{ ...vise(apres[0]), weightMax: '130', weightMin: '125' }]);
  });
  it('un objectif corrigé à la main garde ses chiffres, et suit l’identité', () => {
    const main = vise(l, { weightMin: '112' });
    expect(objectifsSuivis([l], [ligne({ weight: '110' })], [main], 4)).toBeNull();
    expect(objectifsSuivis([l], [ligne({ variant: ['PAUSE'] })], [main], 4)).toMatchObject([{ weightMin: '112', variant: 'PAUSE' }]);
  });
  it('charge vidée puis remplie : il attend, puis suit', () => {
    const vide = ligne({ weight: '' });
    expect(objectifsSuivis([l], [vide], [vise(l)], 4)).toBeNull();
    expect(objectifsSuivis([vide], [ligne({ weight: '90' })], [vise(l)], 4)).toMatchObject([{ weightMin: '105' }]);
  });
  it('la ligne part ou passe au RPE : il part avec elle, sauf atteint', () => {
    expect(objectifsSuivis([l], [], [vise(l)], 4)).toEqual([]);
    expect(objectifsSuivis([l], [ligne({ incrementUnit: 'rpe', increment: '0.5' })], [vise(l)], 4)).toEqual([]);
    expect(objectifsSuivis([l], [], [vise(l, { atteintLe: '2026-12-01' })], 4)).toBeNull();
    // Une trame remplacée en entier par une proposition ne retire rien.
    expect(objectifsSuivis([l], [ligne({ name: 'DIPS' }), ligne({ name: 'BENCH PRESS' })], [vise(l)], 4, { garder: true })).toBeNull();
  });
  it('retirer ou échanger une AUTRE ligne ne le touche pas', () => {
    const d = ligne({ name: 'DIPS', weight: '40' });
    expect(objectifsSuivis([d, l], [l], [vise(l)], 4)).toBeNull();
    expect(objectifsSuivis([d, l], [l, d], [vise(l), vise(d, { id: 'o2' })], 4)).toBeNull();
  });
  it('la durée du bloc change : la cible se relit sur la nouvelle durée', () => {
    expect(objectifsSuivis([l], [l], [vise(l)], 4, { ensuite: 6 })).toMatchObject([{ weightMin: '125' }]);
  });
  it('arrivée sur l’identité d’un autre objectif : un seul reste, l’autre', () => {
    const s = ligne({ tier: 2, weight: '80' });
    expect(objectifsSuivis([l, s], [ligne({ tier: 2 }), s], [vise(l), vise(s, { id: 'o2' })], 4)).toEqual([vise(s, { id: 'o2' })]);
  });
  it('un objectif sans ligne n’est jamais touché', () => {
    expect(objectifsSuivis([l], [ligne({ weight: '110' })], [vise(ligne({ name: 'DIPS' }))], 4)).toBeNull();
  });
});

describe('porter, poser, retirer', () => {
  const lourd = ligne({ sets: '1', reps: '1', weight: '120' });
  const volume = ligne();
  it('deux lignes de même identité : l’objectif est à celle dont il dit les chiffres', () => {
    expect(objectifsPortes([lourd, volume], [vise(volume)], 4)).toEqual([-1, 0]);
    expect(objectifsPortes([lourd, volume], [vise(lourd)], 4)).toEqual([0, -1]);
  });
  it('poser remplace celui de la même identité, sans doublon ; retirer l’enlève', () => {
    const L = objectifsAvec([lourd, volume], 1, true, [vise(lourd, { atteintLe: '2026-12-01' })], 4);
    expect(L).toEqual([{ ...vise(volume), atteintLe: null }]);
    expect(objectifsAvec([lourd, volume], 1, false, L, 4)).toEqual([]);
  });
  it('ni un RPE, ni une ligne sans charge ne se vise', () => {
    expect([ligne(), ligne({ incrementUnit: 'rpe' }), ligne({ weight: '' }), ligne({ weight: null, incrementUnit: 'reps' })].map(estVisable)).toEqual([true, false, false, true]);
  });
});

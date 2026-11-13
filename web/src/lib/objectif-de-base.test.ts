import { describe, expect, it } from 'vitest';

import type { BlockObjective, Principle } from '@/api/types';
import {
  champDeduit, chargesParSemaine, departPourObjectif, objectifsSynchronises, ORDRE_INITIAL, semainesDuBloc,
} from './objectif-de-base';

const principe = (champs: Record<string, unknown>) =>
  ({ name: 'PULL UP', variant: [], tier: 1, format: '', tempo: '', sets: '3', reps: '3',
     weight: '0', increment: '2,5', incrementUnit: 'kg', ...champs }) as unknown as Principle;

/** L'OBJECTIF ET L'INCRÉMENT SE SAISISSENT, LE DÉPART SE DÉDUIT — William, 13/11
 *  (FRE-267). La semaine 1 porte le départ : N semaines, N − 1 incréments. */
describe('le départ déduit de l’objectif', () => {
  /** MUTATION QUI ROUGIT : retirer N incréments au lieu de N − 1 — le départ
   *  sort à −2,5. */
  it('objectif 7,5 et +2,5 sur 4 semaines : on part de 0', () => {
    expect(departPourObjectif('7,5', '2,5', 4)).toBe('0');
  });
  it('garde la virgule du coach, et dit un départ négatif tel quel', () => {
    expect(departPourObjectif('12,5', '1.25', 4)).toBe('8,75');
    expect(departPourObjectif('5', '2.5', 4)).toBe('-2.5');
  });
  it('sans incrément, on part de l’objectif ; sans objectif lisible, rien', () => {
    expect(departPourObjectif('7,5', '', 4)).toBe('7,5');
    expect(departPourObjectif('PDC', '2,5', 4)).toBeNull();
    expect(departPourObjectif('7,5', '2,', 4)).toBeNull();
  });
});

/** DEUX CHAMPS SAISIS, LE TROISIÈME DÉDUIT — William, 13/11 : « si je mets
 *  OBJECTIF puis CHARGE, ça vire OBJECTIF. L'inverse n'affiche pas l'incrément ». */
describe('départ, incrément, objectif : le troisième se déduit', () => {
  const v = (weight: string, increment: string, objectif: string) => ({ weight, increment, objectif });

  /** MUTATION QUI ROUGIT : déduire le plus RÉCENT des deux autres — la charge
   *  tapée après l'objectif réécrit l'objectif. */
  it('objectif puis charge : l’incrément se déduit, l’objectif tient', () => {
    expect(champDeduit(v('20', '', '35'), ['increment', 'objectif', 'weight'], 4)).toEqual({ champ: 'increment', valeur: '5' });
    expect(champDeduit(v('20', '2,5', '35'), ['increment', 'objectif', 'weight'], 4)).toEqual({ champ: 'increment', valeur: '5' });
  });
  it('charge puis objectif : l’incrément se déduit aussi', () => {
    expect(champDeduit(v('20', '', '35'), ['increment', 'weight', 'objectif'], 4)).toEqual({ champ: 'increment', valeur: '5' });
  });
  /** MUTATION QUI ROUGIT : ne pas regarder lequel est vide — une ligne rechargée
   *  qui n'a que sa charge ne déduit rien quand on tape l'objectif. */
  it('sur une ligne jamais touchée, le champ VIDE se déduit', () => {
    expect(champDeduit(v('20', '', '35'), [...ORDRE_INITIAL.filter(c => c !== 'objectif'), 'objectif'], 4))
      .toEqual({ champ: 'increment', valeur: '5' });
  });
  it('objectif tapé sur une ligne remplie : le départ bouge, l’incrément tient', () => {
    expect(champDeduit(v('20', '2,5', '140'), ['weight', 'increment', 'objectif'], 4)).toEqual({ champ: 'weight', valeur: '132,5' });
  });
  it('charge et incrément : l’objectif se relit', () => {
    expect(champDeduit(v('20', '5', ''), ['objectif', 'increment', 'weight'], 4)).toEqual({ champ: 'objectif', valeur: '35' });
  });
  it('rien à déduire : un seul champ, une frappe en cours, une seule semaine pour un incrément', () => {
    expect(champDeduit(v('20', '', ''), ['objectif', 'increment', 'weight'], 4)).toBeNull();
    expect(champDeduit(v('20', '2,', '35'), ['weight', 'objectif', 'increment'], 4)).toBeNull();
    expect(champDeduit(v('20', '', '35'), ['increment', 'weight', 'objectif'], 1)).toBeNull();
  });
});

describe('le pré-affichage semaine par semaine', () => {
  it('0 · 2,5 · 5 · 7,5 sur quatre semaines', () => {
    expect(chargesParSemaine(principe({}), 4)).toEqual([0, 2.5, 5, 7.5]);
  });
  it('rien sans charge chiffrée, sans incrément, ou hors des kilos', () => {
    expect(chargesParSemaine(principe({ weight: 'PDC' }), 4)).toBeNull();
    expect(chargesParSemaine(principe({ increment: '' }), 4)).toBeNull();
    expect(chargesParSemaine(principe({ incrementUnit: 'reps' }), 4)).toBeNull();
  });
  it('quatre semaines quand le bloc ne dit rien', () => {
    expect(semainesDuBloc({ weeksPlanned: null })).toBe(4);
    expect(semainesDuBloc({ weeksPlanned: 6 })).toBe(6);
    expect(semainesDuBloc(undefined)).toBe(4);
  });
});

/** LES OBJECTIFS DES PRINCIPES DE TIER 1 SE TIENNENT À JOUR, et partent avec
 *  leur ligne — pas avec un champ vidé le temps d'une frappe. */
describe('les objectifs automatiques', () => {
  const objectif = (champs: Partial<BlockObjective>) =>
    ({ id: 'o1', exercise: 'PULL UP', variant: '', format: '', clusterMode: '', clusterRest: '', tempo: '',
       sets: '3', reps: '3', weightMin: '7,5', weightMax: '', assistance: '', atteintLe: null,
       source: 'principe', tier: 1, ...champs }) as BlockObjective;

  /** MUTATION QUI ROUGIT : ne pas filtrer sur le tier — le tier 2 reçoit un objectif. */
  it('crée l’objectif du tier 1, pas celui des autres tiers', () => {
    const lignes = [principe({}), principe({ name: 'DIPS', tier: 2 })];
    const sortie = objectifsSynchronises(undefined, lignes, [], 4);
    expect(sortie).toHaveLength(1);
    expect(sortie?.[0]).toMatchObject({ exercise: 'PULL UP', source: 'principe', tier: 1, weightMin: '7,5' });
  });

  it('rien à faire : rend null, pour ne rien écrire', () => {
    expect(objectifsSynchronises(undefined, [principe({})], [objectif({})], 4)).toBeNull();
  });

  /** MUTATION QUI ROUGIT : écraser l'objectif entier — la borne haute et la date
   *  d'atteinte du coach disparaissent. */
  it('met à jour la borne basse et garde ce que le coach a posé', () => {
    const existant = objectif({ weightMin: '5', weightMax: '10', atteintLe: '2026-11-01' });
    const sortie = objectifsSynchronises(undefined, [principe({})], [existant], 4);
    expect(sortie?.[0]).toMatchObject({ id: 'o1', weightMin: '7,5', weightMax: '10', atteintLe: '2026-11-01' });
  });

  /** MUTATION QUI ROUGIT : ne chercher que par la NOUVELLE identité — changer le
   *  tempo d'une ligne laisse l'ancien objectif et en crée un second. */
  it('une ligne MODIFIÉE garde son objectif, qui la suit', () => {
    const avant = [principe({})];
    const apres = [principe({ tempo: '30X0' })];
    const sortie = objectifsSynchronises(avant, apres, [objectif({})], 4);
    expect(sortie).toHaveLength(1);
    expect(sortie?.[0]).toMatchObject({ id: 'o1', tempo: '30X0' });
  });

  it('une ligne SUPPRIMÉE ne fait pas renommer l’objectif d’une autre', () => {
    const avant = [principe({}), principe({ name: 'SQUAT' })];
    const apres = [principe({ name: 'SQUAT' })];
    const existants = [objectif({}), objectif({ id: 'o2', exercise: 'SQUAT' })];
    const sortie = objectifsSynchronises(avant, apres, existants, 4) ?? existants;
    expect(sortie.map(o => o.id)).toEqual(['o2']);
  });

  /** MUTATION QUI ROUGIT : ne rien retirer — l'objectif survit à sa ligne. */
  it('la ligne part, son objectif aussi ; celui d’une autre source reste', () => {
    const aLaMain = objectif({ id: 'o9', exercise: 'DIPS', source: 'libre' as BlockObjective['source'] });
    const sortie = objectifsSynchronises([principe({})], [], [objectif({}), aLaMain], 4);
    expect(sortie?.map(o => o.id)).toEqual(['o9']);
  });

  /** MUTATION QUI ROUGIT : ne pas regarder `atteintLe` — un résultat s'efface. */
  it('un objectif ATTEINT reste quand sa ligne part', () => {
    const atteint = [objectif({ atteintLe: '2026-11-10' })];
    expect(objectifsSynchronises([principe({})], [], atteint, 4)).toBeNull();
  });

  it('sortie du tier 1, la ligne rend son objectif', () => {
    expect(objectifsSynchronises([principe({})], [principe({ tier: 2 })], [objectif({})], 4)).toEqual([]);
  });

  /** MUTATION QUI ROUGIT : retirer dès que la ligne n'a plus de cible — la borne
   *  haute du coach saute pendant qu'il retape l'incrément. */
  it('un champ vidé le temps d’une frappe ne retire rien', () => {
    const existants = [objectif({ weightMax: '10' })];
    expect(objectifsSynchronises([principe({})], [principe({ increment: '' })], existants, 4)).toBeNull();
    expect(objectifsSynchronises([principe({})], [principe({ weight: '' })], existants, 4)).toBeNull();
  });

  it('deux lignes identiques ne font qu’un objectif : brokkr refuserait le doublon', () => {
    expect(objectifsSynchronises(undefined, [principe({}), principe({})], [], 4)).toHaveLength(1);
  });

  it('sans charge ou sans incrément en kilos, la ligne n’a pas d’objectif', () => {
    expect(objectifsSynchronises(undefined, [principe({ increment: '' }), principe({ weight: 'PDC' })], [], 4)).toBeNull();
  });
});

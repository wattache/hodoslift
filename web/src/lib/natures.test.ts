import { describe, expect, it } from 'vitest';
import type { BlockEditing, ExerciseKind, MacrocycleEditing, WeekEditing } from '@/api/types';
import { MACRO_DU_KINE, naturesOffertes, partDuVisiteur, placeDeLaSemaine, placeDeLaTrameDuKine, porteUneLigneDe, programmeDuKine, rangerLesNatures, TOUTES_LES_NATURES } from './natures';

const COACH: ReadonlySet<ExerciseKind> = new Set(['training', 'warmup']);
const KINE: ReadonlySet<ExerciseKind> = new Set(['rehab']);

type L = { nom: string; kind?: ExerciseKind | null };

const seance = (): L[] => [
  { nom: 'K1', kind: 'rehab' as const },
  { nom: 'K2', kind: 'rehab' as const },
  { nom: 'C1', kind: null },
  { nom: 'C2', kind: 'warmup' as const },
  { nom: 'C3' },
];
const noms = (l: { nom: string }[]) => l.map(x => x.nom);

describe('partDuVisiteur', () => {
  it('le coach édite ses lignes et lit celles du kiné', () => {
    const part = partDuVisiteur(seance(), COACH);
    expect(noms(part.miennes)).toEqual(['C1', 'C2', 'C3']);
    expect(noms(part.autres)).toEqual(['K1', 'K2']);
    // Sa 1re ligne est la 3e de la séance : c'est ce rang-là que l'éditeur attend.
    expect(part.versVrai).toEqual([2, 3, 4]);
  });

  it('le kiné édite les siennes et lit celles du coach', () => {
    const part = partDuVisiteur(seance(), KINE);
    expect(noms(part.miennes)).toEqual(['K1', 'K2']);
    expect(noms(part.autres)).toEqual(['C1', 'C2', 'C3']);
    expect(part.versVrai).toEqual([0, 1]);
  });

  it('LE RÔLE COMBINÉ : coach et kiné du même athlète, rien ne lui est caché', () => {
    const part = partDuVisiteur(seance(), TOUTES_LES_NATURES);
    expect(part.autres).toEqual([]);
    expect(part.versVrai).toEqual([0, 1, 2, 3, 4]);
  });

  it('« après ma dernière ligne » ne déborde pas sur celles de l’autre', () => {
    // Le kiné pose une 3e ligne : elle va au rang 2, DEVANT la 1re du coach.
    expect(partDuVisiteur(seance(), KINE).rangVrai(2)).toBe(2);
    expect(partDuVisiteur(seance(), COACH).rangVrai(3)).toBe(5);
  });

  it('sans ligne à soi, le kiné commence en tête et le coach à la fin', () => {
    const queDuCoach: L[] = [{ nom: 'C1' }, { nom: 'C2' }];
    expect(partDuVisiteur(queDuCoach, KINE).rangVrai(0)).toBe(0);
    const queDuKine: L[] = [{ nom: 'K1', kind: 'rehab' as const }];
    expect(partDuVisiteur(queDuKine, COACH).rangVrai(0)).toBe(1);
  });

  it('traduit les rangs d’une séance que personne n’a encore rangée', () => {
    const melee: L[] = [{ nom: 'C1' }, { nom: 'K1', kind: 'rehab' as const }, { nom: 'C2' }];
    expect(partDuVisiteur(melee, COACH).versVrai).toEqual([0, 2]);
  });
});

describe('rangerLesNatures', () => {
  it('remonte les lignes kiné sans changer l’ordre de chaque suite', () => {
    const lignes: L[] = [{ nom: 'C1' }, { nom: 'K1', kind: 'rehab' as const }, { nom: 'C2', kind: 'warmup' as const },
                    { nom: 'K2', kind: 'rehab' as const }];
    rangerLesNatures(lignes);
    expect(noms(lignes)).toEqual(['K1', 'K2', 'C1', 'C2']);
  });
});

describe('porteUneLigneDe', () => {
  // La semaine que le coach a générée seul : ses lignes, aucune du kiné.
  const duCoach = [{ exercises: [{ nom: 'C1' }, { nom: 'C2', kind: 'warmup' as const }] }, { exercises: [] }];

  it('la semaine générée par le coach ne porte rien du kiné : il peut y générer', () => {
    // MUTATION QUI ROUGIT : « la semaine a des séances » pris pour « elle porte mes lignes ».
    expect(porteUneLigneDe(duCoach, KINE)).toBe(false);
    expect(porteUneLigneDe(duCoach, COACH)).toBe(true);
  });

  it('une seule ligne kiné suffit, où qu’elle soit', () => {
    const avecLeKine = [...duCoach, { exercises: [{ nom: 'K1', kind: 'rehab' as const }] }];
    expect(porteUneLigneDe(avecLeKine, KINE)).toBe(true);
  });

  it('sans semaine ni séance, personne n’y a rien', () => {
    expect(porteUneLigneDe([], COACH)).toBe(false);
    expect(porteUneLigneDe([{}], KINE)).toBe(false);
  });
});

describe('naturesOffertes', () => {
  it('le coach ne propose pas « kiné », le kiné ne propose que « kiné »', () => {
    expect(naturesOffertes(COACH)).toEqual(['training', 'warmup']);
    expect(naturesOffertes(KINE)).toEqual(['rehab']);
    expect(naturesOffertes(TOUTES_LES_NATURES)).toEqual(['training', 'warmup', 'rehab']);
  });
});

describe('programmeDuKine', () => {
  const semaine = (id: string, weekNumber: number, kineBlock: number | null, kineNumber: number | null) =>
    ({ id, weekNumber, kineBlock, kineNumber }) as WeekEditing;
  const bloc = (id: string, blockNumber: number, weeks: WeekEditing[]) =>
    ({ id, blockNumber, name: `Coach ${blockNumber}`, weeks }) as BlockEditing;
  /** Cyssi : deux semaines au coach seul, puis le bloc 1 du kiné, qui enjambe le
   *  bloc suivant du coach ET son macro suivant ; il démarre son bloc 2 en cours
   *  de bloc du coach. */
  const MACROS = [
    { id: 'm1', macroNumber: 1, name: 'Reprise', blocks: [
      bloc('b1', 1, [semaine('a', 1, null, null), semaine('b', 2, null, null), semaine('c', 3, 1, 1), semaine('d', 4, 1, 2)]),
      bloc('b2', 2, [semaine('e', 1, 1, 3)]),
    ] },
    { id: 'm2', macroNumber: 2, name: 'Prépa', blocks: [
      bloc('b3', 1, [semaine('f', 1, 1, 4), semaine('g', 2, 2, 1), semaine('h', 3, 2, 2)]),
    ] },
  ] as MacrocycleEditing[];

  /** MUTATIONS QUI ROUGISSENT : les semaines rangées par bloc du COACH (le bloc
   *  1 du kiné coupé en trois) ; les semaines hors de ses blocs gardées ; le
   *  numéro du coach affiché au lieu du sien ; plusieurs macros rendus. */
  it('UN macro, SES blocs, ses semaines à SON numéro — par-dessus blocs et macros du coach', () => {
    const lu = programmeDuKine(MACROS);
    expect(lu.map(m => m.id)).toEqual([MACRO_DU_KINE]);
    expect(lu[0].blocks.map(b => [b.blockNumber, b.name, b.weeks.map(w => `${w.id}:${w.weekNumber}`)])).toEqual([
      [1, '', ['c:1', 'd:2', 'e:3', 'f:4']],
      [2, '', ['g:1', 'h:2']],
    ]);
  });

  it('vide tant qu’il n’a démarré aucun bloc', () => {
    expect(programmeDuKine([{ ...MACROS[0], blocks: [bloc('b1', 1, [semaine('a', 1, null, null)])] }])).toEqual([]);
  });

  it('l’arbre du coach n’est pas touché : l’éditeur y écrit par index', () => {
    programmeDuKine(MACROS);
    expect(MACROS[0].blocks[0].weeks.map(w => w.weekNumber)).toEqual([1, 2, 3, 4]);
    expect(MACROS[0].blocks[0].name).toBe('Coach 1');
  });

  /** MUTATION QUI ROUGIT : la place rendue avec les ids du premier macro. */
  it('une semaine se retrouve dans l’arbre du coach, par son id', () => {
    expect(placeDeLaSemaine(MACROS, 'g')).toEqual({ macroId: 'm2', blockId: 'b3', weekId: 'g' });
    expect(placeDeLaSemaine(MACROS, 'e')).toEqual({ macroId: 'm1', blockId: 'b2', weekId: 'e' });
    expect(placeDeLaSemaine(MACROS, 'inconnue')).toBeNull();
    expect(placeDeLaSemaine(MACROS, '')).toBeNull();
  });

  /** MUTATIONS QUI ROUGISSENT : la trame cherchée dans le bloc du coach qui
   *  porte la semaine REGARDÉE ; celle de son premier bloc rendue par défaut. */
  it('SA trame vit où vit la semaine 1 de SON bloc, d’où qu’il la demande', () => {
    const S1_DU_BLOC_1 = { macroId: 'm1', blockId: 'b1', weekId: 'c' };
    const S1_DU_BLOC_2 = { macroId: 'm2', blockId: 'b3', weekId: 'g' };
    expect(placeDeLaTrameDuKine(MACROS, 'c')).toEqual(S1_DU_BLOC_1);
    // Deux blocs du coach et un macro plus loin : toujours la trame de son bloc 1.
    expect(placeDeLaTrameDuKine(MACROS, 'e')).toEqual(S1_DU_BLOC_1);
    expect(placeDeLaTrameDuKine(MACROS, 'f')).toEqual(S1_DU_BLOC_1);
    expect(placeDeLaTrameDuKine(MACROS, 'h')).toEqual(S1_DU_BLOC_2);
    // Hors de ses blocs (une semaine du coach seul, ou aucune) : son DERNIER bloc.
    expect(placeDeLaTrameDuKine(MACROS, 'a')).toEqual(S1_DU_BLOC_2);
    expect(placeDeLaTrameDuKine(MACROS, undefined)).toEqual(S1_DU_BLOC_2);
  });

  it('pas de trame à lui tant qu’il n’a démarré aucun bloc', () => {
    expect(placeDeLaTrameDuKine([{ ...MACROS[0], blocks: [bloc('b1', 1, [semaine('a', 1, null, null)])] }], 'a')).toBeNull();
  });
});

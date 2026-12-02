import { describe, expect, it } from 'vitest';
import type { ExerciseKind } from '@/api/types';
import { naturesOffertes, partDuVisiteur, porteUneLigneDe, rangerLesNatures, semainesDuKine, TOUTES_LES_NATURES } from './natures';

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

describe('semainesDuKine', () => {
  /** Cyssi : deux semaines au coach seul, puis le bloc du kiné — qui enjambe le
   *  bloc suivant du coach, et repart à 1 quand il en démarre un autre.
   *  MUTATIONS QUI ROUGISSENT : les semaines hors de ses blocs gardées ; le
   *  numéro du bloc du coach affiché au lieu du sien. */
  it('ses semaines seules, à SON numéro — celui que brokkr sert', () => {
    const bloc = [
      { id: 'a', weekNumber: 1, kineNumber: null },
      { id: 'b', weekNumber: 2 },
      { id: 'c', weekNumber: 3, kineNumber: 1 },
      { id: 'd', weekNumber: 4, kineNumber: 2 },
    ];
    expect(semainesDuKine(bloc)).toEqual([
      { id: 'c', weekNumber: 1, kineNumber: 1 }, { id: 'd', weekNumber: 2, kineNumber: 2 }]);
    // Dans le bloc suivant du coach, sa numérotation CONTINUE — puis repart.
    expect(semainesDuKine([{ weekNumber: 1, kineNumber: 3 }, { weekNumber: 2, kineNumber: 1 }])
      .map(w => w.weekNumber)).toEqual([3, 1]);
  });
  it('la liste d’origine n’est pas touchée : l’éditeur y écrit par index', () => {
    const bloc = [{ weekNumber: 3, kineNumber: 1 }];
    semainesDuKine(bloc);
    expect(bloc[0].weekNumber).toBe(3);
  });
});

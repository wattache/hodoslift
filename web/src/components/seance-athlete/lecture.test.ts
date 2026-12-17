import { describe, expect, it } from 'vitest';

import type { ExerciseEditing, SessionEditing, WeekEditing } from '@/api/types';

import {
  bilanDeLaSeance, compteDeLaSeance, decalagePour, deltaLu, derniereFois, enMinutes, fenetreRPE, historiqueDuVolet,
  ligneRepliee, minuteurDeLaLigne, premiereANoter, prescriptionEnGros, seriesDeLaLigne, seriesFoisReps,
  rpeDeLaSemaine, touchesDeReps, touchesDuRepos, etatDuBloc,
} from './lecture';

function ligne(p: Partial<ExerciseEditing> = {}): ExerciseEditing {
  return {
    id: p.id ?? 'l', name: 'Bench press', variant: [], kind: 'training', format: null, clusterMode: null, clusterRest: null,
    tempo: null, sets: '3', reps: '5', repsUnit: 'count', weight: '102.5', weightLocked: false, assistance: null,
    assistanceResiste: false, aimedRPE: '8.5', rest: '180', coachNote: null, increment: null, incrementUnit: null,
    tier: null, groupId: null, groupKind: null, unbroken: false, repsDone: null, weightDone: null, restActual: null,
    feltRPE: null, feltRPEBySet: [], repsDoneBySet: [], weightDoneBySet: [], toursRealises: null,
    athleteFeedback: null, link: null, mechano: null, video: null, ...p,
  };
}

const seance = (exercises: ExerciseEditing[], name = 'Séance 1'): SessionEditing =>
  ({ id: 's', name, sessionDate: null, formOfTheDay: null, exercises, lignesSansRessenti: 0 } as unknown as SessionEditing);

const semaine = (n: number, exercises: ExerciseEditing[]): WeekEditing =>
  ({ id: `w${n}`, weekNumber: n, name: null, hidden: false, startDate: null, endDate: null,
     sessions: [seance(exercises)] } as unknown as WeekEditing);

describe("l'écran de séance de l'athlète", () => {
  it('sept touches de RPE centrées sur le visé, les flèches donnent le reste', () => {
    expect(fenetreRPE('8.5', 0).touches).toEqual(['7', '7.5', '8', '8.5', '9', '9.5', '10']);
    expect(fenetreRPE('8', 0).touches).toEqual(['6.5', '7', '7.5', '8', '8.5', '9', '9.5']);
    expect(fenetreRPE(null, 0).touches).toEqual(['5.5', '6', '6.5', '7', '7.5', '8', '8.5']);
    const auBout = fenetreRPE('8.5', 9);
    expect(auBout.touches.at(-1)).toBe('FAIL');
    expect(auBout.apres).toBe(false);
    // Une note hors des sept touches reste visible quand la ligne se rouvre.
    expect(fenetreRPE('8.5', decalagePour('8.5', '5')).touches).toContain('5');
  });

  it("un RPE suffit pour dire « fait » ; l'échauffement ne compte pas", () => {
    const s = seance([
      ligne({ kind: 'warmup' }),
      ligne({ feltRPE: '9' }),
      ligne({ feltRPEBySet: ['8', '', ''] }),
      ligne({ weightDone: '100' }),
    ]);
    expect(compteDeLaSeance(s)).toEqual({ notees: 2, total: 3 });
    expect(premiereANoter(s)).toBe(3);
  });

  it('la ligne repliée : le prescrit avant, la fourchette des charges après', () => {
    expect(ligneRepliee(ligne({ name: 'Dips', sets: '4', reps: '6', weight: '30' }),
      { dansUnChrono: false, reposDuGroupe: false }))
      .toMatchObject({ volume: '4×6', charge: '30 kg', repos: "3'" });
    // Mutation qui rougit : prendre le dernier poids au lieu du plus petit et du plus grand.
    expect(ligneRepliee(ligne({ feltRPEBySet: ['8', '8.5', '9'], weightDoneBySet: ['', '105', '107.5'] }),
      { dansUnChrono: false, reposDuGroupe: false }))
      .toMatchObject({ charge: '102.5 → 107.5 kg', repos: null, prevu: null });
    expect(ligneRepliee(ligne({ weight: '30', weightDone: '27.5', feltRPE: '8' }),
      { dansUnChrono: false, reposDuGroupe: false }))
      .toMatchObject({ charge: '27.5 kg', prevu: '30' });
  });

  it('une fourchette et une durée se lisent telles quelles', () => {
    expect(seriesFoisReps('3', '10-12')).toBe('3 × 10-12');
    expect(seriesFoisReps('3', '15')).toBe('3×15');
    expect(ligneRepliee(ligne({ reps: '45', repsUnit: 'sec', weight: null, rest: '60' }),
      { dansUnChrono: false, reposDuGroupe: false }))
      .toMatchObject({ volume: '3 × 45 s', charge: null, repos: "1'" });
    expect(ligneRepliee(ligne({ reps: '15', weight: '9', sets: null }), { dansUnChrono: true, reposDuGroupe: true }))
      .toMatchObject({ volume: '15 reps', charge: '9 kg', repos: null });
  });

  it('en gros : le chiffre corrigé remplace le prescrit, le prescrit passe dessous', () => {
    const g = prescriptionEnGros(ligne({ sets: '4', reps: '6', weight: '30', weightDone: '27.5' }));
    expect(g.charge).toEqual({ valeur: '27.5', ecart: true });
    expect(g.prevu).toEqual({ reps: null, charge: '30 kg' });
    // Sans charge, pas de « à … kg » — et l'élastique ne prend pas sa place.
    expect(prescriptionEnGros(ligne({ weight: null, assistance: 'RB15' })).charge).toBeNull();
  });

  it("un EMOM de ligne se lance par tours, un repos libre ne propose rien", () => {
    expect(minuteurDeLaLigne(ligne({ format: 'EMOM', clusterMode: '60', sets: '8' }), null))
      .toEqual({ genre: 'emom', intervalle: 60, tours: 8 });
    expect(minuteurDeLaLigne(ligne({ format: "E1'30MOM", clusterMode: null, sets: '6' }), null))
      .toEqual({ genre: 'emom', intervalle: 90, tours: 6 });
    expect(minuteurDeLaLigne(ligne({ rest: '' }), null)).toBeNull();
    expect(minuteurDeLaLigne(ligne({ rest: '180' }), '120')).toEqual({ genre: 'repos', duree: 120 });
  });

  it('série par série : une rangée par série, pré-remplie avec le prévu', () => {
    const s = seriesDeLaLigne(ligne({ feltRPEBySet: ['8', '8.5'], weightDoneBySet: ['', '105'] }));
    expect(s.map(x => [x.reps, x.charge, x.chargeEcart, x.rpe])).toEqual([
      ['5', '102.5', false, '8'], ['5', '105', true, '8.5'], ['5', '102.5', false, ''],
    ]);
  });

  it("l'historique : du plus ancien à la semaine en cours, la charge la plus lourde, le RPE moyen", () => {
    const semaines = [
      semaine(1, [ligne({ sets: '3', reps: '6', weight: '95', feltRPE: '7.5', aimedRPE: '7.5' })]),
      semaine(2, [ligne({ weight: '97.5', feltRPEBySet: ['7.5', '8', '8.5'], aimedRPE: '8' })]),
      semaine(3, [ligne({ weight: '100', feltRPEBySet: ['8', '8', '8.5', '8.5'], weightDoneBySet: ['100', '102.5', '105'] })]),
      semaine(4, [ligne({ weight: '105', aimedRPE: '9' })]),
    ];
    const h = historiqueDuVolet(semaines[3].sessions![0], 0, semaines, 4);
    expect(h.map(s => [s.label, s.volume, s.charge, s.chargeLue, s.rpe, s.vise, s.courante])).toEqual([
      ['S1', '3×6', 95, '95', 7.5, 7.5, false],
      ['S2', '3×5', 97.5, '97.5', 8, 8, false],
      ['S3', '3×5', 105, '100–105', 8.3, 8.5, false],
      ['S4', '3×5', 105, '105', null, 9, true],
    ]);
    expect(h[2].rpes).toEqual([8, 8, 8.5, 8.5]);
  });

  it("l'historique se tait sur une semaine passée sans trace, et sans passé il n'y a rien", () => {
    const semaines = [
      semaine(1, [ligne({})]),
      semaine(2, [ligne({ sets: '6', feltRPEBySet: ['7', '7.5', '7.5', '8', '8', '8.5'] })]),
      semaine(3, [ligne({})]),
    ];
    expect(historiqueDuVolet(semaines[2].sessions![0], 0, semaines, 3).map(s => s.label)).toEqual(['S2', 'S3']);
    expect(historiqueDuVolet(semaines[0].sessions![0], 0, semaines, 1)).toEqual([]);
  });

  it("une semaine sans trace ENTRE deux notées garde sa place, sans chiffre ; l'écart se compte en semaines", () => {
    const semaines = [
      semaine(1, [ligne({ weight: '1.25', feltRPE: '7.5' })]),
      semaine(2, [ligne({ weight: '2.5' })]),
      semaine(3, [ligne({ weight: '3.75', feltRPE: '7.5' })]),
      semaine(4, [ligne({ weight: '5' })]),
    ];
    const h = historiqueDuVolet(semaines[3].sessions![0], 0, semaines, 4);
    expect(h.map(s => [s.label, s.notee, s.charge, s.rpe])).toEqual([
      ['S1', true, 1.25, 7.5], ['S2', false, null, null], ['S3', true, 3.75, 7.5], ['S4', true, 5, null],
    ]);
    expect(h[2].numero - h[0].numero).toBe(2);
  });

  it("l'historique garde les reps faites série par série, le repos pris et le mot", () => {
    const semaines = [
      semaine(1, [ligne({ sets: '4', reps: '4', weight: '3.75', feltRPEBySet: ['7', '7.5', '8', '8'],
                          repsDoneBySet: ['', '', '3', '3'], restActual: '165', athleteFeedback: '  Série 3 je glissais.  ' })]),
      // Pas de RPE : ni charge ni RPE, mais ce que l'athlète a écrit reste.
      semaine(2, [ligne({ sets: '4', reps: '4', weight: '5', restActual: 'a l\'envie', athleteFeedback: 'Coupé court.' })]),
      semaine(3, [ligne({ sets: '4', reps: '4', weight: '5', restActual: '0' })]),
      semaine(4, [ligne({ sets: '4', reps: '4', weight: '5', athleteFeedback: 'mot de cette semaine' })]),
    ];
    const h = historiqueDuVolet(semaines[3].sessions![0], 0, semaines, 4);
    expect(h.map(s => [s.label, s.notee, s.charge, s.repos, s.mot])).toEqual([
      ['S1', true, 3.75, "2'45", 'Série 3 je glissais.'],
      ['S2', false, null, "a l'envie", 'Coupé court.'],
      ['S3', false, null, null, null],
      ['S4', true, 5, null, null],
    ]);
    expect(h[0].repsParSerie).toEqual([
      { valeur: '4', ecart: false }, { valeur: '4', ecart: false }, { valeur: '3', ecart: true }, { valeur: '3', ecart: true },
    ]);
    expect(h[1].repsParSerie).toBeNull();
    // Le détail par série s'écrit dessous : le volume ne prend pas une de ses valeurs.
    expect(historiqueDuVolet(semaines[3].sessions![0], 0, [
      semaine(1, [ligne({ sets: '4', reps: '4', repsDone: '3', repsDoneBySet: ['4', '4', '3', '3'], feltRPE: '8' })]),
      semaine(2, [ligne()]),
    ], 2)[0].volume).toBe('4×4');
    expect(rpeDeLaSemaine(h[0])).toBe('7 → 8');
    // La dernière fois : la plus récente qui porte une trace, jamais la semaine en cours.
    expect(derniereFois(h)?.label).toBe('S2');
    expect(derniereFois(h.slice(0, 1).concat(h[3]))?.label).toBe('S1');
  });

  it("un mot seul suffit à faire entrer une semaine dans l'historique", () => {
    const semaines = [
      semaine(1, [ligne({ athleteFeedback: 'Trop lourd, épaule.' })]),
      semaine(2, [ligne()]),
    ];
    const h = historiqueDuVolet(semaines[1].sessions![0], 0, semaines, 2);
    expect(h.map(s => [s.label, s.notee, s.mot])).toEqual([['S1', false, 'Trop lourd, épaule.'], ['S2', true, null]]);
  });

  it('le repos pris : le prescrit au milieu, la mesure du minuteur à sa place', () => {
    expect(touchesDuRepos(180, 220).map(enMinutes)).toEqual(["2'", "2'30", "3'", "3'40", "4'", "4'30", "5'", "6'", "8'"]);
    expect(touchesDuRepos(210, null)).toContain(210);
  });

  it('corriger des reps : une fourchette propose ses valeurs', () => {
    expect(touchesDeReps('6-8')).toEqual(['5', '6', '7', '8', '9']);
    expect(touchesDeReps('5')).toHaveLength(9);
  });

  it("le constat de fin : RPE moyen, visé moyen, l'écart le plus loin du prévu", () => {
    const b = bilanDeLaSeance(seance([
      // La série la plus loin n'est pas la dernière : c'est elle que le constat garde.
      ligne({ feltRPEBySet: ['8', '8.5', '9'], weightDoneBySet: ['', '107.5', '105'], aimedRPE: '8.5' }),
      ligne({ name: 'Dips', weight: '30', weightDone: '27.5', feltRPE: '8', aimedRPE: '8' }),
      ligne({ name: 'Push ups', weight: null, feltRPE: '7', aimedRPE: '7.5' }),
    ]));
    expect(b.ecarts.map(e => `${e.nom} ${deltaLu(e.delta)}`)).toEqual(['bench +5 kg', 'dips −2.5 kg']);
    expect(b.viseMoyen).toBeCloseTo(8);
  });

  it("l'état d'un bloc : ses dates, celles de ses semaines, sinon sa place", () => {
    const jour = '2026-12-16';
    const sem = (debut: string, fin: string) => ({ startDate: debut, endDate: fin }) as WeekEditing;
    expect(etatDuBloc({ startDate: null, endDate: null, weeks: [sem('2026-10-01', '2026-10-07')] }, jour, 'apres')).toBe('termine');
    expect(etatDuBloc({ startDate: null, endDate: null, weeks: [] }, jour, 'avant')).toBe('termine');
    expect(etatDuBloc({ startDate: null, endDate: null, weeks: [] }, jour, 'apres')).toBe('a-venir');
    expect(etatDuBloc({ startDate: '2026-12-01', endDate: '2026-12-31', weeks: [] }, jour, 'avant')).toBe('en-cours');
  });
});

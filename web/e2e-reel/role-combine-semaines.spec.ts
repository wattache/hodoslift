import { expect, test } from '@playwright/test';
import { BROKKR, PROGRAMME, S1_DATEE, arbre, colonne, jeton, modeCoach, nettoyer, poserUnMacro, poserUneBase, seConnecter } from './aides';

/** LE RÔLE COMBINÉ — coach ET kiné du même athlète, le cas de William.
 *
 *  Le harnais sépare d'ordinaire les deux comptes : une règle branchée sur le
 *  rôle y passe au vert sans que celui qui porte les deux ne l'éprouve jamais.
 *  Ici le coach de test devient AUSSI le kiné de l'athlète, le temps de la spec.
 *
 *  « + Semaine » ne prolonge que le domaine du MODE où il travaille : le front
 *  l'annonce (`natures`), brokkr s'y tient.
 *
 *  MUTATION QUI ROUGIT : `create_next_week` qui ignore `natures` (brokkr) — en
 *  mode Coach, la semaine 2 recopie aussi l'exercice du kiné. */
const ATHLETE_ID = 'e2e0e2e0-0000-4000-8000-000000000001';

test.beforeEach(() => {
  colonne(`INSERT INTO kines (uid) VALUES ('e2e-coach') ON CONFLICT (uid) DO NOTHING;
           UPDATE athletes SET kine_uid = 'e2e-coach' WHERE id = '${ATHLETE_ID}'`);
});
test.afterEach(async () => {
  await nettoyer();
  // Le décor du harnais, tel que `seeds/e2e.sql` le pose.
  colonne(`UPDATE athletes SET kine_uid = 'e2e-kine' WHERE id = '${ATHLETE_ID}';
           DELETE FROM kines WHERE uid = 'e2e-coach'`);
});

test('coach et kiné à la fois : « + Semaine » prolonge le domaine du mode, dans la même semaine', async ({ page }) => {
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, {
    daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }],
    selectedPrincipaux: ['SQUAT'],
    principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count', weight: '100' }],
    accessories: [{ name: 'CURL BICEPS', kind: 'rehab', day: 'J1', variant: [], sets: '3', reps: '12' }],
    s1StartDate: S1_DATEE.debut,
    s1EndDate: S1_DATEE.fin,
  });
  // Sans domaine annoncé, il génère les deux : il porte les deux rôles.
  const genere = await fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}/generate-week`, {
    method: 'POST', headers: { Authorization: `Bearer ${await jeton()}` },
  });
  expect(genere.status).toBe(201);
  const parSemaine = async () => ((await arbre()).macros[0]?.blocks[0]?.weeks ?? []).map(
    w => (w.sessions ?? []).flatMap(s => s.exercises.map(e => e.name)));
  expect(await parSemaine()).toEqual([['CURL BICEPS', 'SQUAT']]);

  await seConnecter(page);
  await page.goto('/training');
  await modeCoach(page);
  await page.getByRole('button', { name: 'Semaine', exact: true }).click();
  await expect.poll(parSemaine, { timeout: 10_000 }).toEqual([['CURL BICEPS', 'SQUAT'], ['SQUAT']]);

  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: 'Semaine', exact: true }).click();
  await expect.poll(parSemaine, { timeout: 10_000 })
    .toEqual([['CURL BICEPS', 'SQUAT'], ['CURL BICEPS', 'SQUAT']]);
});

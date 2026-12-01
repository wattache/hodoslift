import { expect, test } from '@playwright/test';
import {
  ATHLETE, BROKKR, KINE, PROGRAMME, S1_DATEE, arbre, jeton, nettoyer, patchBrut, poserUnMacro, poserUneBase,
  seConnecter,
} from './aides';

/** LE KINÉ QUI ARRIVE EN COURS DE BLOC — deux programmations, des semaines communes.
 *
 *  La semaine 1 du kiné suit la dernière que l'athlète a commencée (brokkr,
 *  `semaine_du_domaine`) : il la génère depuis sa trame, dans les séances et aux
 *  dates du coach. Puis chacun prolonge SES lignes par « + Semaine » : le premier
 *  crée la semaine, l'autre y ajoute les siennes.
 *
 *  Le cas réel : Laura, semaine 3 entamée, son kiné arrive. Ici, semaine 1 entamée.
 *
 *  MUTATIONS QUI ROUGISSENT : la semaine 1 du kiné prise au rang 0 (le bouton dit
 *  « semaine 1 » et reste grisé) ; « + Semaine » sur le bloc entier (le coach
 *  recopie l'exercice du kiné). */
test.afterEach(nettoyer);

const DU_COACH = {
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }],
  selectedPrincipaux: ['SQUAT'],
  principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count', weight: '100' }],
  accessories: [],
  s1StartDate: S1_DATEE.debut,
  s1EndDate: S1_DATEE.fin,
};
const DU_KINE = { name: 'CURL BICEPS', kind: 'rehab', day: 'J1', variant: [], sets: '3', reps: '12' };

test('semaine 1 entamée : le kiné génère en semaine 2, puis chacun prolonge ses lignes', async ({ page }) => {
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, DU_COACH);
  const appeler = async (compte: { sub: string; email?: string } | undefined, chemin: string, corps?: unknown) =>
    fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}${chemin}`, {
      method: chemin === '/base' ? 'PUT' : 'POST',
      headers: { Authorization: `Bearer ${await jeton(compte)}`, 'Content-Type': 'application/json' },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    }).then(r => r.status);
  const parSemaine = async () => ((await arbre()).macros[0]?.blocks[0]?.weeks ?? []).map(
    w => (w.sessions ?? []).flatMap(s => s.exercises.map(e => e.name)));

  // Le coach génère sa semaine 1 ; l'athlète l'entame.
  expect(await appeler(undefined, '/generate-week')).toBe(201);
  const squat = (await arbre()).macros[0].blocks[0].weeks[0].sessions![0].exercises[0];
  expect(await patchBrut(ATHLETE, `/exercises/${String(squat.id)}`, { repsDone: '5' })).toBe(200);

  // Le kiné pose sa part de la trame, puis génère PAR SON BOUTON : il vise la semaine 2.
  expect(await appeler(KINE, '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).toBe(200);
  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: 'Générer la semaine 2' }).click();

  // La semaine entamée n'a pas bougé ; la semaine 2 n'a que l'exercice du kiné.
  await expect.poll(parSemaine, { timeout: 10_000 }).toEqual([['SQUAT'], ['CURL BICEPS']]);

  // Le coach prolonge : il AJOUTE dans la semaine 2 que le kiné a créée.
  expect(await appeler(undefined, '/next-week')).toBe(201);
  expect(await parSemaine()).toEqual([['SQUAT'], ['CURL BICEPS', 'SQUAT']]);

  // Le kiné prolonge par son bouton : une semaine 3, avec son seul exercice.
  await page.getByRole('button', { name: 'Semaine', exact: true }).click();
  await expect.poll(parSemaine, { timeout: 10_000 }).toEqual([['SQUAT'], ['CURL BICEPS', 'SQUAT'], ['CURL BICEPS']]);
});

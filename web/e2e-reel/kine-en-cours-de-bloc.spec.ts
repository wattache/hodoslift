import { expect, test } from '@playwright/test';
import {
  ATHLETE, BROKKR, KINE, PROGRAMME, S1_DATEE, arbre, colonne, jeton, modeCoach, nettoyer, patchBrut, poserUnMacro,
  poserUneBase, seConnecter,
} from './aides';

/** LE KINÉ QUI ARRIVE EN COURS DE BLOC — deux programmations, des semaines communes.
 *
 *  Le kiné démarre SON bloc depuis sa trame : sa semaine 1 est celle qui suit la
 *  dernière que l'athlète a commencée (brokkr, `semaine_du_domaine`), dans les
 *  séances et aux dates du coach. Elle se lit « semaine 1 » pour lui. Puis chacun
 *  prolonge SES lignes par « + Semaine » : le premier crée la semaine, l'autre y
 *  ajoute les siennes.
 *
 *  Le cas réel : Laura, semaine 3 entamée, son kiné arrive. Ici, semaine 1 entamée.
 *
 *  MUTATIONS QUI ROUGISSENT : la semaine 1 du kiné prise au rang 0 (son bouton
 *  reste grisé) ; « + Semaine » sur le bloc entier (le coach recopie l'exercice
 *  du kiné). */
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

test('semaine 1 entamée : le kiné génère SA semaine 1 en semaine 2 du bloc, puis chacun prolonge ses lignes', async ({ page }) => {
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

  // Le kiné pose sa part de la trame, puis génère PAR SON BOUTON : sa semaine 1, la semaine 2 du bloc.
  expect(await appeler(KINE, '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).toBe(200);
  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: 'Générer la semaine 1' }).click();

  // La semaine entamée n'a pas bougé ; la semaine 2 n'a que l'exercice du kiné.
  await expect.poll(parSemaine, { timeout: 10_000 }).toEqual([['SQUAT'], ['CURL BICEPS']]);

  // Le coach prolonge : il AJOUTE dans la semaine 2 que le kiné a créée.
  expect(await appeler(undefined, '/next-week')).toBe(201);
  expect(await parSemaine()).toEqual([['SQUAT'], ['CURL BICEPS', 'SQUAT']]);

  // Le kiné prolonge par son bouton : une semaine 3, avec son seul exercice.
  await page.getByRole('button', { name: 'Semaine', exact: true }).click();
  await expect.poll(parSemaine, { timeout: 10_000 }).toEqual([['SQUAT'], ['CURL BICEPS', 'SQUAT'], ['CURL BICEPS']]);
});

/** Le bloc de Laura en petit : la semaine 1 du coach, entamée par l'athlète. */
async function semaineUnEntamee() {
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, DU_COACH);
  const appeler = async (compte: { sub: string; email?: string } | undefined, chemin: string, corps?: unknown) =>
    fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}${chemin}`, {
      method: chemin === '/base' ? 'PUT' : 'POST',
      headers: { Authorization: `Bearer ${await jeton(compte)}`, 'Content-Type': 'application/json' },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    }).then(r => r.status);
  expect(await appeler(undefined, '/generate-week')).toBe(201);
  const squat = (await arbre()).macros[0].blocks[0].weeks[0].sessions![0].exercises[0];
  expect(await patchBrut(ATHLETE, `/exercises/${String(squat.id)}`, { repsDone: '5' })).toBe(200);
  return { bloc, appeler };
}

/** « nom séries×reps » de chaque ligne, semaine par semaine — lu en base. */
function lignesParSemaine(blocId: string): string[] {
  return colonne(
    `SELECT w.number || ':' || e.name || ' ' || coalesce(e.sets, '') || '×' || coalesce(e.reps, '')
       FROM training_exercises e
       JOIN training_sessions s ON s.id = e.session_id
       JOIN training_weeks w ON w.id = s.week_id
      WHERE w.block_id = '${blocId}' ORDER BY w.number, s.position, e.position`,
  ).split('\n').filter(Boolean);
}

test('le kiné reporte sa trame sur SA semaine 1 — la 2 du bloc —, et la semaine entamée ne bouge pas', async ({ page }) => {
  /** MUTATION QUI ROUGIT : le report qui vise toujours la semaine 1 du bloc
   *  (`aligner_la_semaine_1` sur `weeks[0]`) — la ligne du kiné atterrit dans la
   *  semaine que l'athlète a entamée. */
  const { bloc, appeler } = await semaineUnEntamee();
  expect(await appeler(KINE, '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).toBe(200);
  expect(await appeler(KINE, '/generate-week')).toBe(201);
  expect(lignesParSemaine(bloc.id)).toEqual(['1:SQUAT 5×5', '2:CURL BICEPS 3×12']);

  // Il retouche sa trame après coup, sans report : la semaine 2 ne bouge pas.
  expect(await appeler(KINE, '/base', { base: { ...DU_COACH, accessories: [{ ...DU_KINE, reps: '15' }] } })).toBe(200);
  expect(lignesParSemaine(bloc.id)).toEqual(['1:SQUAT 5×5', '2:CURL BICEPS 3×12']);

  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: 'Reporter sur la semaine 1' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Appliquer$|^Apply$/ }).click();

  await expect.poll(() => lignesParSemaine(bloc.id), { timeout: 10_000 })
    .toEqual(['1:SQUAT 5×5', '2:CURL BICEPS 3×15']);
});

test('semaine 1 entamée : le coach voit pourquoi il ne génère plus', async ({ page }) => {
  /** Sa semaine 1 est celle du BLOC : il ne glisse pas en semaine 2 comme le kiné.
   *  MUTATION QUI ROUGIT : la semaine 1 du coach jamais « commencée » (brokkr) —
   *  le bouton s'ouvre sur une semaine que l'athlète a déjà entamée. */
  await semaineUnEntamee();
  await seConnecter(page);
  await page.goto('/training');
  await modeCoach(page);
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();

  await expect(page.getByText('La semaine 1 est déjà entraînée', { exact: false })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Générer la semaine 1' })).toBeDisabled();
});

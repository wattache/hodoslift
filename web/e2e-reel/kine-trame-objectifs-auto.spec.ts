import { expect, test } from '@playwright/test';
import { BROKKR, KINE, PROGRAMME, S1_DATEE, arbre, colonne, jeton, nettoyer, poserUnMacro, poserUneBase, seConnecter } from './aides';

/** LE KINÉ RETOUCHE SA TRAME QUAND LE COACH A ALLUMÉ LES OBJECTIFS AUTOMATIQUES.
 *
 *  Les objectifs du bloc sont au coach (`PUT /objectives`, `coach_seul`). Le
 *  front les renvoyait à chaque retouche de la trame, domaine du kiné compris :
 *  Thomas dupliquait sa ligne et lisait « pas le droit de faire cette action »
 *  (02/12, neuf refus en production sur le même bloc).
 *
 *  Et sa ligne se règle comme celle du coach : l'élastique (avec son sens), et
 *  les libellés des colonnes au-dessus du nouvel accessoire. Un jour où le coach
 *  ne met rien se lit « repos » ; en secondes, l'incrément se lit « s ».
 *
 *  MUTATIONS QUI ROUGISSENT : la synchro des objectifs sans regarder le domaine
 *  (`updateBlockBase`) — un 403 sur `/objectives` ; la case Assist. retirée de
 *  `AccessoryRow` ; l'en-tête retiré du nouvel accessoire. */
test.afterEach(nettoyer);

test('le kiné retouche sa trame comme le coach : dupliquer, élastique, colonnes du nouvel accessoire', async ({ page }) => {
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  const duCoach = {
    // J2 au repos : le coach n'y met rien.
    daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }, { day: 'J2', tiers: {} }], selectedPrincipaux: ['SQUAT'],
    principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count',
                   weight: '100', increment: '2.5', incrementUnit: 'kg' }],
    accessories: [], s1StartDate: S1_DATEE.debut, s1EndDate: S1_DATEE.fin, autoObjectives: true,
  };
  await poserUneBase(bloc.id, duCoach);
  // Sa part de la trame, posée par LUI : le coach n'écrit pas de ligne kiné.
  const pose = await fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}/base`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${await jeton(KINE)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ base: { ...duCoach, accessories: [
      { name: 'CURL BICEPS', kind: 'rehab', day: 'J1', variant: [], sets: '3', reps: '12' }] } }),
  });
  expect(pose.status).toBe(200);
  const refus: string[] = [];
  // Les refus de BROKKR seulement : c'est son verdict que la spec garde.
  page.on('response', r => {
    if (r.url().startsWith(BROKKR) && r.status() >= 400) refus.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });

  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: 'Options de CURL BICEPS' }).click();
  await expect(page.getByRole('button', { name: 'Dupliquer la ligne CURL BICEPS' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Poser un objectif depuis la ligne/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Dupliquer la ligne CURL BICEPS' }).click();

  const accessoires = () => colonne(
    `SELECT count(*) FROM training_base_accessories WHERE block_id = '${bloc.id}' AND name = 'CURL BICEPS'`);
  await expect.poll(accessoires, { timeout: 10_000 }).toBe('2');

  // L'ÉLASTIQUE, comme sur un principe : il le pose, et le fait RÉSISTER.
  const assist = page.getByLabel('Assist.', { exact: true }).first();
  await assist.fill('RB20');
  await assist.blur();
  await page.getByRole('button', { name: 'Élastique : aide' }).first().click();
  const elastique = () => colonne(
    `SELECT string_agg(coalesce(assistance, '-') || ':' || assistance_resiste, ',' ORDER BY position)
       FROM training_base_accessories WHERE block_id = '${bloc.id}' AND name = 'CURL BICEPS'`);
  await expect.poll(elastique, { timeout: 10_000 }).toMatch(/^RB20:true/);

  // EN SECONDES, L'INCRÉMENT SE LIT « s » : il s'ajoute aux secondes de la ligne.
  const ligne = page.locator('[data-ligne-de-trame]').filter({ has: page.getByText('CURL BICEPS') }).first();
  const unites = ligne.getByLabel('Unité', { exact: true });
  await expect(unites.nth(1).locator('option')).toHaveText(['kg', 'reps', 'rpe', 'sets']);
  await unites.first().selectOption('sec');
  await expect(unites.nth(1).locator('option')).toHaveText(['kg', 's', 'rpe', 'sets']);

  // LE NOUVEL ACCESSOIRE porte les libellés des colonnes, comme les lignes posées.
  await page.getByRole('button', { name: /^\+?\s*Accessoire$/ }).click();
  const brouillon = page.locator('[data-accessoire-brouillon]');
  await expect(brouillon).toContainText('Charge');
  await expect(brouillon).toContainText('Assist.');
  // UN JOUR DE REPOS LE DIT : le kiné ne voit pas la répartition du cycle.
  await expect(brouillon.getByLabel('Jour', { exact: true }).locator('option'))
    .toHaveText(['J1', 'J2 · repos']);
  await page.locator('[data-accessoire-brouillon]').screenshot({ path: 'test-results/kine-nouvel-accessoire.png' });

  await page.waitForTimeout(1500);   // la synchro des objectifs part après la trame
  expect(refus).toEqual([]);
});

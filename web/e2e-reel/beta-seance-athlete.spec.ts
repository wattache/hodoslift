import { expect, type Page } from '@playwright/test';

import { ATHLETE, COACH, poserUnMacro } from './aides';
import { confirmer, geste, ouvrir, sansEcrire, test } from './beta-aides';

/** L'ATHLÈTE NOTE SA SÉANCE, dans la bêta : chaque toucher s'enregistre, et n'écrit
 *  que sur l'exercice ouvert. Aucun bouton « Enregistrer » : ce qui n'est pas écrit
 *  ici est perdu pour l'athlète sans qu'il le sache. */

const SQUAT = 'ligne B1/S1/Lundi/SQUAT';
const LIGNES = [
  { name: 'SQUAT', sets: '3', reps: '5', weight: '100', aimedRPE: '8', rest: '180' },
  { name: 'DIPS', sets: '3', reps: '8', weight: '20', aimedRPE: '7' },
];
const noter = (page: Page, rpe: string) => page.locator('.rpe').getByRole('button', { name: rpe, exact: true }).click();
const titre = (page: Page) => page.locator('.saisie h3').first();
async function auClavier(page: Page, bouton: string | RegExp, valeur: string) {
  await page.getByRole('button', { name: bouton }).click();
  const f = page.getByRole('dialog');
  await f.getByRole('textbox').fill(valeur);
  await f.getByRole('button', { name: 'Valider' }).click();
}
const parExercice = (page: Page) => page.getByRole('button', { name: "Tout l'exercice" }).click();
const parSerie = (page: Page) => page.getByRole('button', { name: 'Série par série' }).click();

test('ouvrir, changer d’exercice et de vue n’écrit rien', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await sansEcrire(async () => {
    await ouvrir(page, ATHLETE, '/training');
    await expect(titre(page)).toHaveText('Squat');
    await parSerie(page);
    await parExercice(page);
    await page.getByRole('button', { name: /Dips/ }).first().click();
    await expect(titre(page)).toHaveText('Dips');
    await page.getByRole('button', { name: /Historique/ }).click();
    await page.getByRole('button', { name: /^Tous/ }).click();
    await page.locator('.cols').getByRole('button', { name: /Squat/ }).click();
    await expect(titre(page)).toHaveText('Squat');
    await page.getByRole('button', { name: 'Modifier la charge' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  });
});

test('un RPE pour tout l’exercice s’écrit au toucher, se corrige, et s’efface en le retouchant', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await expect(titre(page)).toHaveText('Squat');
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'] } });
  await geste(() => noter(page, '9,5'), { [SQUAT]: { felt_rpe: ['8', '9.5'] } });
  await geste(() => auClavier(page, 'Modifier la charge', '102,5'), { [SQUAT]: { weight_done: [null, '102.5'] } });
  await geste(() => auClavier(page, 'Modifier les reps', '4'), { [SQUAT]: { reps_done: [null, '4'] } });
  await geste(() => noter(page, '9,5'), { [SQUAT]: { felt_rpe: ['9.5', null] } });
});

test('série par série : chaque RPE va à sa série, la charge changée aussi, et la moyenne suit', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await parSerie(page);
  await expect(page.getByText('Série 1 sur 3')).toBeVisible();
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });

  // La charge d'une série à venir attend son ressenti : elle part avec lui.
  await expect(page.getByText('Série 2 sur 3')).toBeVisible();
  await sansEcrire(() => auClavier(page, 'Modifier la charge', '105'));
  await geste(() => noter(page, '9'), { [SQUAT]: {
    felt_rpe: ['8', '8.5'], felt_rpe_by_set: [['8'], ['8', '9']],
    weight_done: [null, '105'], weight_done_by_set: [null, ['', '105']],
  } });

  await expect(page.getByText('Série 3 sur 3')).toBeVisible();
  await expect(page.locator('.gb .kg')).toHaveText('105');
});

test('une série faite sans RPE compte, et corriger une série n’en touche pas d’autre', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await parSerie(page);
  await geste(() => page.getByRole('button', { name: 'Série faite, sans RPE' }).click(),
    { [SQUAT]: { reps_done: [null, '5'], reps_done_by_set: [null, ['5']] } });
  await expect(page.getByText('Série 2 sur 3')).toBeVisible();
  await geste(() => noter(page, '7'), { [SQUAT]: { felt_rpe: [null, '7'], felt_rpe_by_set: [null, ['', '7']] } });
  await page.locator('.sers').getByRole('button', { name: /Série 2/ }).click();
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: ['7', '8'], felt_rpe_by_set: [['', '7'], ['', '8']] } });
});

test('la copie remplit les séries vides ; revenir à « tout l’exercice » efface le détail, après question', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await parSerie(page);
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await geste(() => page.getByRole('button', { name: /Copier la série 1/i }).click(),
    { [SQUAT]: { felt_rpe_by_set: [['8'], ['8', '8', '8']] } });
  await sansEcrire(async () => {
    await parExercice(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  });
  await geste(async () => { await parExercice(page); await confirmer(page, 'Effacer'); },
    { [SQUAT]: { felt_rpe: ['8', null], felt_rpe_by_set: [['8', '8', '8'], null] } });
});

test('la forme, la note, le repos pris', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  const forme = page.locator('.fo5');
  await geste(() => forme.getByRole('button', { name: '4' }).click(), { 'seance B1/S1/Lundi': { form_of_the_day: [null, 4] } });
  await geste(() => forme.getByRole('button', { name: '4' }).click(), { 'seance B1/S1/Lundi': { form_of_the_day: [4, null] } });
  const note = page.getByLabel('Ta note');
  await geste(async () => { await note.fill('Genou un peu raide'); await note.blur(); }, { [SQUAT]: { athlete_feedback: [null, 'Genou un peu raide'] } });
  await geste(() => auClavier(page, /Repos pris/, '200'), { [SQUAT]: { rest_actual: [null, '200'] } });
});

test('les tours d’un AMRAP se comptent, et ne descendent pas sous zéro', async ({ page }) => {
  const g = { sets: '1', reps: '10', groupId: 'g1', groupKind: 'amrap', clusterMode: '600' };
  await poserUnMacro([{ name: 'SQUAT', ...g }, { name: 'DIPS', ...g }]);
  await ouvrir(page, ATHLETE, '/training');
  const tous = (a: number | null, b: number | null) => ({ [SQUAT]: { tours_realises: [a, b] }, 'ligne B1/S1/Lundi/DIPS': { tours_realises: [a, b] } });
  await geste(() => page.getByRole('button', { name: 'Un tour de plus' }).click(), tous(null, 1));
  await geste(() => page.getByRole('button', { name: 'Un tour de moins' }).click(), tous(1, 0));
  await expect(page.getByRole('button', { name: 'Un tour de moins' })).toBeDisabled();
});

test('une saisie en cours part quand même si l’onglet se cache ou se recharge', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  const note = page.getByLabel('Ta note');
  await geste(async () => {
    await note.fill('Écrite sans quitter le champ');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }, { [SQUAT]: { athlete_feedback: [null, 'Écrite sans quitter le champ'] } });
});

test('sans réseau, la saisie attend sur l’appareil et part au retour', async ({ page, context }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await expect(titre(page)).toHaveText('Squat');
  await context.setOffline(true);
  await sansEcrire(() => noter(page, '8'));
  await expect(page.locator('.rpe').getByRole('button', { name: '8', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await geste(() => context.setOffline(false), { [SQUAT]: { felt_rpe: [null, '8'] } });
});

test('au téléphone : la liste, puis l’exercice, puis sa série', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await expect(page.getByText('Série 1 sur 3')).toBeVisible();
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await expect(page.getByText('Série 2 sur 3')).toBeVisible();
});

test('le coach qui regarde en « vue athlète » n’a rien à toucher', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/training');
    await page.getByRole('button', { name: 'Changer de vue' }).click();
    await page.getByRole('button', { name: 'Vue athlète' }).click();
    await expect(page.locator('.saisie').getByText('Squat')).toBeVisible();
    await expect(page.locator('.rpe')).toHaveCount(0);
    await expect(page.getByLabel('Ta note')).toHaveCount(0);
    await expect(page.locator('.fo5')).toHaveCount(0);
  });
});

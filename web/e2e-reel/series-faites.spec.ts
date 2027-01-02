import { expect, test } from '@playwright/test';

import { ATHLETE, COACH, colonne, modeCoach, nettoyer, poserUnMacro, seConnecter } from './aides';

/** « 2 SUR 3, FAUTE DE TEMPS », par l'écran et relu EN BASE : la consigne reste, le
 *  tonnage suit, le coach le lit. */
test.afterEach(nettoyer);

const lire = (quoi: string) => colonne(
  `SELECT ${quoi} FROM training_exercises e JOIN training_sessions s ON s.id = e.session_id `
  + 'JOIN training_weeks w ON w.id = s.week_id JOIN training_blocks b ON b.id = w.block_id '
  + "JOIN training_macros m ON m.id = b.macro_id WHERE m.program_id = 'e2e-program' AND e.name = 'SQUAT'");
const ligne = () => lire("e.sets || ' | ' || coalesce(e.series_faites::text, '∅') || ' | ' || coalesce(e.felt_rpe, '∅')");

test('l’athlète retire une série, la remet, et une série notée ne se retire pas', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100' }]);
  await seConnecter(page, ATHLETE);
  await page.goto('/training');
  await page.getByTitle('Ajouter une note').first().click({ timeout: 15_000 });
  const moins = page.getByRole('button', { name: 'Une série de moins' });
  const plus = page.getByRole('button', { name: 'Une série de plus' });

  // MUTATION QUI ROUGIT : un champ que brokkr refuse à l'athlète (`CHAMPS_REALISE`).
  await moins.click();
  await expect.poll(ligne, { timeout: 10_000 }).toBe('3 | 2 | ∅');
  await expect(page.getByText('2 séries faites')).toBeVisible();
  await page.getByRole('combobox', { name: 'RPE réel' }).first().selectOption('8');
  await expect.poll(ligne, { timeout: 10_000 }).toBe('3 | 2 | 8');

  // Le détail n'offre que les séries faites ; notées, elles ne se retirent plus.
  await page.getByRole('button', { name: 'par série' }).click();
  await expect(page.getByTitle('Série 3')).toHaveCount(0);
  await page.getByTitle('Série 2').click();
  await page.getByRole('combobox', { name: 'RPE réel' }).first().selectOption('9');
  await expect(moins).toBeDisabled();

  // MUTATION QUI ROUGIT : écrire 3 au lieu de `null` quand on revient à la consigne.
  await plus.click();
  await expect.poll(ligne, { timeout: 10_000 }).toBe('3 | ∅ | 8.5');
});

test('le coach lit les séries faites sans que sa consigne bouge', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100' }]);
  colonne("UPDATE training_exercises SET series_faites = 2, felt_rpe = '8' WHERE name = 'SQUAT' AND session_id IN "
    + '(SELECT s.id FROM training_sessions s JOIN training_weeks w ON w.id = s.week_id JOIN training_blocks b ON b.id = w.block_id '
    + "JOIN training_macros m ON m.id = b.macro_id WHERE m.program_id = 'e2e-program')");
  await seConnecter(page, COACH);
  await page.goto('/training');
  await expect(page.getByText('2 séries faites')).toBeVisible({ timeout: 15_000 });
  await modeCoach(page);
  await expect(page.getByLabel('Séries', { exact: true }).first()).toHaveValue('3');
});

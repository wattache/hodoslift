import { expect, test } from '@playwright/test';

/** DÉPART, INCRÉMENT, OBJECTIF DANS LA BASE (FRE-267) : le coach en saisit deux,
 *  le troisième se déduit, et ce qu'il vient de taper n'est jamais réécrit —
 *  William, 13/11 : « si je mets OBJECTIF puis CHARGE, ça vire OBJECTIF.
 *  L'inverse n'affiche pas l'incrément ».
 *
 *  La règle elle-même est gardée par `objectif-de-base.test.ts` ; cette spec
 *  garde son BRANCHEMENT sur les trois champs de la ligne, depuis la barre de
 *  navigation. */
test('objectif puis charge, charge puis objectif : l’incrément se déduit', async ({ page }) => {
  await page.goto('/training');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await page.getByRole('button', { name: 'Intensification', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('switch', { name: /Objectifs automatiques|Automatic goals/ }).check();

  const objectif = page.getByLabel(/Objectif de la ligne|Goal of the line/).first();
  const ligne = objectif.locator('xpath=ancestor::div[@data-ligne-de-trame][1]');
  const champ = (nom: RegExp) => ligne.getByLabel(nom).first();
  const charge = champ(/^Charge/i);
  const increment = champ(/^Incr/i);

  // Objectif PUIS charge : l'objectif tient, l'incrément se déduit.
  await increment.fill('');
  await charge.fill('');
  await objectif.fill('35');
  await charge.fill('20');
  await expect(objectif).toHaveValue('35');
  await expect(increment).toHaveValue('5');
  await ligne.getByRole('button', { name: /^Options de / }).click();
  await page.locator('[data-progression]').click();
  await expect(page.getByRole('dialog').locator('[data-charge]')).toHaveText(['20 kg', '25 kg', '30 kg', '35 kg']);
  await page.keyboard.press('Escape');

  // Charge PUIS objectif : même déduction.
  await increment.fill('');
  await charge.fill('100');
  await objectif.fill('130');
  await expect(increment).toHaveValue('10');
  await expect(charge).toHaveValue('100');

  // Objectif et incrément : c'est le départ qui bouge.
  await increment.fill('5');
  await expect(charge).toHaveValue('115');
  await expect(objectif).toHaveValue('130');
});

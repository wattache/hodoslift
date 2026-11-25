import { expect, test } from '@playwright/test';

/** LES SÉRIES D'UN BI-SET SE RÈGLENT DANS LE CADRE DU GROUPE (refonte de la trame).
 *
 *  Séries et repos décrivent le TOUR (FRE-31) : la trame les montre une seule
 *  fois, en tête du cadre doré, et plus sur chaque membre. Ce qui est tapé là
 *  vaut pour tous — on le lit en déliant, quand chaque ligne retrouve sa case.
 *
 *  MUTATION QUI ROUGIT : l'en-tête du groupe qui n'écrit pas ses séries. */
test('les séries d’un bi-set se règlent une fois, et valent pour chaque membre', async ({ page }) => {
  await page.goto('/training');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await page.getByRole('button', { name: 'Intensification', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();

  const renfo = page.getByRole('heading', { name: /^(Renforcement|Accessory)$/i }).locator('xpath=ancestor::section[1]');
  const series = renfo.getByLabel(/^(Séries|Sets)/);
  await expect(series).toHaveCount(2);

  await renfo.getByRole('button', { name: /Lier au suivant|Link to the next one/ }).click();
  await expect(series).toHaveCount(1);
  await series.fill('5');

  await renfo.getByRole('button', { name: /Défaire le bi-set|Unlink the superset/ }).click();
  await expect(series).toHaveCount(2);
  await expect(series.nth(0)).toHaveValue('5');
  await expect(series.nth(1)).toHaveValue('5');
});

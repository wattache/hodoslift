import { devices, expect, test } from '@playwright/test';

/** AU TÉLÉPHONE, L'ATHLÈTE VOIT SON PREMIER EXERCICE SANS DÉFILER.
 *
 *  La séance à ouvrir est déjà choisie ; ce qui la poussait sous la barre basse,
 *  c'est la carte du programme dépliée (~450 px). Repliée en une ligne côté
 *  athlète, elle laisse le premier exercice dans l'écran.
 *
 *  MUTATION QUI ROUGIT : `repliable = false` dans `EnteteDuProgramme` — la carte
 *  dépliée renvoie MUSCLE UP sous la barre basse. */

test.use({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 } });

test('le premier exercice de la séance tient dans l’écran à l’arrivée', async ({ page }) => {
  await page.goto('/training');
  const exercice = page.getByText('MUSCLE UP', { exact: true }).first();
  await expect(exercice).toBeVisible();
  const bas = (await exercice.boundingBox())!;
  const barre = await page.evaluate(() =>
    [...document.querySelectorAll('nav')]
      .find(n => getComputedStyle(n).position === 'fixed')!.getBoundingClientRect().top);
  expect(bas.y + bas.height).toBeLessThanOrEqual(barre);
});

test('choisir une semaine replie la navigation, qui dit où l’on est', async ({ page }) => {
  await page.goto('/training');
  await page.getByRole('button', { name: /^Prépa FNSL ·/ }).click();
  await page.getByRole('button', { name: 'Semaine 2', exact: true }).click();
  const resume = page.getByRole('button', { name: /^Prépa FNSL ·.*Semaine 2/ });
  await expect(resume).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Accumulation', exact: true })).toHaveCount(0);
});

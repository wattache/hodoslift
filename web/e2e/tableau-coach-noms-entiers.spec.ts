import { expect, test } from '@playwright/test';

/** À 1024 PX, LE COACH LIT LE NOM ENTIER DE SES EXERCICES.
 *
 *  La colonne du nom porte le nom et sa nature ; le groupe (« DROP SET ») et la
 *  pastille d'objectifs vivent sous le nom.
 *
 *  MUTATION QUI ROUGIT : remettre le groupe et la pastille sur la ligne du nom —
 *  « MUSCLE UP » y devient « MUSCL… ». */

test.use({ viewport: { width: 1024, height: 800 } });

test('aucun nom d’exercice n’est tronqué dans le tableau du coach', async ({ page }) => {
  await page.goto('/training');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const noms = page.locator('[data-nom-exercice] button > span');
  await expect(noms.first()).toBeVisible();
  const tronques = await noms.evaluateAll(spans => spans
    .filter(s => (s as HTMLElement).offsetParent && s.textContent?.trim())
    .filter(s => s.scrollWidth > s.clientWidth)
    .map(s => s.textContent));
  expect(tronques).toEqual([]);
});

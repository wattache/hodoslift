import { devices, expect, test } from '@playwright/test';

/** Les graphes du suivi au téléphone — revue Impeccable du 03/11, lot 2.
 *  Profil tactile en tête de fichier : Playwright refuse `devices` dans un
 *  `describe`. */
test.use({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 } });

test('les graphes du suivi défilent au lieu de rétrécir', async ({ page }) => {
  /** Un SVG en `w-full` sur un viewBox de 880 px rendait des textes à 4 px.
   *  MUTATION QUI ROUGIT : retirer `min-w-[40rem]` des SVG. */
  await page.goto('/tracker');
  // Le graphe, pas une icône : celui qui vit dans un conteneur à défilement.
  const svg = page.locator('.overflow-x-auto svg[viewBox]').first();
  await expect(svg).toBeVisible();
  expect((await svg.boundingBox())!.width).toBeGreaterThanOrEqual(640);
});

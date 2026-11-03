import { devices, expect, test, type Page } from '@playwright/test';

/** LES DONNÉES EXTRÊMES AU TÉLÉPHONE — ce que l'audit « break-ui » du 02/11 a
 *  vu casser à 390 px. Chaque spec est vue ROUGE en rétablissant l'ancienne
 *  classe. */
// ⚠️ 360 px, PAS 390 : à 390 le bouton tient, et la spec resterait verte avec
// `truncate`. Les Android courants font 360.
test.use({ ...devices['Pixel 7'], viewport: { width: 360, height: 844 } });

const zone = (page: Page, nom: string) =>
  page.locator('svg[role="group"]').getByRole('button', { name: nom, exact: true }).first();

async function ouvrirLaDeclaration(page: Page) {
  await page.goto('/kine?vue=douleurs');
  await expect(page.getByRole('heading', { name: 'Mon épaule' })).toBeVisible();
  await zone(page, 'Pectoraux droite').click();
  await expect(page.locator('[data-formulaire-gene]')).toBeVisible();
}

test('le bouton qui confirme une note ne coupe pas la note qu’on confirme', async ({ page }) => {
  /** « ✓ SUIVRE CETTE DOULEUR (10/10) » faisait 250 px pour 190 disponibles, et
   *  `truncate` coupait justement le « (10/10) ». Le bouton passe à la ligne. */
  await ouvrirLaDeclaration(page);
  await page.getByRole('group', { name: /Intensité|Intensity/ }).getByRole('button', { name: /^10\/10/ }).click();
  const bouton = page.getByRole('button', { name: /Suivre cette douleur \(10\/10\)|Track this pain \(10\/10\)/ });
  await expect(bouton).toBeVisible();
  const coupe = await bouton.evaluate(e => e.scrollWidth > e.clientWidth + 1);
  expect(coupe).toBe(false);
});

test('la zone de commentaire grandit avec le texte, elle ne cache pas 8 lignes', async ({ page }) => {
  await ouvrirLaDeclaration(page);
  const zoneTexte = page.getByRole('textbox', { name: /^(Commentaire|Comment)$/ });
  const avant = (await zoneTexte.boundingBox())!.height;
  await zoneTexte.fill('Pincement vif en bas de la descente sur la troisième série, obligée d’adapter l’amplitude. '.repeat(5));
  const apres = (await zoneTexte.boundingBox())!.height;
  expect(apres).toBeGreaterThan(avant + 40);
});

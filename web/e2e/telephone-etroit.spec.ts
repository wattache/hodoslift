import { devices, expect, test } from '@playwright/test';

/** LE TÉLÉPHONE ÉTROIT — 375 px, et non 390.
 *
 *  ⚠️ POURQUOI UNE LARGEUR DE PLUS. Les specs de téléphone mesurent à 390 px, et
 *  une rangée qui fait 390 px y tient au pixel près : elle passe au vert et
 *  déborde sur tout écran plus étroit, où la page entière glisse de côté et où
 *  la barre du bas perd son dernier onglet. 375 px est la largeur des petits
 *  iPhone ; ce qui tient ici tient à 390.
 *
 *  La promesse est celle de `bandeaux-sans-defilement.spec.ts` : NE RIEN
 *  CACHER, ne rien faire défiler. Une rangée trop large passe à la ligne.
 */

test.use({ ...devices['Pixel 7'], viewport: { width: 375, height: 812 } });

const LARGEUR = 375;

test('les sous-onglets du suivi tiennent tous dans l’écran, sans défiler', async ({ page }) => {
  await page.goto('/tracker');
  const rangee = page.getByRole('tablist');
  const onglets = rangee.getByRole('tab');
  await expect(onglets).toHaveCount(5);
  // MUTATION QUI ROUGIT : la rangée en `inline-flex` sans `flex-wrap`.
  for (const o of await onglets.all()) {
    const b = (await o.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(LARGEUR);
  }
  // Tenir dans l'écran ne suffit pas à tenir la promesse : une rangée qui
  // défile y tiendrait aussi, en cachant ses derniers onglets.
  expect(await rangee.evaluate(el => getComputedStyle(el).overflowX)).toBe('visible');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('dans la liste des événements, une compétition garde son nom et sa date se lit', async ({ page }) => {
  await page.goto('/calendar');
  // « Open du club » figure aussi dans les échéances à venir : la ligne de la
  // liste des événements est celle qui porte le bouton de suppression.
  const ligne = page.getByRole('listitem').filter({ hasText: 'Open du club' })
    .filter({ has: page.getByTitle('Supprimer') });
  await expect(ligne).toHaveCount(1);
  // MUTATION QUI ROUGIT : la mention « se gère dans son onglet » en voisine de
  // rangée — elle prend la place du titre, qui tombe à une largeur nulle.
  const nom = (await ligne.getByText('Open du club', { exact: true }).boundingBox())!;
  expect(nom.width).toBeGreaterThanOrEqual(100);
  await expect(ligne).toContainText('se gère dans son onglet');
  // MUTATION QUI ROUGIT : la date rendue telle que le serveur l'écrit.
  await expect(ligne).not.toContainText(/\d{4}-\d{2}-\d{2}/);
});

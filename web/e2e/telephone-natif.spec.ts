import { devices, expect, test } from '@playwright/test';

/** CE QUI SÉPARE « UN SITE DANS UN NAVIGATEUR » D'UNE APPLI INSTALLÉE.
 *
 *  Trois règles globales d'`index.css` et d'`index.html`, posées une fois pour
 *  tout ce qui existe et existera. Chacune est vue ROUGE en retirant sa règle.
 *  L'enfoncement à l'appui, quatrième règle, a sa spec en profil ordinaire
 *  (`enfoncement.spec.ts`) : le profil tactile de Playwright ne tient pas
 *  l'état pressé.
 *
 *  ⚠️ `pointer: coarse` NE VIENT PAS DE LA TAILLE DE FENÊTRE : il faut un profil
 *  tactile, d'où le `test.use`. */
test.use({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 } });

async function ouvrirLaSeance(page: import('@playwright/test').Page) {
  await page.goto('/training');
  await page.getByRole('button', { name: 'Détail' }).click();
}

test('aucun champ ne descend sous 16 px : iOS zoomerait la page à la saisie', async ({ page }) => {
  const mesurer = () => page.evaluate(() =>
    [...document.querySelectorAll('input, textarea, select')]
      .filter(e => (e as HTMLElement).offsetParent !== null)
      .map(e => parseFloat(getComputedStyle(e).fontSize)));
  // L'athlète, dans sa séance, série par série.
  await ouvrirLaSeance(page);
  await page.getByTitle(/Voir notes|Ajouter une note/).first().click();
  await page.getByRole('button', { name: /Par série/i }).first().click();
  const athlete = await mesurer();
  // Le suivi et la bibliothèque : leurs champs étaient dessinés en 14 px.
  await page.goto('/tracker');
  await page.waitForTimeout(500);
  const suivi = await mesurer();
  await page.goto('/library');
  await page.waitForTimeout(500);
  const biblio = await mesurer();
  const tailles = [...athlete, ...suivi, ...biblio];
  expect(tailles.length).toBeGreaterThan(5);
  expect(Math.min(...tailles)).toBeGreaterThanOrEqual(16);
});

test.describe('mouvement réduit', () => {
  test('le volet ne glisse plus, il se fond', async ({ page }) => {
    // ⚠️ `emulateMedia`, pas `test.use({ reducedMotion })` : combiné au profil
    // d'appareil, ce dernier n'était pas appliqué (`matchMedia` répondait faux).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ouvrirLaSeance(page);
    await page.getByTitle(/Voir notes|Ajouter une note/).first().click();
    await page.locator('[data-signaler-gene]').first().click();
    const volet = page.getByRole('dialog');
    await expect(volet).toBeVisible();
    const variables = await volet.evaluate(e => {
      const s = getComputedStyle(e);
      return [s.getPropertyValue('--tw-enter-translate-y'), s.getPropertyValue('--tw-enter-translate-x')].map(v => v.trim());
    });
    expect(variables).toEqual(['0', '0']);
  });
});

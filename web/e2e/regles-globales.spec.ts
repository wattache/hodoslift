import { expect, test } from '@playwright/test';

/** DEUX RÈGLES GLOBALES, en profil ordinaire : elles ne dépendent pas du
 *  téléphone, et le profil tactile de Playwright ne tient pas l'état pressé. */

test('un bouton s’enfonce dès l’appui, avant toute réponse', async ({ page }) => {
  /** Règle d'`index.css` : `scale: 0.97` sur `:active`. Un bouton qui ne bouge
   *  pas sous le doigt paraît mort jusqu'à la réponse du serveur.
   *  MUTATION QUI ROUGIT : retirer la règle. */
  await page.goto('/training');
  // L'intro couvre l'écran au premier chargement, et avalerait l'appui.
  await expect(page.locator('#open, #boot')).toHaveCount(0, { timeout: 15_000 });
  const bouton = page.getByRole('button', { name: 'Chrono' }).first();
  const boite = (await bouton.boundingBox())!;
  await page.mouse.move(boite.x + boite.width / 2, boite.y + boite.height / 2);
  await page.mouse.down();
  const pendant = await bouton.evaluate(e => getComputedStyle(e).scale);
  await page.mouse.up();
  const apres = await bouton.evaluate(e => getComputedStyle(e).scale);
  expect(pendant).toBe('0.97');
  expect(apres).toBe('none');
});

test('la barre d’état du téléphone suit le thème', async ({ page }) => {
  /** `app-shell` repose la balise `theme-color` à chaque bascule : sombre
   *  comme l'en-tête, clair avec le thème clair — plus la bande dorée au-dessus
   *  d'un écran noir. MUTATION QUI ROUGIT : ne plus reposer la balise. */
  await page.goto('/training');
  const meta = page.locator('meta[name="theme-color"]');
  await expect(meta).toHaveAttribute('content', '#1B1A1F');
  await page.getByRole('button', { name: 'Passer en mode clair' }).click();
  await expect(meta).toHaveAttribute('content', '#F8F8FA');
  await page.getByRole('button', { name: 'Passer en mode sombre' }).click();
  await expect(meta).toHaveAttribute('content', '#1B1A1F');
});

import { expect, test } from '@playwright/test';

/** LES VOLETS ET FENÊTRES — audit « review-animations » du 02/11. */

async function ouvrirLeVolet(page: import('@playwright/test').Page) {
  await page.goto('/training');
  await page.getByRole('button', { name: 'Détail' }).click();
  await page.getByTitle(/Voir notes|Ajouter une note/).first().click();
  await page.locator('[data-signaler-gene]').first().click();
  const volet = page.getByRole('dialog');
  await expect(volet).toBeVisible();
  return volet;
}

test('un volet s’ouvre en 300 ms, pas en une demi-seconde', async ({ page }) => {
  /** MUTATION QUI ROUGIT : remettre `duration-500` dans `ui/sheet.tsx`. */
  const volet = await ouvrirLeVolet(page);
  const duree = await volet.evaluate(e => getComputedStyle(e).animationDuration);
  expect(duree).toBe('0.3s');
});

test('un volet qui se ferme emporte son contenu, il ne glisse pas vide', async ({ page }) => {
  /** MUTATION QUI ROUGIT : remettre la garde `ouvert &&` autour du contenu. */
  const volet = await ouvrirLeVolet(page);
  await page.keyboard.press('Escape');
  // La sortie dure 200 ms : juste après la demande, le volet glisse encore,
  // et doit encore porter son formulaire.
  const encoreLa = await volet.evaluate(e => e.getAttribute('data-state') === 'closed' && !!e.querySelector('svg[role="group"]'));
  expect(encoreLa).toBe(true);
});

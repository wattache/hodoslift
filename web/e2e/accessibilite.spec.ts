import { expect, test } from '@playwright/test';

/** CONTRASTE, NOMS ACCESSIBLES, GRAPHES — revue Impeccable du 03/11, lot 2.
 *  Chaque spec est vue ROUGE en retirant sa règle. */

/** Contraste WCAG entre deux couleurs `rgb(...)`. */
function contraste(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number).map(v => v / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

test('en thème clair, le mot d’intensité d’une douleur reste lisible', async ({ page }) => {
  /** Les couleurs d'intensité étaient des hex fixes posés en texte : « gênant »
   *  jaune sur blanc faisait 1,6:1. MUTATION QUI ROUGIT : retirer les jetons
   *  `--douleur-*` du bloc clair d'index.css. */
  await page.goto('/kine?vue=douleurs');
  await page.getByRole('button', { name: 'Passer en mode clair' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  // ⚠️ LA CARTE A UNE TRANSITION DE COULEUR : mesurée trop tôt, elle est encore
  // à mi-chemin du sombre, et le contraste lu ne vaut rien.
  await page.waitForTimeout(400);
  const releve = page.locator('[data-dernier-releve]').first();
  await expect(releve).toBeVisible();
  const { texte, fond } = await releve.evaluate(e => {
    let el: HTMLElement | null = e as HTMLElement; let fond = 'rgba(0, 0, 0, 0)';
    while (el && (fond === 'rgba(0, 0, 0, 0)' || fond === 'transparent')) { fond = getComputedStyle(el).backgroundColor; el = el.parentElement; }
    // ⚠️ EN sRGB : les jetons sont en oklch, et Chrome rend `oklch(…)` tel quel
    // dans `getComputedStyle` — et dans `fillStyle` aussi. Peindre un pixel et
    // le relire est la seule conversion sûre.
    const ctx = document.createElement('canvas').getContext('2d')!;
    const srgb = (c: string) => { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data; return `rgb(${r}, ${g}, ${b})`; };
    return { texte: srgb(getComputedStyle(e.querySelector('p span') as Element).color), fond: srgb(fond) };
  });
  await page.getByRole('button', { name: 'Passer en mode sombre' }).click();
  expect(contraste(texte, fond)).toBeGreaterThanOrEqual(4.5);
});

test('sur le tableau de bord, chaque champ porte un nom pour le lecteur d’écran', async ({ page }) => {
  /** Table des RM, objectifs : des champs qui s'annonçaient « champ ».
   *  MUTATION QUI ROUGIT : retirer l'`aria-label` de `OneRMCell`. */
  await page.goto('/dashboard');
  await expect(page.locator('#open, #boot')).toHaveCount(0, { timeout: 15_000 });
  // Les champs n'existent qu'en édition : table des RM, records, objectifs.
  // Un clic change le bouton en « Terminer » : on reprend la liste à chaque fois.
  for (let i = 0; i < 5 && await page.getByRole('button', { name: 'Éditer' }).count(); i++) {
    await page.getByRole('button', { name: 'Éditer' }).first().click();
  }
  const sansNom = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')]
      .filter(e => (e as HTMLElement).offsetParent !== null)
      .filter(e => !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || (e as HTMLInputElement).labels?.length))
      .map(e => `${e.tagName.toLowerCase()} ${e.className.slice(0, 40)}`));
  expect(sansNom).toEqual([]);
});

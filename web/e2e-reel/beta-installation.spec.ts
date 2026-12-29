import { expect, type Page } from '@playwright/test';

import { COACH } from './aides';
import { ouvrir, sansEcrire, test } from './beta-aides';

/** L'ICÔNE DE L'ÉCRAN D'ACCUEIL : posée depuis la bêta, elle rouvre la bêta ; posée
 *  depuis l'app, elle rouvre l'app. Le téléphone lit la fiche que la page porte au
 *  moment du geste — c'est donc la page servie qu'on interroge, pas le fichier. */

const ficheDeLaPage = async (page: Page) => {
  const adresse = await page.locator('link[rel="manifest"]').getAttribute('href');
  const fiche = await (await page.request.get(adresse!)).json() as { id?: string; start_url: string; short_name: string };
  return {
    ouvre: fiche.start_url,
    nom: fiche.short_name,
    nomSousLIcone: await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'),
  };
};

test('la bêta s’installe à côté de l’app : chaque page porte la fiche qui la rouvre', async ({ page }) => {
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/training');
    await expect(page.locator('.hl').first()).toBeVisible();
    expect(await ficheDeLaPage(page)).toEqual({ ouvre: '/beta', nom: 'Hodos Bêta', nomSousLIcone: 'Hodos Bêta' });

    await page.goto('/');
    await expect(page.locator('.hl')).toHaveCount(0);
    expect(await ficheDeLaPage(page)).toEqual({ ouvre: '/', nom: 'HodosLift', nomSousLIcone: 'HodosLift' });
  });
});

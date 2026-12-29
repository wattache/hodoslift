import { expect, type Page } from '@playwright/test';

import { COACH } from './aides';
import { ouvrir, sansEcrire, test } from './beta-aides';

/** L'ICÔNE DE L'ÉCRAN D'ACCUEIL : posée depuis la bêta, elle rouvre la bêta ; posée
 *  depuis l'app, elle rouvre l'app.
 *
 *  ⚠️ C'EST LA PAGE TELLE QUE LE SERVEUR L'ENVOIE QU'ON LIT, pas celle que l'app a
 *  fini de monter : un iPhone prend la fiche et le nom dans la réponse du serveur,
 *  et une balise échangée par l'app arrive après. */

const ficheServie = async (page: Page, adresse: string) => {
  const html = await (await page.request.get(adresse)).text();
  const attribut = (balise: RegExp, nom: string) => html.match(balise)?.[0].match(new RegExp(`\\s${nom}="([^"]*)"`))?.[1];
  const fiche = await (await page.request.get(attribut(/<link rel="manifest"[^>]*>/, 'href')!)).json() as { start_url: string; short_name: string; icons: { src: string; type: string }[] };
  const icone = attribut(/<link rel="apple-touch-icon"[^>]*>/, 'href')!;
  return {
    ouvre: fiche.start_url,
    nom: fiche.short_name,
    nomSousLIcone: attribut(/<meta name="apple-mobile-web-app-title"[^>]*>/, 'content'),
    icone,
    iconeServie: (await page.request.get(icone)).headers()['content-type'],
  };
};

test('la bêta s’installe à côté de l’app : chaque adresse sert la fiche qui la rouvre', async ({ page }) => {
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/training');
    await expect(page.locator('.hl').first()).toBeVisible();
    const beta = { ouvre: '/beta', nom: 'Hodos Bêta', nomSousLIcone: 'Hodos Bêta', icone: '/marque/icone-beta-180.png', iconeServie: 'image/png' };
    expect(await ficheServie(page, '/beta')).toEqual(beta);
    expect(await ficheServie(page, '/beta/training')).toEqual(beta);
    // La page montée dit la même chose que la page servie : rien ne la réécrit ensuite.
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest-beta.json');

    const app = { ouvre: '/', nom: 'HodosLift', nomSousLIcone: 'HodosLift' };
    expect(await ficheServie(page, '/')).toMatchObject(app);
    expect(await ficheServie(page, '/training')).toMatchObject(app);
  });
});

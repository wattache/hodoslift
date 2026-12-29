// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { poserLaFicheDeLaBeta } from './fiche-d-installation';

/** L'ICÔNE POSÉE DEPUIS LA BÊTA ROUVRE LA BÊTA, à côté de celle de l'app.
 *  MUTATION QUI ROUGIT : `start_url` de la bêta remis à `/`, son `id` retiré,
 *  un `data-beta` retiré d'une des trois balises de `index.html`, ou
 *  `poserLaFicheDeLaBeta` qui n'échange plus. */
const racine = join(__dirname, '../..');
const lire = (fichier: string) => readFileSync(join(racine, fichier), 'utf8');
const fiche = (fichier: string) => JSON.parse(lire(fichier)) as Record<string, unknown> & { icons: { src: string }[] };
const laPage = (enBeta: boolean) => {
  const page = new DOMParser().parseFromString(lire('index.html'), 'text/html');
  if (enBeta) poserLaFicheDeLaBeta(page);
  return {
    fiche: page.querySelector('link[rel="manifest"]')!.getAttribute('href')!,
    icone: page.querySelector('link[rel="apple-touch-icon"]')!.getAttribute('href')!,
    nom: page.querySelector('meta[name="apple-mobile-web-app-title"]')!.getAttribute('content')!,
  };
};

it('sous /beta, la page porte la fiche, l’icône et le nom de la bêta ; ailleurs, ceux de l’app', () => {
  expect(laPage(false)).toEqual({ fiche: '/manifest.json', icone: '/marque/icone-any.svg', nom: 'HodosLift' });
  expect(laPage(true)).toEqual({ fiche: '/manifest-beta.json', icone: '/marque/icone-beta.svg', nom: fiche('public/manifest-beta.json').short_name });
});

it('la fiche de la bêta ouvre la bêta, et le téléphone ne la confond pas avec celle de l’app', () => {
  const app = fiche(`public${laPage(false).fiche}`);
  const beta = fiche(`public${laPage(true).fiche}`);
  expect(app.start_url).toBe('/');
  expect(beta.start_url).toBe('/beta');
  // Sans `id`, une fiche prend celui de son `start_url` : les deux doivent différer.
  expect(beta.id).toBe('/beta');
  expect(app.id ?? app.start_url).not.toBe(beta.id);
  expect(beta.short_name).not.toBe(app.short_name);
  expect(beta).not.toHaveProperty('scope');
  for (const { src } of beta.icons) expect(existsSync(join(racine, 'public', src)), src).toBe(true);
  expect(existsSync(join(racine, 'public', laPage(true).icone))).toBe(true);
});

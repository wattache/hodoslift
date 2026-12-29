import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { estSousBeta, pageDeLaBeta } from './fiche-d-installation';

/** L'ICÔNE POSÉE DEPUIS LA BÊTA ROUVRE LA BÊTA, à côté de celle de l'app.
 *  MUTATION QUI ROUGIT : un `data-beta` retiré d'une balise de `index.html`,
 *  `start_url` de la bêta remis à `/`, son `id` retiré, une icône SVG rendue à la
 *  bêta, ou `/beta` renvoyé vers `index.html` dans `firebase.json`. */
const racine = join(__dirname, '../..');
const lire = (fichier: string) => readFileSync(join(racine, fichier), 'utf8');
const fiche = (fichier: string) => JSON.parse(lire(fichier)) as Record<string, unknown> & { icons: { src: string; type: string }[] };
const attribut = (html: string, balise: RegExp, nom: string) => balise.exec(html)![0].match(new RegExp(`\\s${nom}="([^"]*)"`))![1];
const balises = (html: string) => ({
  fiche: attribut(html, /<link rel="manifest"[^>]*>/, 'href'),
  icone: attribut(html, /<link rel="apple-touch-icon"[^>]*>/, 'href'),
  nom: attribut(html, /<meta name="apple-mobile-web-app-title"[^>]*>/, 'content'),
});
const app = () => balises(lire('index.html'));
const beta = () => balises(pageDeLaBeta(lire('index.html')));

it('la page servie sous /beta porte la fiche, l’icône et le nom de la bêta ; l’autre, ceux de l’app', () => {
  expect(app()).toEqual({ fiche: '/manifest.json', icone: '/marque/icone-any.svg', nom: 'HodosLift' });
  expect(beta()).toEqual({ fiche: '/manifest-beta.json', icone: '/marque/icone-beta-180.png', nom: fiche('public/manifest-beta.json').short_name });
  expect(pageDeLaBeta(lire('index.html'))).not.toMatch(/\sdata-beta="/);
});

it('une page sans valeur pour la bêta ne se publie pas en silence', () => {
  expect(() => pageDeLaBeta(lire('index.html').replace(/\sdata-beta="[^"]*"/g, ''))).toThrow(/data-beta/);
});

it('la fiche de la bêta ouvre la bêta, et le téléphone ne la confond pas avec celle de l’app', () => {
  const [a, b] = [fiche(`public${app().fiche}`), fiche(`public${beta().fiche}`)];
  expect(a.start_url).toBe('/');
  expect(b.start_url).toBe('/beta');
  // Sans `id`, une fiche prend celui de son `start_url` : les deux doivent différer.
  expect(b.id).toBe('/beta');
  expect(a.id ?? a.start_url).not.toBe(b.id);
  expect(b.short_name).not.toBe(a.short_name);
  expect(b).not.toHaveProperty('scope');
});

it('les icônes de la bêta sont des PNG présents : un iPhone ne lit pas le SVG', () => {
  const icones = [beta().icone, ...fiche('public/manifest-beta.json').icons.map(i => i.src)];
  for (const icone of icones) {
    expect(icone).toMatch(/\.png$/);
    expect(existsSync(join(racine, 'public', icone)), icone).toBe(true);
  }
  expect(fiche('public/manifest-beta.json').icons.every(i => i.type === 'image/png')).toBe(true);
});

it('l’hébergement envoie /beta vers la page de la bêta, avant la règle générale, et ne la met pas en cache', () => {
  const { rewrites, headers } = (JSON.parse(lire('firebase.json')) as {
    hosting: { rewrites: { source: string; destination: string }[]; headers: { source: string; headers: { key: string; value: string }[] }[] }[];
  }).hosting[0];
  const rang = (source: string) => rewrites.findIndex(r => r.source === source);
  for (const source of ['/beta', '/beta/**']) {
    expect(rewrites[rang(source)]?.destination, source).toBe('/beta.html');
    expect(rang(source), source).toBeLessThan(rang('!/assets/**'));
    expect(headers.find(h => h.source === source)?.headers, source).toEqual([{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }]);
  }
});

it('« sous /beta » dit la même chose que les deux règles de l’hébergement', () => {
  expect(['/beta', '/beta/', '/beta/training', '/beta?x=1'].map(estSousBeta)).toEqual([true, true, true, true]);
  expect(['/', '/training', '/betamax', '/x/beta'].map(estSousBeta)).toEqual([false, false, false, false]);
});

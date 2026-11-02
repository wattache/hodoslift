import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** CE QUE LE NAVIGATEUR LIT AVANT LE PREMIER SCRIPT : la barre d'état est
 *  sombre comme l'en-tête (plus la bande dorée au-dessus d'un écran noir), et
 *  le clavier Android redimensionne la page au lieu de recouvrir la barre du
 *  bas. MUTATION QUI ROUGIT : remettre l'or, ou retirer `interactive-widget`. */
const racine = join(__dirname, '../..');

it('la barre d’état est sombre avant même le premier script', () => {
  const html = readFileSync(join(racine, 'index.html'), 'utf8');
  expect(html).toMatch(/<meta name="theme-color" content="#1B1A1F"/);
  expect(JSON.parse(readFileSync(join(racine, 'public/manifest.json'), 'utf8')).theme_color).toBe('#1B1A1F');
});

it('le clavier Android redimensionne la page, il ne la recouvre pas', () => {
  const html = readFileSync(join(racine, 'index.html'), 'utf8');
  expect(html).toMatch(/name="viewport" content="[^"]*interactive-widget=resizes-content/);
});

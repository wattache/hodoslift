// Exporte en PNG les logos et les visuels Instagram du brandkit.
// Le nom du logo est rendu dans Barlow Condensed chargée ici : un SVG ouvert
// hors navigateur retombe sur une police système, le PNG non.
// Lancer depuis la racine : node brandkit/exporter.mjs
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const KIT = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(KIT, '../web/package.json'));
const { chromium } = require('playwright');

// En base64 : une page ouverte par setContent n'a pas le droit de lire le disque.
const woff2 = readFileSync(join(KIT, '../web/node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2')).toString('base64');
const police = `@font-face { font-family: 'Barlow Condensed'; font-weight: 700; src: url(data:font/woff2;base64,${woff2}); }`;
const svg = (nom) => readFileSync(join(KIT, 'logo/svg', nom), 'utf8');

const navigateur = await chromium.launch();
const page = await navigateur.newPage();

async function rendre(html, largeur, hauteur, echelle, sortie, rogne = largeur) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await page.setContent(`<style>${police} body{margin:0;background:transparent} svg{display:block;width:${largeur}px;height:${hauteur}px}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(KIT, 'logo/png', sortie), omitBackground: true, scale: 'css', clip: { x: 0, y: 0, width: rogne, height: hauteur } });
}

for (const coloris of ['or', 'blanc', 'noir']) {
  for (const taille of [512, 1024]) await rendre(svg(`symbole-${coloris}.svg`), taille, taille, 1, `symbole-${coloris}-${taille}.png`);
  for (const taille of [32, 64]) await rendre(svg(`favicon-${coloris}.svg`), taille, taille, 1, `favicon-${coloris}-${taille}.png`);
  // Le cadre du SVG est large pour la police de secours ; dans la vraie, le nom finit vers 75 %.
  await rendre(svg(`lockup-${coloris}.svg`), 1380, 240, 1, `nom-${coloris}.png`, 1060);
}

// Les visuels Instagram et les photos de profil.
const posts = await navigateur.newPage({ viewport: { width: 1200, height: 1500 } });
await posts.goto('file://' + join(KIT, 'instagram/posts.html'));
await posts.evaluate(() => document.fonts.ready);
for (const id of ['avatar', 'avatar-blanc', 'avatar-noir', 'post-1', 'post-2', 'post-3', 'post-4', 'post-5', 'post-6', 'post-7', 'post-8'])
  await posts.locator('#' + id).screenshot({ path: join(KIT, 'instagram/posts', `${id}.png`) });

await navigateur.close();

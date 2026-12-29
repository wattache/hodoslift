import { expect, test } from '@playwright/test';

/** LE PÔLE SANTÉ — trois listes : les signalements, les suivis en cours, les
 *  suivis terminés.
 *
 *  Les signalements sont un travail de TRIAGE : ouvrir l'écran, repérer d'un
 *  coup d'œil qui va mal, et l'ouvrir. Les specs visent ces trois gestes — pas
 *  les libellés du questionnaire, qui n'est pas arrêté.
 *
 *  Fixture : Théo signale des lombaires à 8/10, Léa un genou à 2/10 le même jour
 *  puis 5/10 trois jours plus tôt ; quarante suivis en cours, une centaine de
 *  terminés — l'écran se juge à ce volume. */

/** ⚠️ ATTENDRE LA DONNÉE, pas la page. Le mock répond en 150 ms et la vue affiche
 *  « aucun signalement » entre-temps : compter à cet instant rend zéro, donc un
 *  échec qui ressemble à une régression alors que rien n'est cassé. */
const ouvrirLeTableau = async (page: import('@playwright/test').Page) => {
  await page.goto('/signalements');
  await expect(page.getByRole('listitem').filter({ hasText: '/10' }).first()).toBeVisible();
};

test('l’entrée est dans la barre latérale et mène au tableau', async ({ page }) => {
  await page.goto('/dashboard');
  await page.getByRole('link', { name: /Pôle santé|Health hub/ }).click();

  await expect(page).toHaveURL(/\/signalements$/);
  // Le titre de la PAGE : la barre du haut porte déjà un h1 du même nom, avant que la page n'arrive.
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: /Pôle santé|Health hub/ })).toBeVisible();
});

test('une intensité FORTE se distingue d’une faible', async ({ page }) => {
  await ouvrirLeTableau(page);

  // Le point de l'écran : repérer sans lire. Les deux valeurs sont là, et elles
  // n'ont pas la même couleur — sinon la liste ne vaut pas mieux qu'un journal.
  const fort = page.getByText('8/10');
  const faible = page.getByText('2/10');
  await expect(fort).toBeVisible();
  await expect(faible).toBeVisible();
  expect(await fort.evaluate(e => getComputedStyle(e).color))
    .not.toBe(await faible.evaluate(e => getComputedStyle(e).color));
});

test('les jours sont groupés, du plus récent au plus ancien', async ({ page }) => {
  await ouvrirLeTableau(page);

  // Le jour s'AFFICHE en clair (« ven. 4 décembre ») ; son ordre se lit dans
  // l'attribut, qui reste une date ISO.
  const jours = await page.getByRole('tabpanel').locator('time')
    .evaluateAll(els => els.map(e => e.getAttribute('datetime')));
  expect(jours.length).toBeGreaterThan(1);
  expect([...jours].sort().reverse()).toEqual(jours);
});

test('changer de fenêtre relance la lecture sans vider l’écran', async ({ page }) => {
  await ouvrirLeTableau(page);

  // ⚠️ CE QUE CETTE SPEC NE PROUVE PAS, et il faut le dire : que le paramètre
  // `jours` parte au serveur. Le mock rend la MÊME liste quelle que soit la
  // fenêtre, donc trois boutons qui n'enverraient rien passeraient au vert.
  // L'effet réel est prouvé côté brokkr
  // (`test_le_plus_RECENT_en_premier_et_la_fenetre_se_regle`).
  //
  // Ce qui se vérifie ICI : le sélecteur change d'état, et la liste REVIENT —
  // une clé de requête mal formée la laisserait vide, ce qui se lirait comme
  // « plus personne ne signale rien ».
  for (const fenetre of ['90 j', '7 j'] as const) {
    await page.getByRole('button', { name: fenetre }).click();
    await expect(page.getByRole('button', { name: fenetre })).toHaveClass(/bg-gold/);
    await expect(page.getByRole('listitem').filter({ hasText: '/10' }).first())
      .toBeVisible();
  }
});

test('cliquer un athlète l’OUVRE, et mène à son suivi', async ({ page }) => {
  await ouvrirLeTableau(page);
  await page.getByRole('link', { name: 'Théo Bernard' }).first().click();

  await expect(page).toHaveURL(/\/kine$/);
  // ⚠️ LE PIÈGE que ce test garde : naviguer sans SÉLECTIONNER afficherait le
  // suivi de l'athlète précédemment choisi. L'écran répondrait à côté, et c'est
  // le genre de décalage qu'on ne remarque qu'en production.
  await expect(page.getByRole('heading', { name: /Théo Bernard/ })).toBeVisible();
});

const onglet = (page: import('@playwright/test').Page, nom: RegExp) => page.getByRole('tab', { name: nom });
const EN_COURS = /Suivis en cours|Ongoing follow-ups/;
const TERMINES = /Suivis terminés|Ended follow-ups/;

test('« suivis en cours » : les séances kiné faites sur prévues, au vrai volume', async ({ page }) => {
  await ouvrirLeTableau(page);
  await onglet(page, EN_COURS).click();

  const lignes = page.getByRole('tabpanel').getByRole('listitem');
  await expect(lignes).toHaveCount(40);
  // Théo a fait UNE séance kiné entière sur les trois de sa semaine.
  // Le texte VISIBLE : la ligne porte aussi le libellé du téléphone, masqué ici.
  await expect(lignes.filter({ hasText: 'Théo Bernard' }).getByText('1/3', { exact: true })).toBeVisible();
  await expect(lignes.filter({ hasText: 'Théo Bernard' })).toContainText('Lombaires');

  // La recherche réduit la liste sans changer d'onglet.
  await page.getByRole('searchbox').fill('theo');
  await expect(lignes).toHaveCount(1);
});

test('ranger un suivi le change d’onglet, et son signalement garde une puce', async ({ page }) => {
  await ouvrirLeTableau(page);
  await onglet(page, EN_COURS).click();
  const lignes = page.getByRole('tabpanel').getByRole('listitem');
  const theo = lignes.filter({ hasText: 'Théo Bernard' });

  await theo.getByRole('switch').click();
  await expect(theo).toHaveCount(0);
  await expect(onglet(page, EN_COURS)).toContainText('39');
  await expect(onglet(page, TERMINES)).toContainText('104');

  // ⚠️ RANGÉ, PAS RETIRÉ : il est dans l'autre liste, et il signale encore.
  await onglet(page, TERMINES).click();
  await expect(theo).toContainText(/Suivi terminé le|Follow-up ended on/);
  await expect(theo.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await onglet(page, /Signalements|Reports/).click();
  await expect(theo.first()).toContainText(/suivi terminé|follow-up ended/);

  // Et l'interrupteur le REPREND.
  await onglet(page, TERMINES).click();
  await theo.getByRole('switch').click();
  await expect(onglet(page, EN_COURS)).toContainText('40');
});

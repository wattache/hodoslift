import { expect, test, type Page } from '@playwright/test';

/** L'OBJECTIF DE BLOC SE POSE DEPUIS UNE LIGNE DE LA BASE (FRE-252, FRE-254) :
 *  le bouton cible ouvre une fenêtre pré-remplie, l'identité de la ligne y est
 *  figée. L'en-tête de la carte ajoute aussi un objectif LIBRE, et chaque carte
 *  porte son crayon : pas de mode « édition » à trouver d'abord (William, 13/11). */

const ouvrirLaBaseDu = async (page: Page, bloc: string) => {
  await page.goto('/training');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await page.getByRole('button', { name: bloc, exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: /^(Objectifs du bloc|Block objectives)$/ }).click();
};

test('une ligne qui a déjà son objectif le ROUVRE, au lieu d’en poser un doublon (FRE-255)', async ({ page }) => {
  /** Le muscle-up d'« Accumulation » porte déjà un objectif lié (5–8 kg).
   *  MUTATION QUI ROUGIT : ouvrir une fenêtre neuve sans chercher l'existant. */
  await ouvrirLaBaseDu(page, 'Accumulation');
  await page.getByRole('button', { name: /^Options de / }).first().click();
  await page.getByRole('button', { name: /^Poser un objectif depuis la ligne / }).first().click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText("Modifier l'objectif");
  await expect(fenetre.locator('[data-ligne-de-l-objectif]')).toContainText('MUSCLE UP');
  await expect(fenetre.locator('label', { hasText: /^Mouvement$/ })).toBeHidden();
  await expect(fenetre.getByLabel('Charge basse')).toHaveValue('5');
});

test('le crayon d’une carte ouvre sa fenêtre, sans mode édition', async ({ page }) => {
  /** MUTATION QUI ROUGIT : ne pas brancher le crayon — la carte ne s'édite plus. */
  await ouvrirLaBaseDu(page, 'Accumulation');
  await page.getByRole('button', { name: /^Modifier l'objectif MUSCLE UP/ }).first().click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText("Modifier l'objectif");
  await expect(fenetre.getByLabel('Charge basse')).toHaveValue('5');
});

test('« + Objectif » ajoute un objectif libre, carte repliée comprise', async ({ page }) => {
  /** MUTATION QUI ROUGIT : ne pas transmettre l'ajout — la fenêtre se ferme et
   *  la liste n'a rien gagné. */
  await page.goto('/training');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await page.getByRole('button', { name: 'Accumulation', exact: true }).click();
  // Par l'attribut, pas par le rôle : derrière la fenêtre ouverte, la liste est
  // masquée aux lecteurs d'écran et `getByRole` n'y verrait plus rien.
  const cartes = page.locator('button[aria-label^="Modifier l\'objectif"]');
  // Repliée : le bouton est là quand même, et il déplie.
  await page.getByRole('button', { name: 'Ajouter un objectif' }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toBeVisible();
  await expect(cartes.first()).toBeAttached();
  const avant = await cartes.count();
  await fenetre.locator('select').first().selectOption({ index: 1 });
  await fenetre.getByLabel('Charge basse').fill('123');
  await fenetre.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(cartes).toHaveCount(avant + 1);
  // Libre : aucune ligne de la BASE derrière lui, la carte le dit.
  await expect(page.getByRole('listitem').filter({ hasText: '123 kg' })).toContainText(/pas lié|pas de mesure/);
});

test('un objectif vide ne s’ajoute pas : la carte n’aurait qu’un « — »', async ({ page }) => {
  /** MUTATION QUI ROUGIT : `rienASauver = false` — « Ajouter » reste actif sur
   *  une fenêtre vierge. */
  await page.goto('/training');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await page.getByRole('button', { name: 'Accumulation', exact: true }).click();
  await page.getByRole('button', { name: 'Ajouter un objectif' }).click();
  const fenetre = page.getByRole('dialog');
  const ajouter = fenetre.getByRole('button', { name: 'Ajouter', exact: true });
  await expect(ajouter).toBeDisabled();
  await fenetre.getByLabel('Charge basse').fill('100');
  await expect(ajouter).toBeEnabled();
});

test('réordonner se fait dans la fenêtre', async ({ page }) => {
  /** MUTATION QUI ROUGIT : ne pas brancher les flèches — l'ordre ne bouge pas. */
  await ouvrirLaBaseDu(page, 'Accumulation');
  const noms = () => page.getByRole('button', { name: /^Modifier l'objectif / })
    .evaluateAll(b => b.map(e => e.getAttribute('aria-label')));
  const avant = await noms();
  await page.getByRole('button', { name: /^Modifier l'objectif / }).first().click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('button', { name: 'Monter cet objectif' })).toBeDisabled();
  await fenetre.getByRole('button', { name: 'Descendre cet objectif' }).click();
  await fenetre.getByRole('button', { name: 'Annuler' }).last().click();
  expect(await noms()).toEqual([avant[1], avant[0], ...avant.slice(2)]);
});

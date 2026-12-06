import { expect, test, type Page } from '@playwright/test';

import { arbre, modeCoach, nettoyer, poserDuRealise, poserUnMacro, seConnecter } from './aides';

/** ANNULER UNE SUPPRESSION : le bandeau remet TOUT, à tous les étages de l'arbre.
 *
 *  Une suppression efface tout de suite, avec ce qu'elle entraîne ; le serveur
 *  en garde de quoi la défaire, et l'écran propose « Annuler » quelques secondes.
 *
 *  ⚠️ ON COMPARE L'ARBRE ENTIER, AVANT ET APRÈS, tel que le serveur le rend : le
 *  réalisé de l'athlète, le lien d'un bi-set, les numéros des voisins. « L'objet
 *  est revenu » ne suffirait pas — une ligne remise sans son RPE, ou à la
 *  mauvaise place, reviendrait aussi.
 *
 *  ⚠️ ET ON ATTEND D'ABORD QUE LE SERVEUR AIT SUPPRIMÉ. Sans cette étape, un
 *  arbre « identique » après le clic prouverait seulement que rien n'est parti.
 */
test.afterEach(nettoyer);

const bandeau = (page: Page) => page.locator('[data-sonner-toast]');
const lignes = (page: Page) => page.locator('[data-nom-exercice]');

async function confirmer(page: Page): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
}

/** Trois lignes dont un bi-set, deux séances, et du RÉALISÉ sur le squat. */
async function decor(): Promise<void> {
  await poserUnMacro([], { sessions: [
    { name: 'Lundi', exercises: [
      { name: 'SQUAT', sets: '5', reps: '3', weight: '100' },
      { name: 'CURL BICEPS', sets: '3', reps: '12', groupId: 'g1' },
      { name: 'TRICEPS EXTENSION', sets: '3', reps: '12', groupId: 'g1' },
    ] },
    { name: 'Mardi', exercises: [{ name: 'BENCH PRESS', sets: '4', reps: '6' }] },
  ] });
  await poserDuRealise({ SQUAT: { weightDone: '102.5', feltRPE: '8' } });
}

const photo = async () => JSON.stringify(await arbre());

/** Supprime par l'écran, attend que le serveur l'ait fait, annule par le
 *  bandeau, et exige l'arbre d'avant — au caractère près. */
async function supprimerPuisAnnuler(page: Page, texte: string, supprimer: () => Promise<void>): Promise<void> {
  const avant = await photo();
  await supprimer();
  await expect.poll(photo, { timeout: 10_000 }).not.toBe(avant);

  await expect(bandeau(page)).toContainText(texte);
  await bandeau(page).getByRole('button', { name: 'Annuler', exact: true }).click();

  await expect.poll(photo, { timeout: 10_000 }).toBe(avant);
}

async function ouvrir(page: Page): Promise<void> {
  await seConnecter(page);
  await page.goto('/training');
  await modeCoach(page);
  // L'écran montre la semaine entière : les trois lignes du lundi, celle du mardi.
  await expect(lignes(page)).toHaveCount(4);
}

test('une LIGNE de bi-set : annuler la remet à sa place, et relie son partenaire', async ({ page }) => {
  await decor();
  await ouvrir(page);

  await supprimerPuisAnnuler(page, 'Exercice supprimé', async () => {
    await page.locator('[data-ligne="1"]').first().getByRole('button', { name: /^Déplier la ligne/ }).click();
    await page.getByTitle('Supprimer l’exercice').first().click();
    await confirmer(page);
    await expect(lignes(page)).toHaveCount(3);
  });

  // L'écran suit sans rechargement : la ligne est revenue ENTRE ses voisines.
  await expect(lignes(page)).toHaveCount(4);
  await expect(page.locator('[data-ligne="1"] [data-nom-exercice]')).toContainText('CURL BICEPS');
});

test('une SÉANCE : annuler la remet avec ses lignes et le réalisé de l’athlète', async ({ page }) => {
  await decor();
  await ouvrir(page);

  await supprimerPuisAnnuler(page, 'Séance supprimée', async () => {
    await page.getByTitle('Supprimer la séance').first().click();
    await confirmer(page);
    await expect(lignes(page)).toHaveCount(1);
  });

  await expect(lignes(page)).toHaveCount(4);
});

test('une SEMAINE : annuler la remet avec ses deux séances', async ({ page }) => {
  await decor();
  await ouvrir(page);

  await supprimerPuisAnnuler(page, 'Semaine supprimée', async () => {
    await page.getByRole('button', { name: /^Options ?: Semaine$/ }).click();
    await page.getByTitle('Supprimer le semaine').click();            // sic — l'accord est au code
    await confirmer(page);
    await expect(lignes(page)).toHaveCount(0);
  });

  await expect(lignes(page)).toHaveCount(4);
});

test('un BLOC : annuler le remet avec sa trame, ses semaines et son numéro', async ({ page }) => {
  await decor();
  await ouvrir(page);
  // Un macro garde au moins un bloc : il en faut deux pour en supprimer un.
  await page.getByRole('button', { name: /^Bloc$/ }).click();
  await page.getByRole('menuitem').last().click();
  await expect.poll(async () => (await arbre()).macros[0]?.blocks?.length ?? 0, { timeout: 10_000 }).toBe(2);

  await supprimerPuisAnnuler(page, 'Bloc supprimé', async () => {
    await page.getByRole('button', { name: /^Options ?: Bloc$/ }).click();
    await page.getByTitle('Supprimer le bloc').click();
    await confirmer(page);
  });
});

test('un MACRO : annuler remet tout ce qu’il portait', async ({ page }) => {
  await decor();
  await ouvrir(page);

  await supprimerPuisAnnuler(page, 'Macro supprimé', async () => {
    await page.getByRole('button', { name: /^Options ?: Macro$/ }).click();
    await page.getByTitle('Supprimer le macro').click();
    await confirmer(page);
    await expect(lignes(page)).toHaveCount(0);
  });

  await expect(lignes(page)).toHaveCount(4);
});

test('⚠️ deux suppressions de suite : UN bandeau, et il annule la DERNIÈRE', async ({ page }) => {
  await decor();
  await ouvrir(page);

  await page.locator('[data-ligne="0"]').first().getByRole('button', { name: /^Déplier la ligne/ }).click();
  await page.getByTitle('Supprimer l’exercice').first().click();
  await confirmer(page);
  await expect(lignes(page)).toHaveCount(3);
  // L'arbre SANS le squat : c'est lui que l'annulation de la seconde doit rendre.
  await expect.poll(async () => (await arbre()).macros[0].blocks[0].weeks[0].sessions![0].exercises.length,
                    { timeout: 10_000 }).toBe(2);
  const sansLeSquat = await photo();

  await page.getByTitle('Supprimer la séance').first().click();
  await confirmer(page);
  await expect.poll(photo, { timeout: 10_000 }).not.toBe(sansLeSquat);

  await expect(bandeau(page)).toHaveCount(1);
  await expect(bandeau(page)).toContainText('Séance supprimée');
  await bandeau(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect.poll(photo, { timeout: 10_000 }).toBe(sansLeSquat);
});

test('passé son délai, le bandeau s’en va et la suppression reste', async ({ page }) => {
  await decor();
  await ouvrir(page);

  await page.getByTitle('Supprimer la séance').first().click();
  await confirmer(page);
  await expect(bandeau(page)).toBeVisible();

  await expect(bandeau(page)).toHaveCount(0, { timeout: 12_000 });
  expect((await arbre()).macros[0].blocks[0].weeks[0].sessions).toHaveLength(1);
});

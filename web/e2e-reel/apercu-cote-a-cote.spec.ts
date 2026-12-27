import { expect, test, type Page } from '@playwright/test';
import { nettoyer, poserUnMacro, seConnecter } from './aides';

/** L'Aperçu, les jours côte à côte : trois séances, trois colonnes. */
test.afterEach(nettoyer);

const poserTroisJours = () => poserUnMacro([], { sessions: [
  { name: 'Lundi', exercises: [
    { name: 'SQUAT', sets: '4', reps: '4', weight: '82.5', aimedRPE: '8' },
    { name: 'DIPS', sets: '3', reps: '8', rest: '90', groupId: 'g1', groupKind: 'biset' },
    { name: 'PULL UP', sets: '3', reps: '6', groupId: 'g1', groupKind: 'biset' },
  ] },
  { name: 'Mercredi', exercises: [{ name: 'DIPS', sets: '5', reps: '5' }] },
  { name: 'Vendredi', exercises: [{ name: 'PULL UP', sets: '6', reps: '2' }] },
] });

const titres = (page: Page) => page.locator('article[aria-label^="Aperçu"] h4');
const places = async (page: Page) => (await titres(page).evaluateAll(
  els => els.map(e => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; })));

test('côte à côte : un jour par colonne, et le choix tient au rechargement', async ({ page }) => {
  await poserTroisJours();
  await page.setViewportSize({ width: 1440, height: 900 });
  await seConnecter(page);
  await page.goto('/training');

  // La bascule n'a de sens que sur l'Aperçu.
  await expect(page.getByRole('button', { name: 'Détail', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Côte à côte' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Aperçu', exact: true }).click();
  await expect(titres(page)).toHaveText(['Lundi', 'Mercredi', 'Vendredi']);
  const liste = await places(page);
  expect(new Set(liste.map(p => p.x)).size).toBe(1);

  await page.getByRole('button', { name: 'Côte à côte' }).click();
  const enColonnes = async () => {
    await expect(titres(page)).toHaveText(['Lundi', 'Mercredi', 'Vendredi']);
    const p = await places(page);
    expect(new Set(p.map(q => q.y)).size).toBe(1);
    expect(p[0].x).toBeLessThan(p[1].x);
    expect(p[1].x).toBeLessThan(p[2].x);
  };
  await enColonnes();

  const lundi = page.locator('article[aria-label^="Aperçu"] section').first();
  await expect(lundi).toContainText('Squat');
  await expect(lundi).toContainText('4 × 4');
  await expect(lundi).toContainText(/82[.,]5 kg/);
  await expect(lundi).toContainText('RPE 8');
  // Le bi-set dit ses tours et son repos UNE fois, en tête.
  await expect(lundi.getByText(/^3 tours$/)).toHaveCount(1);
  await expect(lundi).toContainText('1\'30');

  await page.reload();
  await enColonnes();
});

test('sur un téléphone, l’Aperçu reste la liste, même si l’ordinateur a choisi les colonnes', async ({ page }) => {
  await poserTroisJours();
  // La connexion se constate sur le bouton « Déconnexion », que le téléphone range dans le menu.
  await seConnecter(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem('ff-apercu-disposition', 'colonnes'));
  await page.goto('/training');
  await page.getByRole('button', { name: 'Aperçu', exact: true }).click();
  await expect(titres(page)).toHaveCount(3);
  expect(new Set((await places(page)).map(p => p.x)).size).toBe(1);
  await expect(page.getByRole('button', { name: 'Côte à côte' })).toHaveCount(0);
});

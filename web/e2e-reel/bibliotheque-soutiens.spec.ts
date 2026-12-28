import { expect, test } from '@playwright/test';

import { COACH, colonne, seConnecter } from './aides';

/** CE QU'UN EXERCICE FAIT PROGRESSER s'écrit sous le code que brokkr accepte.
 *
 *  Le nom entier (« SQUAT ») y est refusé en 422 : l'écran proposait le geste, le
 *  serveur ne l'enregistrait jamais. Le dev-mock accepte tout, il n'y verrait rien. */
const VIDER = "DELETE FROM library_entries WHERE name = 'E2E SOUTIEN'";
const SOUTIENS = "SELECT coalesce(array_to_string(supports, '+'), 'aucun') FROM library_entries WHERE name = 'E2E SOUTIEN'";

test.beforeEach(() => { colonne(`${VIDER}; INSERT INTO library_entries (category, name, structure, supports) VALUES ('exercices', 'E2E SOUTIEN', 'french-forge', '{DIP}')`); });
test.afterEach(() => { colonne(VIDER); });

test('le mouvement déjà soutenu se lit allumé, et en ajouter un garde le premier', async ({ page }) => {
  await seConnecter(page, COACH);
  await page.goto('/library');
  await page.getByRole('button', { name: /^Renforcement/ }).click();
  await page.getByPlaceholder(/Rechercher|Chercher/).first().fill('E2E SOUTIEN');
  await expect(page.getByRole('button', { name: 'Dips', exact: true })).toHaveClass(/text-gold/);
  await page.getByRole('button', { name: 'Squat', exact: true }).click();
  await expect.poll(() => colonne(SOUTIENS)).toBe('DIP+SQ');
  await page.getByRole('button', { name: 'Dips', exact: true }).click();
  await expect.poll(() => colonne(SOUTIENS)).toBe('SQ');
});

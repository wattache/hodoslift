import { expect, test } from '@playwright/test';

/** CHACUN ÉDITE SES LIGNES ET LIT CELLES DE L'AUTRE.
 *
 *  Fixture : Accumulation, semaine 1, séance 1 — cinq lignes du coach et une
 *  ligne KINÉ (FENTES BULGARE). Le compte du mock coache Léa sans être son kiné :
 *  il écrit les cinq premières, il lit la sixième.
 *
 *  ⚠️ Le serveur refuse ces écritures (`nature_reservee`, éprouvé dans brokkr) ;
 *  ici on garde l'AFFORDANCE : aucun champ sur une ligne qu'il refuserait. */

test('le coach lit le bloc du kiné, replié au-dessus de sa séance, sans pouvoir l’éditer', async ({ page }) => {
  await page.goto('/training');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await page.getByRole('button', { name: 'Accumulation', exact: true }).click();
  await page.getByRole('button', { name: /Semaine 1/ }).click();
  const seance = page.locator('[data-seance-id]').first();
  const tableau = seance.locator('[data-ligne-id]');
  await expect(tableau).toHaveCount(5);

  // MUTATION QUI ROUGIT : `session={s}` au lieu des seules lignes du visiteur —
  // la ligne kiné revient dans le tableau, avec ses champs.
  await expect(tableau.filter({ hasText: 'FENTES BULGARE' })).toHaveCount(0);

  const bloc = seance.locator('[data-lignes-de-l-autre="kine"]');
  await expect(bloc.locator('summary')).toContainText('Kiné');
  await expect(bloc.locator('summary')).toContainText('1 exos');
  // Replié d'office : c'est le travail de l'autre.
  await expect(bloc.getByText('FENTES BULGARE')).toBeHidden();

  await bloc.locator('summary').click();
  await expect(bloc.getByText('FENTES BULGARE')).toBeVisible();
  // En LECTURE : l'Aperçu, pas le tableau d'édition.
  await expect(bloc.locator('input, select, textarea, button')).toHaveCount(0);

  // Et le coach ne peut plus FAIRE d'une de ses lignes une ligne kiné.
  // MUTATION QUI ROUGIT : `kindSuivant(ex.kind)` sans le cycle du visiteur.
  const nature = seance.locator('[data-ligne="0"]').getByRole('button', { name: /^Nature de/ });
  await expect(nature).toHaveAccessibleName(/Entraînement\..*Échauffement/);
  await nature.click();
  await expect(seance.locator('[data-ligne="0"]').getByRole('button', { name: /^Nature de/ }))
    .toHaveAccessibleName(/Échauffement\..*Entraînement/);
});

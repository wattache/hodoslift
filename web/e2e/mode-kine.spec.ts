import { expect, test, type Page } from '@playwright/test';

/** LE MODE KINÉ — un domaine de programmation à côté de celui du coach.
 *
 *  Fixture : le compte du mock coache Théo ET le suit comme kiné (`/athletes/suivis`).
 *  C'est LE RÔLE COMBINÉ : il a les deux domaines, et choisit celui où il
 *  travaille. Léa, qu'il coache sans la suivre, n'a que le domaine du coach.
 *
 *  ⚠️ Ce que le serveur refuse est éprouvé dans brokkr (`test_natures_de_ligne`).
 *  Ici on garde l'AFFORDANCE : en mode Kiné, rien de ce qui est au coach ne
 *  s'offre — ni la charpente du bloc, ni sa trame. */

const ouvrir = async (page: Page, athlete: 'mock-theo' | 'mock-lea') => {
  // La sélection d'athlète se garde par compte : on la pose avant le premier rendu.
  await page.addInitScript((id) => {
    localStorage.setItem('eitri-selected-athlete:mock-coach', id);
  }, athlete);
  await page.goto('/training');
};
const mode = (page: Page, nom: string) => page.getByRole('button', { name: nom, exact: true });

test('qui coache sans suivre n’a pas le mode Kiné ; qui fait les deux a les trois', async ({ page }) => {
  await ouvrir(page, 'mock-lea');
  await expect(mode(page, 'Coach')).toBeVisible();
  // MUTATION QUI ROUGIT : le bouton Kiné offert sans regarder `naturesEcrites`.
  await expect(mode(page, 'Kiné')).toHaveCount(0);

  await ouvrir(page, 'mock-theo');
  await expect(mode(page, 'Coach')).toBeVisible();
  await expect(mode(page, 'Kiné')).toBeVisible();
});

test('en mode Kiné, la charpente du bloc ne s’offre pas et la séance du coach se lit, repliée', async ({ page }) => {
  await ouvrir(page, 'mock-theo');
  await mode(page, 'Coach').click();
  const cycleDeVie = page.getByRole('navigation', { name: 'Gérer' });
  const ajouter = (quoi: string) => page.getByRole('button', { name: quoi, exact: true });
  await expect(cycleDeVie).toBeVisible();
  await expect(ajouter('Séance')).toBeVisible();

  await mode(page, 'Kiné').click();
  // MUTATION QUI ROUGIT : la barre du cycle de vie rendue quel que soit le domaine.
  await expect(cycleDeVie).toHaveCount(0);
  await expect(ajouter('Séance')).toHaveCount(0);
  await expect(ajouter('Bloc')).toHaveCount(0);
  // ⚠️ « + SEMAINE » LUI RESTE : la semaine suivante naît de la précédente et de
  // la trame du coach. MUTATION QUI ROUGIT : le bouton rangé avec ceux du coach.
  await expect(ajouter('Semaine')).toBeVisible();
  await expect(page.getByTitle('Supprimer la séance')).toHaveCount(0);
  await expect(page.getByTitle('Renommer la séance')).toHaveCount(0);

  const seance = page.locator('[data-seance-id]').first();
  // Aucune ligne à lui dans cette séance : son tableau est vide, celui du coach replié DESSOUS.
  await expect(seance.locator('[data-ligne-id]')).toHaveCount(0);
  const duCoach = seance.locator('[data-lignes-de-l-autre="coach"]');
  await expect(duCoach.locator('summary')).toContainText('Séance du coach');
  await expect(duCoach.locator('input, select, textarea, button')).toHaveCount(0);
  // Et il peut toujours y poser SON exercice.
  await expect(seance.getByRole('button', { name: 'Ajouter un exercice' })).toBeVisible();
});

test('la trame du kiné ne porte que ses exercices, et un exercice ajouté y naît « kiné »', async ({ page }) => {
  // ⚠️ PAR LE BOUTON, pas par `?base=1` : l'adresse ouvre la trame avant que
  // l'athlète soit chargé, et l'écran la referme tant qu'il ne sait pas si le
  // visiteur programme — une course que seule la charge de la suite révèle.
  await ouvrir(page, 'mock-theo');
  await mode(page, 'Kiné').click();
  await page.getByRole('button', { name: 'Éditer la BASE du bloc' }).click();

  await expect(page.getByRole('heading', { name: 'Exercices du kiné' })).toBeVisible();
  // MUTATION QUI ROUGIT : les sections du coach rendues en mode Kiné.
  await expect(page.getByLabel('Début S1')).toHaveCount(0);
  // Il démarre SON bloc ; la semaine 1 du bloc est au coach.
  await expect(page.getByRole('button', { name: 'Démarrer mon bloc' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Générer la semaine/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Accessoire', exact: true }).click();
  const brouillon = page.locator('[data-accessoire-brouillon]');
  // MUTATION QUI ROUGIT : le brouillon créé avec `kind: null` — de l'entraînement,
  // que brokkr n'écrirait pas pour le kiné.
  const nature = brouillon.getByLabel(/^Nature de/);
  await expect(nature).toHaveValue('rehab');
  await expect(nature.locator('option')).toHaveCount(1);

  // Le mode Coach, lui, retrouve toute la trame.
  await mode(page, 'Coach').click();
  await expect(page.getByLabel('Début S1')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Générer la semaine/ })).toBeVisible();
});

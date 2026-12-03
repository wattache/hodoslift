import { expect, test, type Page } from '@playwright/test';

/** LE KINÉ PUR — `?visiteur=kine` : Kiné Démo ne coache personne et suit Théo,
 *  que Coach Démo coache (`mockVisiteur`, `api/mock.ts`). C'est le rôle de
 *  Thomas : le seul domaine qu'il a est le sien, sur l'athlète d'un autre.
 *
 *  `mode-kine.spec.ts` éprouve le rôle COMBINÉ, qui a les deux domaines et
 *  retrouve tout en repassant en mode Coach. Ici, il n'y a pas de mode Coach
 *  où se rattraper : ce qui s'adresse au coach n'a personne à qui parler.
 *
 *  ⚠️ Ce que le serveur refuse est éprouvé dans brokkr et sur le harnais réel
 *  (`e2e-reel/kine.spec.ts`). Ici on garde l'AFFORDANCE. */

const mode = (page: Page, nom: string) => page.getByRole('button', { name: nom, exact: true });
const fiche = (page: Page) => page.locator('h2', { hasText: 'Théo Bernard' }).locator('..');

test('le kiné pur arrive sur l’athlète qu’il suit, avec son seul domaine', async ({ page }) => {
  await page.goto('/training?visiteur=kine');
  // MUTATIONS QUI ROUGISSENT : `?visiteur` ignoré (c'est Coach Démo qui entre,
  // sur Léa) ; « mes athlètes » du mock filtrés sur Coach Démo quel que soit le visiteur.
  await expect(fiche(page)).toBeVisible();
  await expect(mode(page, 'Athlète')).toBeVisible();
  await expect(mode(page, 'Kiné')).toBeVisible();
  await expect(mode(page, 'Coach')).toHaveCount(0);

  // Sa pastille dit son LIEN : il suit Théo, il ne le coache pas.
  // MUTATION QUI ROUGIT : la pastille « Coach » posée sur `canManage`.
  await expect(fiche(page)).toContainText('Suivi kiné');
  await expect(fiche(page)).not.toContainText('Coach');

  // Le choix tient dans l'onglet : une adresse sans `?visiteur` reste chez le kiné…
  await page.goto('/training');
  await expect(mode(page, 'Kiné')).toBeVisible();
  await expect(mode(page, 'Coach')).toHaveCount(0);
  // …et `?visiteur=coach` le défait.
  await page.goto('/training?visiteur=coach');
  await expect(mode(page, 'Coach')).toBeVisible();
});

test('en mode Kiné, il lit la séance du coach et rien ne lui parle comme à un coach', async ({ page }) => {
  await page.goto('/training?visiteur=kine');
  await mode(page, 'Kiné').click();

  const seance = page.locator('[data-seance-id]').first();
  const duCoach = seance.locator('[data-lignes-de-l-autre="coach"]');
  await expect(duCoach.locator('summary')).toContainText('Séance du coach');
  await expect(duCoach.locator('input, select, textarea, button')).toHaveCount(0);
  await expect(seance.getByRole('button', { name: 'Ajouter un exercice' })).toBeVisible();

  // Ce bloc n'a pas de dates de semaine 1 : elles sont au coach, et le kiné n'a
  // ni champ ni chemin pour les poser.
  // MUTATION QUI ROUGIT : le message du coach (« pose d'abord… ») servi au kiné.
  const raison = page.getByRole('status').filter({ hasText: 'semaine 1' });
  await expect(raison).toContainText('le coach qui les pose');
  await expect(raison.getByRole('button')).toHaveCount(0);
  await expect(mode(page, 'Semaine').last()).toBeDisabled();

  // Dans sa trame, encore vide de ses exercices, rien ne lui parle des principes,
  // qui sont au coach : une trame vide démarre quand même SON bloc — il ajoutera
  // ses exercices à la main. Seules les dates, qui sont au coach, le retiennent.
  // MUTATION QUI ROUGIT : « rien à générer » servi au kiné sur une trame vide.
  await page.getByRole('button', { name: 'Éditer la BASE du bloc' }).click();
  await expect(page.getByRole('heading', { name: 'Exercices du kiné' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Générer la semaine 1' })).toBeDisabled();
  await expect(page.getByRole('status').filter({ hasText: 'semaine 1' })).toContainText('le coach qui les pose');
  await expect(page.getByRole('status').filter({ hasText: 'rien à générer' })).toHaveCount(0);
});

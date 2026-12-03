import { expect, test } from '@playwright/test';
import {
  BROKKR, KINE, S1_DATEE, arbre, colonne, jeton, nettoyer, poserUnMacro, poserUneBase, seConnecter,
} from './aides';

/** À QUI SERT UN EXERCICE, ET SA VIDÉO — du clic à la base, par le vrai chemin.
 *
 *  Un exercice de la bibliothèque dit à qui il sert (`library_entries.domaine` :
 *  coach, kiné, les deux) et peut porter une vidéo YouTube par combinaison de
 *  variantes (`videos_d_exercice`). Trois écrans en dépendent :
 *   - la FICHE de la Bibliothèque, où l'on bascule le domaine et pose la vidéo ;
 *   - la LISTE DE CHOIX d'une trame, qui s'ouvre sur le domaine où l'on programme ;
 *   - la LIGNE de séance, qui montre la vidéo de son exercice. */
const DU_COACH = 'E2E CURL MARTEAU';
const DU_KINE = 'E2E ABDUCTION POUCE';
const PARTAGE = 'E2E Y RAISE';
const VIDEO = 'https://www.youtube.com/watch?v=E2Evideo001';

const menage = () => {
  colonne(`DELETE FROM library_entries WHERE name IN ('${DU_COACH}', '${DU_KINE}', '${PARTAGE}') RETURNING 1`);
};
test.beforeEach(menage);
test.afterEach(async () => { await nettoyer(); menage(); });

async function poser(name: string, domaine: 'coach' | 'kine' | 'les_deux'): Promise<void> {
  const r = await fetch(`${BROKKR}/library/entries`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await jeton()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'exercices', name, domaine }),
  });
  expect(r.status).toBe(200);
}
const domaineEnBase = (name: string) => colonne(`SELECT domaine FROM library_entries WHERE name = '${name}'`);

test('la fiche dit à qui sert l’exercice : un clic le partage, un autre le réserve au kiné', async ({ page }) => {
  /** MUTATIONS QUI ROUGISSENT : la bascule qui n'écrit rien ; un exercice du
   *  kiné seul laissé dans l'onglet du coach. */
  await poser(DU_COACH, 'coach');
  await seConnecter(page);
  await page.goto('/library');
  await page.getByRole('button', { name: /^Renforcement/ }).click();
  const fiche = page.locator(`[data-entree="${DU_COACH}"]`);
  await expect(fiche.getByRole('button', { name: 'Renfo', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
  await expect(fiche.getByRole('button', { name: 'Kiné', exact: true })).toHaveAttribute('aria-pressed', 'false');

  await fiche.getByRole('button', { name: 'Kiné', exact: true }).click();
  await expect.poll(() => domaineEnBase(DU_COACH), { timeout: 10_000 }).toBe('les_deux');
  await fiche.getByRole('button', { name: 'Renfo', exact: true }).click();
  await expect.poll(() => domaineEnBase(DU_COACH), { timeout: 10_000 }).toBe('kine');

  // Réservé au kiné, il quitte l'onglet du coach et se lit dans celui du kiné.
  await expect(fiche).toHaveCount(0);
  await page.getByRole('button', { name: /^Kiné\s*\d+$/ }).click();
  await expect(fiche).toBeVisible();
});

test('la liste d’une trame s’ouvre sur le domaine du kiné, et « Tous » lui rend ceux du coach', async ({ page }) => {
  /** MUTATIONS QUI ROUGISSENT : rien d'écarté par défaut (l'exercice du coach
   *  est dans la liste du kiné) ; un exercice partagé écarté. */
  await poser(DU_COACH, 'coach');
  await poser(DU_KINE, 'kine');
  await poser(PARTAGE, 'les_deux');
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, {
    daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }], selectedPrincipaux: ['SQUAT'],
    principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count', weight: '100' }],
    accessories: [], s1StartDate: S1_DATEE.debut, s1EndDate: S1_DATEE.fin,
  });

  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: 'Accessoire', exact: true }).click();
  const liste = page.locator('[data-accessoire-brouillon] select').filter({ has: page.locator('option', { hasText: 'choisir' }) });
  const propose = (nom: string) => liste.locator('option', { hasText: nom });

  // Par défaut : les siens et les partagés, pas ceux du coach seul.
  await expect(propose(DU_KINE)).toHaveCount(1, { timeout: 10_000 });
  await expect(propose(PARTAGE)).toHaveCount(1);
  await expect(propose(DU_COACH)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Kiné seulement' })).toHaveAttribute('aria-pressed', 'true');

  // « Tous » : la bibliothèque entière — et l'exercice du coach se pose, en ligne du KINÉ.
  await page.getByRole('button', { name: 'Tous les exercices' }).click();
  await expect(propose(DU_COACH)).toHaveCount(1);
  await liste.selectOption(DU_COACH);
  await page.getByRole('button', { name: /^Ajouter à / }).click();
  await expect.poll(() => colonne(
    `SELECT name || ':' || kind FROM training_base_accessories WHERE block_id = '${bloc.id}'`), { timeout: 10_000 })
    .toBe(`${DU_COACH}:rehab`);

  // Revenue à son domaine, la liste ne le propose plus — la ligne posée garde son nom.
  await page.getByRole('button', { name: 'Kiné seulement' }).click();
  await expect(page.locator('[data-ligne-de-trame] select').filter({ has: page.locator('option', { hasText: 'choisir' }) }).first())
    .toHaveValue(DU_COACH);
});

test('une vidéo se pose sur la fiche, sous sa forme canonique, et la ligne de séance la montre', async ({ page }) => {
  /** MUTATIONS QUI ROUGISSENT : la ligne qui ne lit que son propre lien (la
   *  vidéo de la bibliothèque n'apparaît pas) ; l'adresse écrite telle quelle. */
  await poser(PARTAGE, 'les_deux');
  await poserUnMacro([{ name: PARTAGE, sets: '3', reps: '12' }]);

  await seConnecter(page, KINE);
  await page.goto('/library');
  const fiche = page.locator(`[data-entree="${PARTAGE}"]`);
  await fiche.getByRole('button', { name: 'Vidéo', exact: true }).click();
  await fiche.getByLabel('Lien YouTube').fill('https://youtu.be/E2Evideo001?t=12');
  await fiche.getByRole('button', { name: 'Poser', exact: true }).click();
  await expect.poll(() => colonne(
    `SELECT url || ' ' || variantes::text FROM videos_d_exercice WHERE exercice = '${PARTAGE}'`), { timeout: 10_000 })
    .toBe(`${VIDEO} {}`);
  await expect(fiche.locator(`a[href="${VIDEO}"]`)).toBeVisible();

  // La séance de l'athlète : la ligne de cet exercice ouvre SA vidéo.
  await page.goto('/training');
  await expect(page.getByText(PARTAGE).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(`a[href="${VIDEO}"]`).first()).toBeVisible();
});

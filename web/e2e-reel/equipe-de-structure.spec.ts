import { expect, test, type Page } from '@playwright/test';
import { COACH_ATHLETE, colonne, seConnecter } from './aides';

/** L'ÉQUIPE D'UNE STRUCTURE, COMPOSÉE PAR SON ADMIN — par le vrai chemin.
 *
 *  « French Forge me prête son kiné pour ElGustoLift » : l'admin d'une structure
 *  y fait venir quelqu'un par l'EMAIL de son compte, sans rien lui retirer
 *  ailleurs. Fabriqué ici avec le coach-athlète, rendu admin de SCAPPULIFT le
 *  temps de la spec — et PAS admin de la plateforme : c'est la population que
 *  l'écran Équipe refusait.
 *
 *  ⚠️ CE QUE LE DEV-MOCK NE PEUT PAS PROUVER : que brokkr ouvre `GET /users` et
 *  l'annuaire à l'admin d'UNE structure, que l'ajout ÉCRIT l'appartenance, et que
 *  le retrait ne touche qu'à cette structure. `kines_de_structure` est le seul
 *  œil qui le voit.
 *
 *  ⚠️ TOUT EST REMIS EN `afterEach`, même en échec : le kiné E2E est kiné de
 *  French Forge seule, et le coach-athlète n'administre pas SCAPPULIFT. */

const ouExerceLeKine = () =>
  colonne(`SELECT coalesce(string_agg(structure, ',' ORDER BY structure), '') FROM kines_de_structure WHERE uid = 'e2e-kine'`);

test.beforeEach(() => {
  colonne(`INSERT INTO admins_de_structure (uid, structure) VALUES ('e2e-coach-athlete', 'scappulift') ON CONFLICT DO NOTHING`);
});
test.afterEach(() => {
  colonne(`DELETE FROM admins_de_structure WHERE uid = 'e2e-coach-athlete' AND structure = 'scappulift';
           DELETE FROM kines_de_structure WHERE uid = 'e2e-kine' AND structure = 'scappulift'`);
});

const allerChezScappulift = async (page: Page) => {
  await page.getByRole('button', { name: /Changer de structure|Switch organisation/ }).click();
  await page.getByRole('listbox', { name: /Changer de structure|Switch organisation/ })
    .getByRole('option', { name: /SCAPPULIFT/ }).click();
};

test("l'admin d'une structure y ajoute un kiné par son email, qui reste kiné ailleurs, puis l'en retire", async ({ page }) => {
  expect(ouExerceLeKine()).toBe('french-forge');
  await seConnecter(page, COACH_ATHLETE);
  await allerChezScappulift(page);
  await page.goto('/admin');

  // Il lit l'équipe de SA structure, où le kiné French Forge n'est pas encore.
  const personnes = page.getByRole('list', { name: 'Personnes' });
  await expect(personnes.getByRole('listitem').first()).toBeVisible();
  const chercher = page.getByRole('textbox', { name: 'Chercher une personne' });
  await chercher.fill('Kiné E2E');
  await expect(personnes.getByRole('button', { name: /^Kiné E2E/ })).toHaveCount(0);
  await chercher.fill('');

  await page.getByRole('button', { name: 'Ajouter à l’équipe' }).click();
  await page.getByRole('textbox', { name: 'Email de son compte' }).fill('Kine-E2E@french-forge.test');
  await page.getByRole('combobox', { name: 'À quel titre' }).selectOption('kine');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();

  // Kiné des DEUX : l'ajout n'a rien retiré à French Forge.
  await expect.poll(ouExerceLeKine).toBe('french-forge,scappulift');
  const kine = page.getByRole('switch', { name: 'Kiné' });
  await expect(kine).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText(/Kiné chez French Forge/).first()).toBeVisible();
  // Ce que brokkr garde à l'admin de la plateforme n'est pas proposé.
  await expect(page.getByRole('heading', { name: 'Accès support' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: /^Admin de/ })).toHaveCount(0);

  // Le retirer d'ICI le laisse kiné de French Forge ; il quitte l'équipe de
  // SCAPPULIFT, et sa fiche avec.
  await kine.click();
  await expect.poll(ouExerceLeKine).toBe('french-forge');
  await expect(page.getByRole('heading', { level: 2, name: 'Kiné E2E' })).toHaveCount(0);
  expect(colonne(`SELECT count(*) FROM kines WHERE uid = 'e2e-kine'`)).toBe('1');
});

test("une adresse sans compte n'entre pas dans l'équipe", async ({ page }) => {
  await seConnecter(page, COACH_ATHLETE);
  await allerChezScappulift(page);
  await page.goto('/admin');
  const equipe = () => colonne(`SELECT (SELECT count(*) FROM coachs_de_structure WHERE structure = 'scappulift')
                                     + (SELECT count(*) FROM kines_de_structure WHERE structure = 'scappulift')`);
  const avant = equipe();
  await page.getByRole('button', { name: 'Ajouter à l’équipe' }).click();
  await page.getByRole('textbox', { name: 'Email de son compte' }).fill('personne@nulle-part.test');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByText(/Aucun compte HodosLift à cette adresse/)).toBeVisible();
  expect(equipe()).toBe(avant);
});

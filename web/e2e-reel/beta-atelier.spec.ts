import { expect, type Page } from '@playwright/test';

import { ATHLETE, COACH, colonne, KINE, poserDuRealise, poserUnMacro, S1_DATEE } from './aides';
import { choisirAuMenu, confirmer, daterLaSemaine1, geste, ouvrir, sansEcrire, test } from './beta-aides';

/** CE QUI N'EST PAS LA FICHE D'UN ATHLÈTE, dans la bêta : compétitions, bibliothèque,
 *  modèles de bilan, équipe, « À voir ». Partagé par tout le staff : une écriture de
 *  trop s'y voit chez tout le monde. */

const NOM = 'E2E Bêta';
const lu = (sql: string) => expect.poll(() => colonne(sql), { timeout: 10_000 });
const champ = async (page: Page, label: string, v: string) => { const c = page.getByLabel(label, { exact: true }); await c.fill(v); await c.blur(); };

test('compétition : créer, inscrire, préparer, annoncer, juger, supprimer', async ({ page, garde }) => {
  const VIDER = `DELETE FROM competitions WHERE name LIKE '${NOM}%'`;
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  const autres = `SELECT md5(string_agg(c::text, '' ORDER BY id)) FROM competitions c WHERE name NOT LIKE '${NOM}%'`;
  const avant = colonne(autres);
  const C = `(SELECT id FROM competitions WHERE name LIKE '${NOM}%')`;
  await ouvrir(page, COACH, '/competitions');
  const f = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Nouvelle compétition' }).click();
  await f.getByLabel('Nom').fill(NOM);
  await f.getByLabel('Premier jour').fill('2027-05-08');
  await f.getByLabel('Lieu').fill('Lyon');
  await f.getByRole('button', { name: 'Créer' }).click();
  await lu(`SELECT location FROM competitions WHERE name = '${NOM}'`).toBe('Lyon');

  await page.getByRole('button', { name: NOM, exact: true }).click();
  for (const nom of ['Alpha', 'Bravo']) {
    await page.locator('.pg').getByRole('button', { name: 'Ajouter un athlète' }).click();
    await f.getByLabel('Nom', { exact: true }).fill(nom);
    await f.getByLabel('Poids, kg').fill('72,5');
    await f.getByLabel('Genre').selectOption('M');
    await f.getByRole('button', { name: 'Ajouter', exact: true }).click();
  }
  await lu(`SELECT string_agg(name||' '||bodyweight_kg::float, ',' ORDER BY name) FROM competition_participants WHERE competition_id = ${C}`).toBe('Alpha 72.5,Bravo 72.5');

  await page.getByRole('button', { name: /^Alpha/ }).click();
  await champ(page, 'Poids du jour, kg', '71,8');
  await champ(page, 'SQUAT, essai 1, réaliste', '150');
  await lu(`SELECT string_agg(name||' '||bodyweight_kg::float, ',' ORDER BY name) FROM competition_participants WHERE competition_id = ${C}`).toBe('Alpha 71.8,Bravo 72.5');
  await page.reload();
  await page.getByRole('button', { name: /^Alpha/ }).click();
  await expect(page.getByLabel('SQUAT, essai 1, réaliste', { exact: true })).toHaveValue('150');

  await page.getByRole('button', { name: 'Retirer', exact: true }).click();
  await confirmer(page, 'Retirer');
  await lu(`SELECT string_agg(name, ',') FROM competition_participants WHERE competition_id = ${C}`).toBe('Bravo');

  await page.getByRole('button', { name: 'Toutes', exact: true }).click();
  await page.getByRole('button', { name: `Supprimer ${NOM}` }).click();
  await confirmer(page, 'Supprimer');
  await lu(`SELECT count(*) FROM competitions WHERE name LIKE '${NOM}%'`).toBe('0');
  expect(colonne(autres), 'les autres compétitions ne bougent pas').toBe(avant);
});

test('l’athlète lit les compétitions et ne peut rien y écrire', async ({ page }) => {
  await sansEcrire(async () => {
    await ouvrir(page, ATHLETE, '/competitions');
    await expect(page.getByRole('heading', { name: /Compétitions/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^(Nouvelle compétition|Supprimer )/ })).toHaveCount(0);
  });
});

test('bibliothèque : ajouter, préciser, filmer, renommer, sans toucher aux autres exercices', async ({ page, garde }) => {
  const VIDER = `DELETE FROM library_entries WHERE name LIKE 'E2E B%'`;
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  const autres = `SELECT md5(string_agg(e::text, '' ORDER BY id)) FROM library_entries e WHERE name NOT LIKE 'E2E B%'`;
  const avant = colonne(autres);
  const E = `FROM library_entries WHERE name LIKE 'E2E B%'`;
  await ouvrir(page, COACH, '/library');
  const f = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Ajouter un exercice' }).click();
  await f.getByLabel('Nom').fill('E2E BETA');
  await f.getByRole('button', { name: 'Squat', exact: true }).click();
  await f.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await lu(`SELECT category||'/'||name||'/'||array_to_string(supports, '+')||'/'||domaine||'/'||competition||'/'||structure ${E}`).toBe('exercices/E2E BETA/SQ/coach/false/french-forge');

  await page.getByPlaceholder('Chercher').fill('e2e beta');
  const l = page.locator('tr[data-entree="E2E BETA"]');
  await l.getByRole('button', { name: 'Kiné', exact: true }).click();
  await lu(`SELECT domaine ${E}`).toBe('les_deux');
  await choisirAuMenu(page, l.getByRole('button', { name: /fait progresser$/ }), 'Dips');
  await lu(`SELECT array_to_string(supports, '+') ${E}`).toBe('SQ+DIP');
  await page.keyboard.press('Escape');
  await l.getByRole('button', { name: 'Ajouter une vidéo à E2E BETA' }).click();
  await f.getByLabel('Lien YouTube').fill('https://youtu.be/dQw4w9WgXcQ');
  await f.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await lu(`SELECT count(*) FROM videos_d_exercice WHERE exercice = 'E2E BETA'`).toBe('1');
  await l.getByRole('button', { name: 'Renommer E2E BETA' }).click();
  await f.getByLabel('Nom').fill('E2E BETA DEUX');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await lu(`SELECT name||'/'||array_to_string(supports, '+')||'/'||domaine ${E}`).toBe('E2E BETA DEUX/SQ+DIP/les_deux');
  expect(colonne(autres), 'les autres entrées ne bougent pas').toBe(avant);
});

test('modèle de bilan : composer, archiver, remettre', async ({ page, garde }) => {
  const VIDER = `DELETE FROM bilan_modeles WHERE nom LIKE 'E2E B%' OR nom = 'Nouveau modèle'`;
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  const M = `FROM bilan_modeles WHERE nom LIKE 'E2E B%'`;
  await ouvrir(page, KINE, '/bilan-modeles');
  await choisirAuMenu(page, page.getByRole('button', { name: 'Nouveau modèle' }), 'Vide');
  await champ(page, 'Nom du modèle', NOM);
  await lu(`SELECT nom ${M}`).toBe(NOM);
  await page.goto('/beta/bilan-modeles');
  const menu = page.getByRole('button', { name: `Actions sur ${NOM}` });
  await choisirAuMenu(page, menu, 'Archiver');
  await expect(page.locator('tr').filter({ hasText: NOM }).getByText('Archivé')).toBeVisible();
  await choisirAuMenu(page, menu, 'Remettre dans les modèles');
  await expect(page.locator('tr').filter({ hasText: NOM }).getByText('Archivé')).toHaveCount(0);
  await choisirAuMenu(page, menu, 'Supprimer');
  await confirmer(page, 'Supprimer');
  await lu(`SELECT count(*) ${M}`).toBe('0');
});

test('admin : un rôle donné puis repris ne touche que ce compte et ce rôle', async ({ page, garde }) => {
  const UID = 'e2e-identite';
  const RENDRE = `UPDATE users SET is_admin = false WHERE uid = 'e2e-coach'; DELETE FROM kines_de_structure WHERE uid = '${UID}'; DELETE FROM kines WHERE uid = '${UID}'`;
  garde.apres(() => colonne(RENDRE));
  colonne(`UPDATE users SET is_admin = true WHERE uid = 'e2e-coach'`);
  const equipe = () => ['coachs_de_structure', 'kines_de_structure', 'admins_de_structure']
    .map(t => colonne(`SELECT coalesce(string_agg(x::text, ',' ORDER BY x::text), '') FROM ${t} x`)).join(' | ');
  const avant = equipe();
  await ouvrir(page, COACH, '/admin');
  await page.getByPlaceholder('Nom ou email').fill('identite-e2e');
  await page.getByRole('region', { name: 'Personnes' }).getByRole('button', { name: /identite-e2e/ }).click();
  const kine = page.getByRole('switch', { name: 'Kiné' });
  await kine.click();
  await lu(`SELECT count(*) FROM kines_de_structure WHERE uid = '${UID}'`).toBe('1');
  await expect(kine).toHaveAttribute('aria-checked', 'true');
  await expect(kine).toBeEnabled();
  await kine.click();
  await lu(`SELECT count(*) FROM kines_de_structure WHERE uid = '${UID}'`).toBe('0');
  expect(equipe(), 'le reste de l’équipe ne bouge pas').toBe(avant);
});

test('un coach sans rôle d’admin ne voit pas l’équipe', async ({ page, garde }) => {
  garde.tolerer(/\/(users|athletes\/annuaire)/);
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/admin');
    // L'écran arrivé, pas la page blanche d'avant : une absence s'y constaterait toujours.
    await expect(page.getByText('Rien à montrer')).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
    await expect(page.getByRole('button', { name: "Ajouter à l'équipe" })).toHaveCount(0);
  });
});

test('« Vu » range la séance pour le coach, sans rien écrire dans la séance', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100', aimedRPE: '7' }], { datesDeS1: S1_DATEE });
  daterLaSemaine1();
  await poserDuRealise({ SQUAT: { feltRPE: '9', weightDone: '100' } });
  await ouvrir(page, COACH, '/');
  await page.getByRole('button', { name: /^À voir/ }).click();
  const carte = page.locator('article').filter({ hasText: 'Lundi' }).first();
  await expect(carte).toContainText('RPE 9');
  await geste(() => carte.getByRole('button', { name: 'Vu' }).click(), { 'seance B1/S1/Lundi': { relue_le: [null, expect.any(String)], relue_par: [null, 'e2e-coach'] } });
  await expect(carte).toHaveCount(0);
});

test('« Ajouter un athlète » reste fermé sans adresse', async ({ page }) => {
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/');
    await page.getByRole('button', { name: 'Ajouter un athlète' }).first().click();
    const f = page.getByRole('dialog');
    await f.getByLabel('Prénom').fill('Camille');
    await expect(f.getByRole('button', { name: 'Ajouter', exact: true })).toBeDisabled();
  });
});


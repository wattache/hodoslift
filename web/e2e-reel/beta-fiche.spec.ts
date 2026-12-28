import { expect, type Page } from '@playwright/test';

import { ATHLETE, COACH, colonne, jourLocal, poserUnMacro, S1_DATEE } from './aides';
import { choisirAuMenu, confirmer, daterLaSemaine1, geste, ouvrir, sansEcrire, test } from './beta-aides';

/** LA FICHE DE L'ATHLÈTE, dans la bêta : ses objectifs, ses records, son journal,
 *  son calendrier, son identité. Rien de tout cela ne tient à un macrocycle : le
 *  ménage le rend tel qu'il était. */

const JOUR = jourLocal();
const FICHE = "(SELECT id FROM athletes WHERE legacy_id = 'e2e-athlete')";
const TABLES = ['athlete_goals', 'athlete_prs', 'daily_logs', 'calendar_events', 'objectifs_techniques'];

test.beforeEach(({ garde }) => {
  // La fiche telle que semée, colonne par colonne, et les tables qu'un autre passage aurait laissées.
  const fiche = colonne(`SELECT row_to_json(a)::text FROM athletes a WHERE id = ${FICHE}`).replaceAll("'", "''");
  garde.apres(() => colonne(
    `${TABLES.map(t => `DELETE FROM ${t} WHERE athlete_id = ${FICHE}`).join('; ')};
     UPDATE athletes a SET first_name = b.first_name, last_name = b.last_name, height_cm = b.height_cm, weight_kg = b.weight_kg, gender = b.gender, birth_date = b.birth_date,
            kine_uid = b.kine_uid, current_one_rm = b.current_one_rm, disques_techniques = b.disques_techniques, archive_le = b.archive_le,
            poids_depart_kg = b.poids_depart_kg, poids_depart_le = b.poids_depart_le
       FROM json_populate_record(NULL::athletes, '${fiche}') b WHERE a.id = b.id`));
});

async function ecrireDans(page: Page, label: string, v: string) {
  const c = page.getByLabel(label, { exact: true });
  await c.fill(v);
  await c.blur();
}
const carte = (page: Page, titre: string) => page.locator('section.card').filter({ has: page.getByRole('heading', { name: titre }) });

test('objectif de saison : poser, corriger, atteindre, supprimer', async ({ page }) => {
  await ouvrir(page, COACH, '/dashboard');
  const c = carte(page, 'Objectifs de la saison');
  const f = page.getByRole('dialog');
  await geste(async () => {
    await c.getByRole('button', { name: 'Objectif', exact: true }).click();
    await f.getByLabel('Mouvement').selectOption('SQUAT');
    await f.getByLabel(/^(Charge|Kilos|Kg)/i).fill('180');
    await f.getByRole('button', { name: 'Enregistrer' }).click();
  }, { '+ objectif_saison saison/SQUAT': { weight: '180', sets: '1', reps: '1', achieved_on: null, created_on: JOUR } });
  const ouvrirLeBut = () => c.getByRole('button', { name: /^Modifier l'objectif Squat/ }).click();
  await geste(async () => { await ouvrirLeBut(); await f.getByLabel(/^(Charge|Kilos|Kg)/i).fill('182,5'); await f.getByRole('button', { name: 'Enregistrer' }).click(); },
    { 'objectif_saison saison/SQUAT': { weight: ['180', '182.5'] } });
  await geste(async () => { await ouvrirLeBut(); await f.getByRole('button', { name: 'Marquer atteint' }).click(); }, { 'objectif_saison saison/SQUAT': { achieved_on: [null, JOUR] } });
  // Atteint, il se range derrière « 1 atteint », et se supprime après un oui.
  await c.getByRole('button', { name: /^1 atteint/ }).click();
  await ouvrirLeBut();
  await sansEcrire(async () => { await f.getByRole('button', { name: 'Supprimer' }).click(); await f.last().getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await f.getByRole('button', { name: 'Supprimer' }).click(); await f.last().getByRole('button', { name: 'Supprimer' }).click(); }, { '- objectif_saison saison/SQUAT': {} });
});

test('un record saisi par le coach, corrigé, puis retiré après un oui', async ({ page }) => {
  await ouvrir(page, COACH, '/dashboard');
  await carte(page, 'Records personnels').getByRole('button', { name: 'Modifier' }).click();
  const CASE = 'Squat, 5 reps, kg';
  await geste(() => ecrireDans(page, CASE, '140'), { '+ record record/SQUAT 5': { weight_kg: 140, sets: null } });
  await geste(() => ecrireDans(page, CASE, '142,5'), { 'record record/SQUAT 5': { weight_kg: [140, 142.5] } });
  await sansEcrire(async () => { await ecrireDans(page, CASE, ''); await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await ecrireDans(page, CASE, '0'); await confirmer(page, 'Supprimer'); }, { '- record record/SQUAT 5': {} });
});

test('un max corrigé ne remplace pas ceux des autres mouvements', async ({ page }) => {
  colonne(`UPDATE athletes SET current_one_rm = '{"squat": 180, "dip": 80}' WHERE id = ${FICHE}`);
  await ouvrir(page, COACH, '/dashboard');
  await carte(page, 'Charges en % du max').getByRole('button', { name: 'Modifier' }).click();
  await geste(() => ecrireDans(page, '1 rep max, Squat, kg', '185'), { 'fiche fiche': { current_one_rm: [{ squat: 180, dip: 80 }, { squat: 185, dip: 80 }] } });
});

test('l’athlète lit son aperçu et ne peut ni poser un record ni changer un max', async ({ page }) => {
  await sansEcrire(async () => {
    await ouvrir(page, ATHLETE, '/dashboard');
    await expect(carte(page, 'Charges en % du max')).toBeVisible({ timeout: 15_000 });
    await expect(carte(page, 'Records personnels').getByRole('button', { name: 'Modifier' })).toHaveCount(0);
    await expect(carte(page, 'Charges en % du max').getByRole('button', { name: 'Modifier' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Actions sur la fiche' })).toHaveCount(0);
  });
});

test('le journal : une mesure n’efface pas les autres, et va au jour choisi', async ({ page }) => {
  await ouvrir(page, ATHLETE, '/tracker');
  const HIER = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return jourLocal(d); })();
  const saisir = async (bouton: ReturnType<Page['getByRole']>, v: string) => {
    await bouton.click();
    await page.getByRole('dialog').getByRole('textbox').fill(v);
    await page.getByRole('dialog').getByRole('button', { name: 'Valider' }).click();
  };
  const N = `journal journal du ${JOUR}`;
  await geste(() => saisir(page.getByRole('button', { name: 'Ajouter', exact: true }).first(), '80,4'), { [`+ ${N}`]: { weight_kg: 80.4, sleep_hours: null } });
  await geste(() => saisir(page.getByRole('button', { name: /^Sommeil :/ }), '7,5'), { [N]: { sleep_hours: [null, 7.5] } });
  await geste(() => choisirAuMenu(page, page.getByRole('button', { name: 'Modifier', exact: true }).last(), 'Menstruation'), { [N]: { cycle_phase: [null, 'menstruation'] } });
  await page.getByRole('button', { name: 'Jour précédent' }).click();
  await geste(() => saisir(page.getByRole('button', { name: 'Ajouter', exact: true }).first(), '80,8'), { [`+ journal journal du ${HIER}`]: { weight_kg: 80.8 } });
});

test('le coach lit le journal sans rien pouvoir y écrire', async ({ page }) => {
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/tracker');
    await expect(page.getByText(/^Rempli par/)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.corps').getByRole('button', { name: /^Ajouter|: ajouter/ })).toHaveCount(0);
  });
});

test('un événement du calendrier : créer, corriger, supprimer', async ({ page }) => {
  await ouvrir(page, COACH, '/calendar');
  const f = page.getByRole('dialog');
  await geste(async () => {
    await page.getByRole('button', { name: 'Événement', exact: true }).click();
    await f.getByLabel('Nom').fill('Vacances');
    await f.getByLabel('Du', { exact: true }).fill('2027-02-01');
    await f.getByLabel('Au', { exact: true }).fill('2027-02-07');
    await f.getByRole('group', { name: 'Séances ces jours-là' }).getByRole('button', { name: 'Non' }).click();
    await f.getByRole('button', { name: 'Ajouter' }).click();
  }, { '+ evenement calendrier/Vacances': { start_date: '2027-02-01', end_date: '2027-02-07', can_train: false } });
  await geste(async () => {
    await page.getByRole('button', { name: 'Modifier Vacances' }).click();
    await f.getByLabel('Au', { exact: true }).fill('2027-02-10');
    await f.getByRole('button', { name: 'Enregistrer' }).click();
  }, { 'evenement calendrier/Vacances': { end_date: ['2027-02-07', '2027-02-10'] } });
  await geste(async () => { await page.getByRole('button', { name: 'Supprimer Vacances' }).click(); await confirmer(page, 'Supprimer'); }, { '- evenement calendrier/Vacances': {} });
});

test('la fiche : chaque champ part seul, le mail du compte est fermé', async ({ page }) => {
  await ouvrir(page, COACH, '/profil');
  await expect(page.getByLabel('Email', { exact: true })).toBeDisabled({ timeout: 15_000 });
  const lu = (c: string) => JSON.parse(colonne(`SELECT coalesce(to_json(${c})::text, 'null') FROM athletes WHERE id = ${FICHE}`)) as unknown;
  await geste(() => ecrireDans(page, 'Poids, kg', '81,5'), { 'fiche fiche': { weight_kg: [lu('weight_kg'), 81.5] } });
  await geste(() => ecrireDans(page, 'Taille, cm', '178'), { 'fiche fiche': { height_cm: [lu('height_cm'), 178] } });
  await geste(() => ecrireDans(page, 'Date de naissance', '1996-04-12'), { 'fiche fiche': { birth_date: [lu('birth_date'), '1996-04-12'] } });
  const disques = lu('disques_techniques') as number[] | null;
  await geste(() => page.getByRole('group', { name: 'Petits disques' }).getByRole('button', { name: '0,5', exact: true }).click(), { 'fiche fiche': { disques_techniques: [disques, [0.5, ...(disques ?? [])]] } });
});

test('archiver puis réactiver un athlète ne perd rien', async ({ page }) => {
  await ouvrir(page, COACH, '/dashboard');
  const menu = page.getByRole('button', { name: 'Actions sur la fiche' });
  await sansEcrire(async () => {
    await choisirAuMenu(page, menu, 'Archiver');
    await expect(page.getByText(/est archivé/)).toBeVisible();
    await expect.poll(() => colonne(`SELECT archive_le IS NOT NULL FROM athletes WHERE id = ${FICHE}`)).toBe('t');
    await choisirAuMenu(page, menu, 'Réactiver');
    await expect(page.getByText(/est de retour/)).toBeVisible();
  });
});

test('objectifs du bloc et points techniques, depuis l’en-tête de la semaine', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100' }], { datesDeS1: S1_DATEE });
  daterLaSemaine1();
  await ouvrir(page, COACH, '/training');
  const f = page.getByRole('dialog');
  const choisir = async (label: string, nom: string) => {
    await f.getByRole('button', { name: label, exact: true }).click();
    await page.getByPlaceholder('Rechercher…').fill(nom);
    await page.locator('[data-active]').filter({ hasText: new RegExp(`^${nom}$`) }).first().click();
    await expect(page.getByPlaceholder('Rechercher…')).toHaveCount(0);
  };
  await page.getByRole('button', { name: /^Technique/ }).click();
  await geste(async () => {
    await page.getByRole('button', { name: 'Point', exact: true }).click();
    await choisir('Mouvement', 'SQUAT');
    await page.getByLabel('À travailler', { exact: true }).fill('Genoux dehors');
    await f.getByRole('button', { name: 'Enregistrer' }).click();
  }, { '+ technique technique/SQUAT': { texte: 'Genoux dehors', clos_le: null } });
  await geste(() => page.getByRole('button', { name: 'À travailler' }).click(), { 'technique technique/SQUAT': { clos_le: [null, expect.stringContaining(JOUR)] } });
  await page.getByRole('button', { name: /^Objectifs/ }).click();
  await geste(async () => {
    await page.getByRole('button', { name: 'Objectif', exact: true }).click();
    await f.getByLabel('Mouvement').selectOption('SQUAT');
    await f.getByRole('button', { name: 'Ajouter', exact: true }).click();
  }, { '+ objectif B1/objectif/SQUAT': { atteint_le: null } });
  await geste(() => page.getByRole('button', { name: 'Marquer comme atteint' }).click(), { 'objectif B1/objectif/SQUAT': { atteint_le: [null, JOUR] } });
});

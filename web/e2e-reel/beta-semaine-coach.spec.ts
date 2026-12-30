import { expect, type Page } from '@playwright/test';

import { ATHLETE, COACH, patchBrut, poserDuRealise, poserUnMacro, S1_DATEE } from './aides';
import { choisirAuMenu, confirmer, daterLaSemaine1, geste, ouvrir, sansEcrire, test } from './beta-aides';

/** LE COACH ÉCRIT SA SEMAINE, dans la bêta : une case, une ligne, une séance, une semaine.
 *  Le réalisé de l'athlète et les lignes du kiné sont sous les mêmes mains : chaque
 *  geste dit ce qu'il écrit, et le harnais refuse tout le reste. */

const L = (nom: string, s = 'S1/Lundi') => `ligne B1/${s}/${nom}`;
const LUNDI = [
  { name: 'SQUAT', sets: '3', reps: '5', weight: '100', aimedRPE: '8', rest: '180' },
  { name: 'DIPS', sets: '4', reps: '8', weight: '20', aimedRPE: '7' },
  { name: 'BENCH PRESS', sets: '5', reps: '6', weight: '80' },
];
const semaine = () => poserUnMacro([], {
  sessions: [{ name: 'Lundi', exercises: LUNDI }, { name: 'Mardi', exercises: [{ name: 'DEADLIFT', sets: '2', reps: '3', weight: '140' }] }],
  datesDeS1: S1_DATEE,
});
const seance = (page: Page, nom: string) => page.locator('section.day').filter({ has: page.getByRole('heading', { name: nom, exact: true }) });
const ligne = (page: Page, nom: string) => page.locator('[data-ligne]').filter({ has: page.getByRole('button', { name: nom, exact: true }) });
async function ecrireDans(page: Page, label: string, v: string) {
  const c = page.getByLabel(label, { exact: true });
  await c.fill(v);
  await c.blur();
}
async function ouvrirLaListe(page: Page) {
  await ouvrir(page, COACH, '/training');
  await expect(ligne(page, 'Squat')).toBeVisible({ timeout: 15_000 });
}
/** Les flèches n'apparaissent qu'au survol du numéro. */
async function bouger(page: Page, nom: string, sens: 'Monter' | 'Descendre') {
  await ligne(page, nom).locator('.num').hover();
  await ligne(page, nom).getByRole('button', { name: sens }).click();
}
async function deplier(page: Page, nom: string) {
  const b = page.getByRole('button', { name: `Détail de ${nom}`, exact: true });
  if (await b.getAttribute('aria-expanded') !== 'true') await b.click();
}
const annuler = (page: Page) => page.locator('[data-sonner-toast]').getByRole('button', { name: 'Annuler', exact: true }).click();

test('ouvrir, déplier, changer de vue et parcourir les cases n’écrit rien', async ({ page }) => {
  await semaine();
  await sansEcrire(async () => {
    await ouvrirLaListe(page);
    await deplier(page, 'Squat');
    await page.getByLabel('Séries, Squat').focus();
    for (const t of ['Enter', 'Enter', 'ArrowRight', 'ArrowDown', 'Tab', 'Tab']) await page.keyboard.press(t);
    // Échap rend la valeur d'avant.
    await page.getByLabel('Charge, Squat').fill('999');
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Charge, Squat')).toHaveValue('100');
    await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Colonnes' }).click();
    await page.locator('.cols').getByRole('button', { name: /^Squat/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
    await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Trame' }).click();
    await expect(page.getByRole('heading', { name: 'Trame', exact: true })).toBeVisible();
    await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Liste' }).click();
    await expect(ligne(page, 'Squat')).toBeVisible();
  });
});

test('chaque case écrit sa colonne, sur sa ligne', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await geste(() => ecrireDans(page, 'Séries, Squat', '4'), { [L('SQUAT')]: { sets: ['3', '4'] } });
  await geste(() => ecrireDans(page, 'Répétitions, Dips', '10'), { [L('DIPS')]: { reps: ['8', '10'] } });
  await geste(() => ecrireDans(page, 'Charge, Squat', '102,5'), { [L('SQUAT')]: { weight: ['100', '102.5'], weight_locked: [false, true] } });
  await geste(() => ligne(page, 'Squat').getByRole('button', { name: 'Verrou de charge' }).click(), { [L('SQUAT')]: { weight_locked: [true, false] } });
  await geste(() => ecrireDans(page, 'Repos, Squat', '3:30'), { [L('SQUAT')]: { rest: ['180', '210'] } });
  await geste(() => page.getByLabel('RPE visé, Dips').selectOption('8.5'), { [L('DIPS')]: { aimed_rpe: ['7', '8.5'] } });
  await geste(() => ligne(page, 'Dips').getByRole('button', { name: 'rep', exact: true }).click(), { [L('DIPS')]: { reps_unit: [null, 'sec'] } });
  await geste(() => ecrireDans(page, 'Charge, Deadlift', '145'), { [L('DEADLIFT', 'S1/Mardi')]: { weight: ['140', '145'], weight_locked: [false, true] } });
});

test('Entrée descend dans la colonne, et la dernière frappe s’écrit', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await geste(async () => {
    await page.getByLabel('Séries, Squat').fill('6');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Séries, Dips')).toBeFocused();
    await page.keyboard.type('6');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Séries, Bench press')).toBeFocused();
  }, { [L('SQUAT')]: { sets: ['3', '6'] }, [L('DIPS')]: { sets: ['4', '6'] } });
});

test('le volet règle la charge au pas de 2,5', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await page.getByLabel('Séries, Squat').click();
  await geste(() => page.getByRole('button', { name: 'Plus 2,5 kg' }).click(), { [L('SQUAT')]: { weight: ['100', '102.5'], weight_locked: [false, true] } });
  await geste(() => page.getByRole('button', { name: 'Moins 2,5 kg' }).click(), { [L('SQUAT')]: { weight: ['102.5', '100'] } });
});

test('tirer une case la recopie sur les lignes traversées, et pas au-delà', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  const case1 = ligne(page, 'Squat').locator('.c').first();
  await case1.locator('input').click();
  const p = (await case1.locator('.dot').boundingBox())!;
  const but = (await ligne(page, 'Dips').boundingBox())!;
  await geste(async () => {
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
    await page.mouse.down();
    await page.mouse.move(p.x, but.y + but.height / 2, { steps: 6 });
    await page.mouse.up();
  }, { [L('DIPS')]: { sets: ['4', '3'] } });
});

test('une consigne changée périme le réel qu’elle décrivait, jamais le ressenti ni les autres lignes', async ({ page }) => {
  await semaine();
  await poserDuRealise({
    SQUAT: { repsDone: '4', weightDone: '105', feltRPE: '9', athleteFeedback: 'Dur' }, DIPS: { repsDone: '7', weightDone: '22.5', feltRPE: '8' },
  });
  await ouvrirLaListe(page);
  await geste(() => ecrireDans(page, 'Séries, Squat', '4'), { [L('SQUAT')]: { sets: ['3', '4'] } });
  await geste(() => ecrireDans(page, 'Répétitions, Squat', '6'), { [L('SQUAT')]: { reps: ['5', '6'], reps_done: ['4', null] } });
  await geste(() => ecrireDans(page, 'Charge, Squat', '110'), { [L('SQUAT')]: { weight: ['100', '110'], weight_locked: [false, true], weight_done: ['105', null] } });
});

test('la fenêtre « préciser » : nom, variante, format, tempo, nature', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await ligne(page, 'Dips').getByRole('button', { name: 'Dips', exact: true }).click();
  const f = page.getByRole('dialog');
  const dansLaListe = async (label: string, cherche: string, option: RegExp | string) => {
    await f.getByRole('button', { name: label, exact: true }).click();
    await page.getByPlaceholder(/Rechercher|Chercher/).fill(cherche);
    await page.locator('[data-active]').filter({ hasText: option }).first().click();
  };
  await geste(() => dansLaListe('Exercice', 'PULL UP', /^PULL UP$/), { [L('DIPS')]: { name: ['DIPS', 'PULL UP'] } });
  const P = L('PULL UP');
  await geste(() => f.getByRole('combobox').selectOption('CLUSTER'), { [P]: { format: [null, 'CLUSTER'] } });
  await geste(() => ecrireDans(page, 'Motif du format', '1/1/1'), { [P]: { cluster_mode: [null, '1/1/1'] } });
  await geste(() => ecrireDans(page, 'Repos du cluster', '15s'), { [P]: { cluster_rest: [null, '15s'] } });
  await geste(() => f.getByRole('button', { name: 'Échauffement' }).click(), { [P]: { kind: [null, 'warmup'] } });
  await sansEcrire(() => f.getByRole('button', { name: 'Terminé' }).click());
});

test('note du coach et lien vidéo, depuis la ligne dépliée', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await deplier(page, 'Squat');
  await geste(() => ecrireDans(page, 'Note du coach', 'Descends plus bas'), { [L('SQUAT')]: { coach_note: [null, 'Descends plus bas'] } });
  await geste(() => ecrireDans(page, 'Lien vidéo', 'https://youtu.be/E2Evideo001'), { [L('SQUAT')]: { link: [null, 'https://youtu.be/E2Evideo001'] } });
});

test('lier deux lignes, régler le groupe, puis délier', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await deplier(page, 'Squat');
  const gid: unknown = expect.stringMatching(/^biset-/);
  await geste(() => page.locator('.more').getByRole('button', { name: 'Lier à la suivante' }).click(),
    { [L('SQUAT')]: { group_id: [null, gid], group_kind: [null, 'biset'] }, [L('DIPS')]: { group_id: [null, gid], group_kind: [null, 'biset'] } });
  await geste(() => ecrireDans(page, 'Tours', '5'), { [L('SQUAT')]: { sets: ['3', '5'] }, [L('DIPS')]: { sets: ['4', '5'] } });
  await geste(() => page.getByRole('button', { name: 'Sans lâcher' }).click(), { [L('SQUAT')]: { unbroken: [false, true] } });
  await geste(() => page.getByRole('button', { name: 'Délier' }).click(),
    { [L('SQUAT')]: { group_id: [gid, null], group_kind: ['biset', null], unbroken: [true, false] }, [L('DIPS')]: { group_id: [gid, null], group_kind: ['biset', null] } });
});

test('ligne pliée : lier, dupliquer et supprimer sans ouvrir le détail', async ({ page }) => {
  await semaine();
  await poserDuRealise({ DIPS: { feltRPE: '8', weightDone: '20' } });
  await ouvrirLaListe(page);
  const surLaLigne = async (nom: string, geste: string) => {
    await ligne(page, nom).hover();
    await ligne(page, nom).getByRole('button', { name: `${geste} ${nom}`, exact: true }).click();
  };
  const gid: unknown = expect.stringMatching(/^biset-/);
  await geste(() => surLaLigne('Squat', 'Lier à la suivante,'),
    { [L('SQUAT')]: { group_id: [null, gid], group_kind: [null, 'biset'] }, [L('DIPS')]: { group_id: [null, gid], group_kind: [null, 'biset'] } });
  // La dernière d'une séance n'a rien après elle : pas de bouton qui ne ferait rien.
  await expect(ligne(page, 'Bench press').getByRole('button', { name: /^(Lier|Ajouter la suivante)/ })).toHaveCount(0);
  await geste(() => page.getByRole('button', { name: 'Délier' }).click(),
    { [L('SQUAT')]: { group_id: [gid, null], group_kind: ['biset', null] }, [L('DIPS')]: { group_id: [gid, null], group_kind: ['biset', null] } });
  // Un résultat ne part pas sans un oui.
  await sansEcrire(async () => {
    await surLaLigne('Dips', 'Supprimer');
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  });
  await surLaLigne('Squat', 'Dupliquer');
  await expect(page.locator('[data-ligne]').filter({ hasText: 'Squat' })).toHaveCount(2);
  await expect(page.locator('.more')).toHaveCount(0);
});

test('un exercice se glisse par sa poignée, visible sans survol', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await page.mouse.move(0, 0);
  await expect(ligne(page, 'Squat').locator('.prise svg')).toBeVisible();
  await geste(() => ligne(page, 'Squat').locator('.prise').dragTo(ligne(page, 'Dips').locator('.nm')),
    { [L('SQUAT')]: { position: [0, 1] }, [L('DIPS')]: { position: [1, 0] } });
});

test('en colonnes : glisser, dupliquer et supprimer sans quitter la vue', async ({ page }) => {
  await semaine();
  await poserDuRealise({ DIPS: { feltRPE: '8', weightDone: '20' } });
  await ouvrir(page, COACH, '/training', { forme: 'colonnes' });
  const jour = (i: number) => page.locator('.co4').nth(i);
  const tuile = (nom: string) => page.locator('.co4 [data-ligne]').filter({ has: page.getByRole('button', { name: new RegExp(`^${nom}`) }) });
  await expect(tuile('Squat').locator('.prise svg')).toBeVisible();
  // Les colonnes ont la hauteur de la plus remplie, pas celle de la page.
  const hauteurs = await page.locator('.co4').evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().height)));
  expect(Math.max(...hauteurs) - Math.min(...hauteurs)).toBeLessThanOrEqual(1);
  expect(hauteurs[0]).toBeLessThan(450);

  await geste(() => tuile('Squat').dragTo(tuile('Dips')), { [L('SQUAT')]: { position: [0, 1] }, [L('DIPS')]: { position: [1, 0] } });
  // Sous la dernière tuile d'un autre jour : elle s'y range en dernier.
  await geste(() => tuile('Bench press').dragTo(jour(1).locator('footer'), { targetPosition: { x: 20, y: 8 } }), { [L('BENCH PRESS')]: { position: [2, 1] } });
  await expect(jour(1).locator('[data-ligne]')).toHaveText([/^Deadlift/, /^Bench press/]);
  await expect(jour(0).locator('[data-ligne]')).toHaveCount(2);

  // Un résultat ne part pas sans un oui.
  await sansEcrire(async () => {
    await tuile('Dips').hover();
    await tuile('Dips').getByRole('button', { name: 'Supprimer Dips' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  await tuile('Squat').hover();
  await tuile('Squat').getByRole('button', { name: 'Dupliquer Squat' }).click();
  await expect(tuile('Squat')).toHaveCount(2);
  await tuile('Deadlift').hover();
  await tuile('Deadlift').getByRole('button', { name: 'Supprimer Deadlift' }).click();
  await expect(tuile('Deadlift')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('monter, descendre et changer de séance déplacent la ligne sans rien réécrire d’elle', async ({ page }) => {
  await semaine();
  await poserDuRealise({ SQUAT: { feltRPE: '9', weightDone: '105' } });
  await ouvrirLaListe(page);
  await geste(() => bouger(page, 'Squat', 'Descendre'), { [L('SQUAT')]: { position: [0, 1] }, [L('DIPS')]: { position: [1, 0] } });
  await geste(() => bouger(page, 'Squat', 'Monter'), { [L('SQUAT')]: { position: [1, 0] }, [L('DIPS')]: { position: [0, 1] } });
  await deplier(page, 'Bench press');
  await page.locator('.more').getByRole('button', { name: 'Déplacer vers…' }).click();
  await page.locator('.pop').getByRole('button', { name: 'Mardi' }).click();
  await expect(seance(page, 'Mardi').locator('[data-ligne]')).toHaveCount(2);
  await expect(seance(page, 'Lundi').locator('[data-ligne]')).toHaveCount(2);
});

test('ajouter, dupliquer, supprimer puis annuler une ligne', async ({ page }) => {
  await semaine();
  await poserDuRealise({ SQUAT: { feltRPE: '9', weightDone: '105', repsDone: '4' } });
  await ouvrirLaListe(page);
  await geste(() => seance(page, 'Lundi').getByRole('button', { name: 'Ajouter un exercice' }).last().click(),
    { '+ ligne B1/S1/Lundi/': { position: 3, felt_rpe: null } });

  // La copie reprend la consigne, jamais le réalisé.
  await deplier(page, 'Squat');
  await geste(() => page.locator('.more').getByRole('button', { name: 'Dupliquer' }).click(), {
    '+ ligne B1/S1/Lundi/SQUAT': { sets: '3', reps: '5', weight: '100', aimed_rpe: '8', felt_rpe: null, weight_done: null, reps_done: null, position: 1 },
    [L('DIPS')]: { position: [1, 2] }, [L('BENCH PRESS')]: { position: [2, 3] }, 'ligne B1/S1/Lundi/': { position: [3, 4] },
  });
});

test('supprimer une ligne réalisée se demande, ne prend qu’elle, et s’annule en entier', async ({ page }) => {
  await semaine();
  await poserDuRealise({ SQUAT: { feltRPE: '9', weightDone: '105', repsDone: '4' } });
  await ouvrirLaListe(page);
  await deplier(page, 'Squat');
  const supprimer = page.locator('.more').getByRole('button', { name: 'Supprimer' });
  await sansEcrire(async () => { await supprimer.click(); await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click(); });
  // Aller et retour : après l'annulation, le dossier est mot pour mot celui d'avant.
  await sansEcrire(async () => {
    await supprimer.click();
    await confirmer(page, 'Supprimer');
    await expect(ligne(page, 'Squat')).toHaveCount(0);
    await annuler(page);
    await expect(ligne(page, 'Squat')).toHaveCount(1);
  });
  await geste(async () => { await deplier(page, 'Squat'); await supprimer.click(); await confirmer(page, 'Supprimer'); },
    { '- ligne B1/S1/Lundi/SQUAT': {}, [L('DIPS')]: { position: [1, 0] }, [L('BENCH PRESS')]: { position: [2, 1] } });
});

test('les gestes de séance : ajouter, renommer, avancer, échauffement, supprimer', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  await geste(() => page.locator('.wk > button.b').click(), { '+ seance B1/S1/Nouvelle séance': { position: 2 } });
  const menu = (nom: string) => seance(page, nom).getByRole('button', { name: 'Actions de la séance' });
  await geste(async () => {
    await choisirAuMenu(page, menu('Nouvelle séance'), 'Renommer');
    await page.getByRole('dialog').getByLabel('Nom').fill('Jeudi');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  }, { 'seance B1/S1/Nouvelle séance': { name: ['Nouvelle séance', 'Jeudi'] } });
  await geste(() => choisirAuMenu(page, menu('Mardi'), 'Toute la séance en échauffement'), { [L('DEADLIFT', 'S1/Mardi')]: { kind: [null, 'warmup'] } });
  await geste(() => choisirAuMenu(page, menu('Mardi'), 'Avancer'), { 'seance B1/S1/Lundi': { position: [0, 1] }, 'seance B1/S1/Mardi': { position: [1, 0] } });
  await geste(async () => { await choisirAuMenu(page, menu('Mardi'), 'Supprimer la séance'); await confirmer(page, 'Supprimer'); }, {
    '- seance B1/S1/Mardi': {}, '- ligne B1/S1/Mardi/DEADLIFT': {}, 'seance B1/S1/Lundi': { position: [1, 0] }, 'seance B1/S1/Jeudi': { position: [2, 1] },
  });
});

test('« + » recopie la semaine avec sa progression, sans une trace du réalisé', async ({ page }) => {
  await poserUnMacro([{ ...LUNDI[0], increment: '2.5', incrementUnit: 'kg' }], { datesDeS1: S1_DATEE });
  daterLaSemaine1();
  await poserDuRealise({ SQUAT: { feltRPE: '9', feltRPEBySet: ['8', '9', '10'], weightDone: '105', repsDone: '4', restActual: '200', athleteFeedback: 'Dur' } });
  await ouvrirLaListe(page);
  // La progression part de ce qui a été soulevé (105), pas de ce qui était prévu.
  await geste(() => page.getByRole('button', { name: 'Ajouter une semaine' }).click(), {
    '+ semaine B1/S2': { start_date: '2026-09-14', end_date: '2026-09-20', hidden: false },
    '+ seance B1/S2/Lundi': { form_of_the_day: null },
    '+ ligne B1/S2/Lundi/SQUAT': { sets: '3', reps: '5', weight: '107.5', aimed_rpe: '8', rest: '180',
      felt_rpe: null, felt_rpe_by_set: null, weight_done: null, reps_done: null, rest_actual: null, athlete_feedback: null },
  });
  // Semaine 1, semaine 2 et le « + ».
  await expect(page.getByRole('group', { name: 'Semaines' }).getByRole('button')).toHaveCount(3);
});

test('masquer, renommer, dater et supprimer une semaine ne touchent que ses propres champs', async ({ page }) => {
  await poserUnMacro([LUNDI[0]], { datesDeS1: S1_DATEE });
  daterLaSemaine1();
  await poserDuRealise({ SQUAT: { feltRPE: '9' } });
  await ouvrirLaListe(page);
  const menu = page.getByRole('button', { name: 'Actions de la semaine' });
  await geste(() => choisirAuMenu(page, menu, "Masquer à l'athlète"), { 'semaine B1/S1': { hidden: [false, true] } });
  await geste(() => choisirAuMenu(page, menu, "Montrer à l'athlète"), { 'semaine B1/S1': { hidden: [true, false] } });
  await geste(async () => {
    await choisirAuMenu(page, menu, 'Renommer la semaine');
    await page.getByRole('dialog').getByLabel('Nom').fill('Décharge');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  }, { 'semaine B1/S1': { name: [null, 'Décharge'] } });

  await page.getByRole('button', { name: 'Ajouter une semaine' }).click();
  await expect(page.getByLabel('Fin de la semaine')).toHaveValue('2026-09-20', { timeout: 10_000 });
  await geste(async () => { await page.getByLabel('Fin de la semaine').fill('2026-09-21'); await page.getByLabel('Fin de la semaine').blur(); },
    { 'semaine B1/S2': { end_date: ['2026-09-20', '2026-09-21'] } });

  await sansEcrire(async () => {
    await choisirAuMenu(page, menu, 'Supprimer la semaine');
    await expect(page.getByRole('dialog')).toContainText('Tout son contenu part avec.');
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  });
  await geste(async () => { await choisirAuMenu(page, menu, 'Supprimer la semaine'); await confirmer(page, 'Supprimer'); },
    { '- semaine B1/S2': {}, '- seance B1/S2/Lundi': {}, '- ligne B1/S2/Lundi/SQUAT': {} });

  // Une semaine déjà faite le dit avant de partir.
  await choisirAuMenu(page, menu, 'Supprimer la semaine');
  await expect(page.getByRole('dialog')).toContainText('1 séance déjà réalisée partira avec.');
});

test('créer, renommer et supprimer un bloc laissent les autres intacts', async ({ page, garde }) => {
  // L'écran relit une dernière fois le bloc qu'il vient de supprimer.
  garde.tolerer(/^GET .*\/content → 404$/);
  await semaine();
  await poserDuRealise({ SQUAT: { feltRPE: '9' } });
  await ouvrirLaListe(page);
  const bloc = page.getByRole('button', { name: 'Bloc', exact: true });
  await geste(() => choisirAuMenu(page, bloc, 'Nouveau bloc'), { '+ bloc B2': { number: 2 } });
  await expect(bloc).toHaveText('Bloc 2');
  await geste(async () => {
    await choisirAuMenu(page, bloc, 'Renommer');
    await page.getByRole('dialog').getByLabel('Nom').fill('Pic');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  }, { 'bloc B2': { name: [null, 'Pic'] } });
  await geste(async () => { await choisirAuMenu(page, bloc, 'Supprimer'); await confirmer(page, 'Supprimer'); }, { '- bloc B2': {} });
  await expect(ligne(page, 'Squat')).toBeVisible();
});

test('une note se pose et se corrige depuis les colonnes', async ({ page }) => {
  await semaine();
  await ouvrir(page, COACH, '/training', { forme: 'colonnes' });
  const lundi = page.locator('.co4').first();
  const f = page.getByRole('dialog');
  await geste(async () => {
    await choisirAuMenu(page, lundi.getByRole('button', { name: 'Ajouter une note' }), 'Dips');
    await f.getByRole('textbox').fill('Coudes serrés');
    await f.getByRole('button', { name: 'Enregistrer' }).click();
  }, { [L('DIPS')]: { coach_note: [null, 'Coudes serrés'] } });
  await geste(async () => {
    await lundi.getByRole('button', { name: 'Modifier' }).click();
    await f.getByRole('textbox').fill('Coudes très serrés');
    await f.getByRole('button', { name: 'Enregistrer' }).click();
  }, { [L('DIPS')]: { coach_note: ['Coudes serrés', 'Coudes très serrés'] } });
});

test('les lignes du kiné se lisent chez le coach, et aucun de ses gestes ne les prend', async ({ page }) => {
  await poserUnMacro([LUNDI[0], { name: 'EXTERNAL ROTATION', sets: '3', reps: '15', kind: 'rehab' }, LUNDI[1]], { datesDeS1: S1_DATEE });
  await ouvrirLaListe(page);
  const kine = page.locator('.kin.lu');
  await expect(kine).toContainText('External rotation');
  await expect(kine.locator('input, select, textarea')).toHaveCount(0);
  await expect(page.getByLabel(/, External rotation$/)).toHaveCount(0);
  await seance(page, 'Lundi').getByRole('button', { name: 'Actions de la séance' }).click();
  await expect(page.locator('.pop').getByRole('button', { name: 'Renommer' })).toBeVisible();
  await expect(page.locator('.pop').getByRole('button', { name: 'Toute la séance en échauffement' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Les lignes du kiné restent en tête : celle-ci ne change que de rang.
  await geste(() => bouger(page, 'Dips', 'Monter'), { [L('SQUAT')]: { position: [0, 2] }, [L('DIPS')]: { position: [2, 1] }, [L('EXTERNAL ROTATION')]: { position: [1, 0] } });
});

test('ce que l’athlète note pendant que le coach écrit n’est pas effacé', async ({ page }) => {
  await semaine();
  await ouvrirLaListe(page);
  const id = await ligne(page, 'Squat').evaluate(() => null).then(async () => (await import('./aides')).arbre())
    .then(a => String(a.macros[0].blocks[0].weeks[0].sessions![0].exercises[0].id));
  // L'écran du coach date d'avant cette saisie : ce qu'il envoie ne porte que sa case.
  expect(await patchBrut(ATHLETE, `/exercises/${id}`, { feltRPE: '9', athleteFeedback: 'Dur' })).toBe(200);
  await geste(() => ecrireDans(page, 'Séries, Squat', '4'), { [L('SQUAT')]: { sets: ['3', '4'] } });
});

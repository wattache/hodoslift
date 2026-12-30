import { expect, type Locator, type Page } from '@playwright/test';

import { arbre, COACH, poserDuRealise, poserUneBase, poserUnMacro, S1_DATEE } from './aides';
import { choisirAuMenu, confirmer, defileAuDoigtEtALaMolette, geste, ouvrir, sansEcrire, test, tirerVersLeBas } from './beta-aides';

/** LA TRAME, dans la bêta : chaque réglage part seul, vers la trame. Une semaine déjà
 *  écrite ne bouge que par « Générer » ou « Reporter », après un oui. */

const SEMAINE = { s1StartDate: S1_DATEE.debut, s1EndDate: S1_DATEE.fin };
const PRINCIPE = { name: 'SQUAT', tier: 1, variant: [], sets: '3', reps: '5', repsUnit: 'count', weight: '100', increment: '2.5', incrementUnit: 'kg', aimedRPE: '7' };
const TRAME = {
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }, { day: 'J2', tiers: {} }, { day: 'J3', tiers: {} }],
  selectedPrincipaux: ['SQUAT'], weeksPlanned: 4, granularity: {}, ...SEMAINE,
  principles: [PRINCIPE],
  accessories: [{ name: 'DIPS', day: 'J1', variant: [], sets: '4', reps: '8', weight: '20' }, { name: 'PULL UP', day: 'J1', variant: [], sets: '3', reps: '6' }],
};
const P = 'principal B1/trame/SQUAT 1';
const A = (nom: string) => `renfo B1/trame/J1/${nom}`;

async function poser(base: Record<string, unknown> | null = TRAME, semaine: 'vide' | 'sans' = 'sans') {
  await poserUnMacro([], semaine === 'sans' ? { sansSemaine: true } : { datesDeS1: S1_DATEE });
  if (base) await poserUneBase((await arbre()).macros[0].blocks[0].id, base);
}
async function ouvrirLaTrame(page: Page) {
  await ouvrir(page, COACH, '/training');
  await montrerLaTrame(page);
}
const type = (page: Page) => page.getByRole('region', { name: 'Semaine type' });
async function montrerLaTrame(page: Page) {
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Trame' }).click();
  await expect(type(page)).toBeVisible({ timeout: 15_000 });
}
async function ecrireDans(ou: Page | Locator, label: string, v: string) {
  const c = ou.getByLabel(label, { exact: true });
  await c.fill(v);
  await c.blur();
}
/** La fiche d'une principale, ouverte depuis sa ligne. */
async function ouvrirLaFiche(page: Page, nom = 'Squat') {
  await page.locator('[data-l="p0"]').getByRole('button', { name: nom, exact: true }).click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading', { name: 'Progression' })).toBeVisible();
  return f;
}
const role = (page: Page, nom: RegExp) => page.locator('.pop').getByRole('button', { name: nom }).click();
const objectif = (f: Locator) => f.getByRole('switch', { name: /^Objectif du bloc/ });
const O = 'objectif B1/objectif/SQUAT';
/** Les objectifs du bloc, posés comme l'écran les pose. */
async function viserLeSquat(page: Page) {
  const f = await ouvrirLaFiche(page);
  await objectif(f).click();
  await expect.poll(async () => (await arbre()).macros[0].blocks[0].objectives.length, { timeout: 10_000 }).toBe(1);
  return f;
}

test('la répartition dit le départ et l’arrivée ; à l’étroit, l’arrivée reste', async ({ page }) => {
  // Cinq jours d'entraînement : assez pour que la place manque sur un petit écran.
  await poser({ ...TRAME, accessories: [], daySplit: ['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7'].map((day, k) => ({ day, tiers: k < 5 ? { SQUAT: 1 } : {} })) });
  await sansEcrire(async () => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await ouvrirLaTrame(page);
    const ligne = type(page).getByTitle('Modifier Squat, 3×5, 100 → 107,5 kg').first();
    const deborde = () => type(page).locator('.ba-gd').evaluate(e => e.scrollWidth - e.clientWidth);
    await expect(ligne).toHaveText('3×5100→107,5');
    expect(await deborde()).toBe(0);
    await page.setViewportSize({ width: 1180, height: 900 });
    await expect(ligne).toHaveText('3×5107,5');
    expect(await deborde()).toBe(0);
    await ligne.click();
    await expect(page.getByRole('dialog').getByLabel('Arrivée', { exact: true })).toHaveValue('107,5');
  });
});

test('trame vide : les jours ont la même largeur, et chaque case montre où poser un principal', async ({ page }) => {
  await poser({ ...TRAME, principles: [], accessories: [], selectedPrincipaux: ['SQUAT', 'DIPS'], daySplit: ['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7'].map(day => ({ day, tiers: {} })) });
  await page.setViewportSize({ width: 1600, height: 900 });
  await ouvrirLaTrame(page);
  const cases = type(page).locator('.ba-q.q0');
  await expect(cases).toHaveCount(14);
  // Le « + » se lit sans survol : la souris est ailleurs.
  await page.mouse.move(0, 0);
  for (const plus of await cases.locator('span').all()) expect(await plus.evaluate(e => Number(getComputedStyle(e).opacity))).toBe(1);
  const largeurs = (jours = '.ba-jh') => type(page).locator(jours).evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().width)));
  const memeLargeur = async (jours?: string) => { const L = await largeurs(jours); expect(Math.max(...L) - Math.min(...L), L.join(', ')).toBeLessThanOrEqual(1); };
  await memeLargeur();
  // Chaque « + » tombe au milieu de sa case, sous le nom de son jour.
  const milieux = (sel: string) => type(page).locator(sel).evaluateAll(l => l.map(e => {
    const texte = document.createRange(); texte.selectNodeContents(e);
    const r = (e.matches('span') ? e : texte).getBoundingClientRect(), bande = e.closest('.ba-b')!.getBoundingClientRect();
    return { x: r.x + r.width / 2, dy: r.y + r.height / 2 - bande.y - bande.height / 2 };
  }));
  const noms = await milieux('.ba-jh');
  for (const [i, m] of (await milieux('.ba-q.q0 span')).entries()) {
    expect(Math.abs(m.x - noms[i % 7].x), `case ${i}, de côté`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(m.dy), `case ${i}, de haut`).toBeLessThanOrEqual(1.5);
  }
  await sansEcrire(async () => {
    await page.getByRole('button', { name: 'Squat, Mardi : rien' }).click();
    await role(page, /Primaire.*nouvelle ligne/);
    await ecrireDans(page.getByRole('dialog'), 'Séries', '3');
    await ecrireDans(page.getByRole('dialog'), 'Répétitions', '5');
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Ajouter à la trame' }).click();
  await expect(type(page).getByTitle(/^Modifier Squat/)).toBeVisible();
  // Le jour rempli peut prendre un peu plus ; les six autres se partagent le reste, à égalité.
  await memeLargeur('.ba-jh.off');
  expect(await type(page).locator('.ba-gd').evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
});

test('ouvrir la trame, la lire et la quitter n’écrit rien', async ({ page }) => {
  await poser();
  await sansEcrire(async () => {
    await ouvrirLaTrame(page);
    await expect(page.getByRole('region', { name: 'J1' })).toContainText('Squat');
    await page.getByRole('button', { name: 'Par mouvement' }).click();
    await expect(page.getByRole('region', { name: 'Squat' }).getByLabel('Séries, Squat')).toHaveValue('3');
    await page.getByRole('button', { name: 'Par jour' }).click();
    await page.getByRole('button', { name: 'Semaine par semaine, Squat' }).click();
    const f = page.getByRole('dialog');
    await expect(f.getByLabel('Arrivée', { exact: true })).toHaveValue('107,5');
    await f.getByRole('button', { name: 'Règle de la semaine 3' }).click();
    await f.getByRole('button', { name: 'Terminé' }).click();
    await page.getByRole('button', { name: 'Squat, J3 : rien' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Liste' }).click();
  });
});

test('dates, durée du bloc et réglages d’un principal : chacun son champ', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  await geste(() => page.getByRole('button', { name: 'Une semaine de plus' }).click(), { 'bloc B1': { semaines_prevues: [4, 5] } });
  await geste(() => ecrireDans(page, 'Séries, Squat', '5'), { [P]: { sets: ['3', '5'] } });
  await geste(() => ecrireDans(page, 'Répétitions, Squat', '3'), { [P]: { reps: ['5', '3'] } });
  await geste(() => ecrireDans(page, 'Charge de la semaine 1, Squat', '102,5'), { [P]: { weight: ['100', '102.5'] } });
  await geste(() => ecrireDans(page, 'Ajout par semaine, Squat', '5'), { [P]: { increment: ['2.5', '5'] } });
  await geste(() => page.getByLabel('RPE visé, Squat').selectOption('8'), { [P]: { aimed_rpe: ['7', '8'] } });
  await geste(() => ecrireDans(page, 'Repos, Squat', '4:00'), { [P]: { rest: [null, '240'] } });
});

test('une case de la répartition, un jour de plus', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  const avant = [{ day: 'J1', tiers: { SQUAT: 1 } }, { day: 'J2', tiers: {} }, { day: 'J3', tiers: {} }];
  await geste(async () => { await page.getByRole('button', { name: 'Squat, J3 : rien' }).click(); await role(page, /Primaire.*comme J1/); },
    { 'bloc B1': { day_split: [avant, [...avant.slice(0, 2), { day: 'J3', tiers: { SQUAT: 1 } }]] } });
  // Le cycle s'allonge : la fin de la semaine 1 suit, et rien d'autre ne bouge.
  const case3 = [...avant.slice(0, 2), { day: 'J3', tiers: { SQUAT: 1 } }];
  const lendemain = new Date(Date.parse(`${S1_DATEE.fin}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  await geste(() => page.getByRole('button', { name: 'Un jour de plus' }).click(),
    { 'bloc B1': { day_split: [case3, [...case3, { day: 'J4', tiers: {} }]], s1_end_date: [S1_DATEE.fin, lendemain] } });
  await geste(() => page.getByRole('button', { name: 'Un jour de moins' }).click(),
    { 'bloc B1': { day_split: [[...case3, { day: 'J4', tiers: {} }], case3], s1_end_date: [lendemain, S1_DATEE.fin] } });
});

test('renforcement : ajouter, régler, supprimer', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  await geste(() => ecrireDans(page, 'Séries, Dips', '5'), { [A('DIPS')]: { sets: ['4', '5'] } });
  await geste(async () => {
    await page.getByRole('button', { name: 'Ajouter un exercice, J2' }).click();
    await page.getByPlaceholder('Chercher un exercice').fill('bench press');
    await page.locator('.pop').getByRole('button', { name: 'Bench press', exact: true }).click();
  }, { '+ renfo B1/trame/J2/BENCH PRESS': { day: 'J2', kind: null } });
  await geste(async () => { await choisirAuMenu(page, page.getByRole('button', { name: 'Actions sur Pull up' }), 'Supprimer'); await confirmer(page, 'Supprimer'); },
    { [`- ${A('PULL UP')}`]: {}, 'renfo B1/trame/J2/BENCH PRESS': { position: [2, 1] } });
});

test('une longue liste ouverte depuis une fenêtre défile à la molette et au doigt', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  await sansEcrire(async () => {
    await page.getByRole('button', { name: 'Dips', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Variantes' }).click();
    await defileAuDoigtEtALaMolette(page, page.getByPlaceholder(/Rechercher|Search/).locator('xpath=following-sibling::div'));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Principale', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Choisir le mouvement' }).click();
    await defileAuDoigtEtALaMolette(page, page.locator('.pop'));
  });
});

test('une principale neuve n’entre dans la trame qu’à « Ajouter », avec ses jours, sa progression et sa règle', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  const f = page.getByRole('dialog');
  await sansEcrire(async () => {
    await page.getByRole('button', { name: 'Principale', exact: true }).click();
    await f.getByRole('button', { name: 'Choisir le mouvement' }).click();
    await page.getByPlaceholder('Chercher un mouvement').fill('bench press');
    await page.locator('.pop').getByRole('button', { name: 'Bench press', exact: true }).click();
    await f.getByRole('button', { name: 'J2', exact: true }).click();
    // Un repos pas réglé n'est pas un repos « libre » écrit dans la case.
    await expect(f.getByLabel('Repos', { exact: true })).toHaveValue('');
    await ecrireDans(f, 'Séries', '4');
    await ecrireDans(f, 'Répétitions', '6');
    await ecrireDans(f, 'Ajout par semaine', '2,5');
    // Le but et l'ajout suffisent : le départ se déduit.
    await ecrireDans(f, 'Arrivée', '107,5');
    await expect(f.getByLabel('Départ', { exact: true })).toHaveValue('100');
    await f.getByRole('button', { name: 'Règle de la semaine 4' }).click();
    await ecrireDans(f, 'Séries de la semaine 4', '2');
  });
  await geste(() => f.getByRole('button', { name: 'Ajouter à la trame' }).click(), {
    '+ principal B1/trame/BENCH PRESS 1': { sets: '4', reps: '6', weight: '100', increment: '2.5', increment_unit: 'kg' },
    '+ regle B1/trame/BENCH PRESS 1 S4': { semaine: 4, series: 2, pourcentage: null },
    'bloc B1': {
      selected_principals: [['SQUAT'], ['SQUAT', 'BENCH PRESS']],
      day_split: [TRAME.daySplit, TRAME.daySplit.map(j => (j.day === 'J2' ? { ...j, tiers: { 'BENCH PRESS': 1 } } : j))],
    },
  });
  await sansEcrire(async () => {
    await page.getByRole('button', { name: 'Principale', exact: true }).click();
    await f.getByRole('button', { name: 'Annuler' }).click();
  });
});

test('l’arrivée déduit le départ, et l’objectif du bloc suit sa ligne', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  const f = await ouvrirLaFiche(page);
  await geste(() => objectif(f).click(), { [`+ ${O}`]: { exercise: 'SQUAT', sets: '3', reps: '5', weight_min: '107.5' } });
  await geste(() => ecrireDans(f, 'Arrivée', '120'), { [P]: { weight: ['100', '112.5'] }, [O]: { weight_min: ['107.5', '120'] } });
  await geste(() => ecrireDans(f, 'Répétitions', '4'), { [P]: { reps: ['5', '4'] }, [O]: { reps: ['5', '4'] } });
  await geste(() => objectif(f).click(), { [`- ${O}`]: {} });
});

test('un objectif passe la main au RPE, et revient avec les kilos', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  const f = await viserLeSquat(page);
  const unite = f.getByRole('group', { name: 'Ce qui monte' });
  await geste(() => unite.getByRole('button', { name: 'RPE', exact: true }).click(), { [P]: { increment_unit: ['kg', 'rpe'], increment: ['2.5', null] }, [`- ${O}`]: {} });
  await expect(objectif(f)).toBeDisabled();
  await geste(() => unite.getByRole('button', { name: 'kg', exact: true }).click(), { [P]: { increment_unit: ['rpe', 'kg'], increment: [null, '2.5'] }, [`+ ${O}`]: { weight_min: '107.5' } });
});

test('une semaine de plus garde le but et recule le départ ; supprimer la ligne emporte son objectif', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  const f = await viserLeSquat(page);
  await f.getByRole('button', { name: 'Terminé' }).click();
  await geste(() => page.getByRole('button', { name: 'Une semaine de plus' }).click(), { 'bloc B1': { semaines_prevues: [4, 5] }, [P]: { weight: ['100', '97.5'] } });
  const menu = page.getByRole('button', { name: 'Actions sur Squat' });
  await sansEcrire(async () => { await choisirAuMenu(page, menu, 'Supprimer'); await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await choisirAuMenu(page, menu, 'Supprimer'); await confirmer(page, 'Supprimer'); }, { [`- ${P}`]: {}, [`- ${O}`]: {} });
});

test('au téléphone : une ligne se règle dans sa feuille, et la fermer garde la dernière frappe', async ({ page }) => {
  await poser();
  await ouvrir(page, COACH, '/training', { telephone: true });
  await montrerLaTrame(page);
  const f = page.getByRole('dialog');
  await sansEcrire(async () => {
    await page.locator('[data-l="a0"]').click();
    await expect(f.getByRole('heading', { name: 'Dips' })).toBeVisible();
    await f.getByRole('button', { name: 'Fermer' }).click();
    await expect(f).toHaveCount(0);
  });
  await page.locator('[data-l="a0"]').click();
  await geste(async () => {
    await f.getByLabel('Séries, Dips').fill('5');
    await tirerVersLeBas(page);
  }, { [A('DIPS')]: { sets: ['4', '5'] } });
  await page.locator('[data-l="p0"]').click();
  await f.getByRole('button', { name: 'Préciser' }).click();
  const fiche = f.last();
  // Une dernière semaine allégée n'est pas l'arrivée : la ligne garde celle du pic.
  await fiche.getByRole('button', { name: 'Règle de la semaine 4' }).click();
  await geste(() => fiche.getByRole('radio', { name: /^% de S3/ }).click(), { '+ regle B1/trame/SQUAT 1 S4': { semaine: 4, series: null, pourcentage: 90 } });
  await expect(page.locator('[data-l="p0"]')).toContainText('100→105 kg');
  await geste(() => ecrireDans(fiche, 'Ajout par semaine', '5'), { [P]: { increment: ['2.5', '5'] } });
});

test('générer écrit la semaine 1 depuis la trame, une seule fois', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  await geste(() => page.getByRole('button', { name: 'Générer la semaine 1' }).click(), {
    '+ semaine B1/S1': { start_date: S1_DATEE.debut, end_date: S1_DATEE.fin },
    '+ seance B1/S1/J1': {},
    '+ ligne B1/S1/J1/SQUAT': { sets: '3', reps: '5', weight: '100', aimed_rpe: '7', felt_rpe: null },
    '+ ligne B1/S1/J1/DIPS': { sets: '4', reps: '8', weight: '20' },
    '+ ligne B1/S1/J1/PULL UP': { sets: '3', reps: '6' },
  });
});

test('une semaine entamée ne se réécrit pas depuis la trame', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  await page.getByRole('button', { name: 'Générer la semaine 1' }).click();
  await expect.poll(async () => (await arbre()).macros[0].blocks[0].weeks.length, { timeout: 10_000 }).toBe(1);
  await poserDuRealise({ SQUAT: { feltRPE: '9', weightDone: '105' } });
  await ouvrirLaTrame(page);
  await expect(page.getByText(/est déjà entraînée/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: /^Reporter/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Générer/ })).toBeDisabled();
  // La trame, elle, reste modifiable, et la semaine ne bouge pas.
  await geste(() => ecrireDans(page, 'Séries, Squat', '6'), { [P]: { sets: ['3', '6'] } });
});

test('reporter la trame demande un oui, et n’écrit que la case changée', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  await page.getByRole('button', { name: 'Générer la semaine 1' }).click();
  await expect.poll(async () => (await arbre()).macros[0].blocks[0].weeks.length, { timeout: 10_000 }).toBe(1);
  await ouvrirLaTrame(page);
  await geste(() => ecrireDans(page, 'Séries, Dips', '6'), { [A('DIPS')]: { sets: ['4', '6'] } });
  const reporter = page.getByRole('button', { name: 'Reporter sur la semaine 1' });
  await sansEcrire(async () => { await reporter.click(); await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await reporter.click(); await page.getByRole('dialog').getByRole('button').last().click(); },
    { 'ligne B1/S1/J1/DIPS': { sets: ['4', '6'] } });
});

test('partir de zéro n’écrit rien tant que rien n’est posé', async ({ page }) => {
  await poser(null);
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/training');
    await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Trame' }).click();
    await page.getByRole('button', { name: 'Partir de zéro' }).click();
    await expect(type(page)).toBeVisible();
    await expect(page.getByLabel('Début de la semaine 1')).toBeVisible();
  });
});

test('tant que la trame n’est pas lue, rien ne s’y touche : elle s’enregistre en entier', async ({ page, garde }) => {
  await poser();
  garde.tolerer(/\/content/);
  // Le vrai état d'un réseau lent, puis d'une lecture qui échoue.
  let laisser!: () => void;
  const attente = new Promise<void>(r => { laisser = r; });
  await page.route('**/blocks/*/content', async route => { await attente; await route.fulfill({ status: 500, json: { code: 'erreur', detail: 'x', status: 500 } }); });
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/training?base=1');
    await expect(page.getByText('Chargement…')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel('Début de la semaine 1')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Partir de zéro' })).toHaveCount(0);
    laisser();
    await expect(page.getByText('Trame illisible')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel('Début de la semaine 1')).toHaveCount(0);
  });
});

test('reprendre la trame du bloc précédent la recopie sans ses dates, et sans la vider', async ({ page }) => {
  await poser();
  const [macro] = (await arbre()).macros;
  await ouvrir(page, COACH, '/training');
  await choisirAuMenu(page, page.getByRole('button', { name: 'Bloc', exact: true }), 'Nouveau bloc');
  await expect.poll(async () => (await arbre()).macros[0].blocks.length).toBe(macro.blocks.length + 1);
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Trame' }).click();
  await geste(() => page.getByRole('button', { name: /^Reprendre celle de/ }).click(), {
    '+ principal B2/trame/SQUAT 1': { weight: '100', sets: PRINCIPE.sets },
    '+ renfo B2/trame/J1/DIPS': { sets: '4', reps: '8' },
    '+ renfo B2/trame/J1/PULL UP': { sets: '3', reps: '6' },
    // Aucune date : la semaine 1 du nouveau bloc n'est pas celle du précédent.
    'bloc B2': {
      day_split: [null, TRAME.daySplit.map(j => ({ ...j, label: null }))], selected_principals: [null, ['SQUAT']],
      granularity: [null, {}], semaines_prevues: [null, 4],
    },
  });
});

test('une semaine réglée à part n’écrit que sa règle, et la retirer ne laisse rien', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  const f = await ouvrirLaFiche(page);
  const regle = '+ regle B1/trame/SQUAT 1 S3';
  await f.getByRole('button', { name: 'Règle de la semaine 3' }).click();
  await geste(() => ecrireDans(f, 'Séries de la semaine 3', '2'), { [regle]: { semaine: 3, series: 2, pourcentage: null } });
  await geste(() => f.getByRole('radio', { name: /^% de S2/ }).click(), { [regle.slice(2)]: { pourcentage: [null, 90] } });
  await geste(() => ecrireDans(f, 'Pourcentage de la semaine 2', '80'), { [regle.slice(2)]: { pourcentage: [90, 80] } });
  await expect(f.locator('[data-semaine="3"]').first()).toContainText('82,5');
  await geste(() => f.getByRole('button', { name: 'Retirer la règle' }).click(), { '- regle B1/trame/SQUAT 1 S3': {} });
});

test('lier deux lignes du renforcement, puis délier', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  // Un groupe a un seul nombre de tours : le deuxième prend celui du premier, et retrouve le sien délié.
  const gid: unknown = expect.stringMatching(/^g\d+$/);
  await geste(() => choisirAuMenu(page, page.getByRole('button', { name: 'Actions sur Dips' }), 'Lier au suivant'),
    { [A('DIPS')]: { group_id: [null, gid], group_kind: [null, 'biset'] }, [A('PULL UP')]: { group_id: [null, gid], group_kind: [null, 'biset'], sets: ['3', '4'] } });
  await geste(() => page.getByRole('button', { name: 'Délier' }).click(),
    { [A('DIPS')]: { group_id: [gid, null], group_kind: ['biset', null] }, [A('PULL UP')]: { group_id: [gid, null], group_kind: ['biset', null], sets: ['4', '3'] } });
});

test('retirer un mouvement demande un oui, et laisse le renforcement', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  const menu = type(page).getByRole('button', { name: 'Squat', exact: true });
  await sansEcrire(async () => { await choisirAuMenu(page, menu, 'Retirer de la trame'); await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await choisirAuMenu(page, menu, 'Retirer de la trame'); await confirmer(page, 'Retirer'); }, {
    [`- ${P}`]: {}, 'bloc B1': { selected_principals: [['SQUAT'], []], day_split: [TRAME.daySplit, TRAME.daySplit.map(j => ({ ...j, tiers: {} }))] },
  });
});

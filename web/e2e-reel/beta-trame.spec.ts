import { expect, type Page } from '@playwright/test';

import { arbre, COACH, poserDuRealise, poserUneBase, poserUnMacro, S1_DATEE } from './aides';
import { choisirAuMenu, confirmer, geste, ouvrir, sansEcrire, test } from './beta-aides';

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
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Trame' }).click();
  await expect(page.getByRole('heading', { name: 'Trame', exact: true })).toBeVisible({ timeout: 15_000 });
}
async function ecrireDans(page: Page, label: string, v: string) {
  const c = page.getByLabel(label, { exact: true });
  await c.fill(v);
  await c.blur();
}

test('ouvrir la trame, la lire et la quitter n’écrit rien', async ({ page }) => {
  await poser();
  await sansEcrire(async () => {
    await ouvrirLaTrame(page);
    await expect(page.getByRole('heading', { name: 'La semaine 1 donnera' })).toBeVisible();
    await expect(page.locator('.tr-p .cols')).toContainText('Squat');
    await page.getByRole('button', { name: 'Semaine par semaine, Squat' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Fermer|Terminé/ }).last().click();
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
  await geste(() => page.getByRole('button', { name: 'Squat, J3 : rien' }).click(),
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

test('« Partir de l’objectif » déduit le départ, sans toucher à autre chose', async ({ page }) => {
  await poser();
  await ouvrirLaTrame(page);
  await page.getByRole('switch', { name: /Partir de l'objectif/ }).click();
  await expect(page.getByLabel('Objectif, Squat', { exact: true })).toHaveValue('107,5');
  await page.waitForTimeout(1500);
  await geste(() => ecrireDans(page, 'Objectif, Squat', '120'), { [P]: { weight: ['100', '112.5'] }, 'objectif B1/objectif/SQUAT': { weight_min: ['107.5', '120'] } });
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
    await ouvrirLaTrame(page);
    await page.getByRole('button', { name: 'Partir de zéro' }).click();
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
  await page.getByRole('button', { name: 'Semaine par semaine, Squat' }).click();
  await geste(async () => { const c = page.getByLabel('Séries de S3'); await c.fill('2'); await c.blur(); }, { '+ regle B1/trame/SQUAT 1 S3': { semaine: 3, series: 2, pourcentage: null } });
  await geste(() => page.getByRole('button', { name: /^Retirer (les exceptions|l’exception|tout)/i }).click(), { '- regle B1/trame/SQUAT 1 S3': {} });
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
  const menu = page.locator('.cyc').getByRole('button', { name: 'Squat', exact: true });
  await sansEcrire(async () => { await choisirAuMenu(page, menu, 'Retirer de la trame'); await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await choisirAuMenu(page, menu, 'Retirer de la trame'); await confirmer(page, 'Retirer'); }, {
    [`- ${P}`]: {}, 'bloc B1': { selected_principals: [['SQUAT'], []], day_split: [TRAME.daySplit, TRAME.daySplit.map(j => ({ ...j, tiers: {} }))] },
  });
});

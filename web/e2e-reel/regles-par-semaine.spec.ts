import { expect, test, type Page } from '@playwright/test';
import {
  arbre, BROKKR, COACH, jeton, modeCoach, nettoyer, patchBrut, poserUnMacro, poserUneBase, PROGRAMME, S1_DATEE,
  seConnecter,
} from './aides';

/** LES EXCEPTIONS PAR SEMAINE D'UN PRINCIPE (FRE-272), du geste du coach à la
 *  semaine générée.
 *
 *  Le cas du ticket : SQUAT 2×3 à 100, +5 kg par semaine. Le coach pose dans
 *  l'éditeur de trame 3 séries en S2 et une S4 à 70 % de S3. L'athlète fait 105
 *  en S3 au lieu des 110 prescrits.
 *
 *  Ce que la spec garde, et qu'aucune spec unitaire ne traverse :
 *
 *   1. LE GESTE ARRIVE EN BASE. Le panneau d'exception écrit la trame par la
 *      file hors ligne, et brokkr relit les règles.
 *   2. L'APPARIEMENT SURVIT AU CHANGEMENT DE SÉRIES. En S3, la ligne est un 3×3
 *      et la trame un 2×3 : la règle de S4 n'existe que dans la trame, donc S4
 *      ne s'allège que si la ligne retrouve sa trame malgré l'écart.
 *   3. LE POURCENTAGE PART DU FAIT, arrondi au disque de l'athlète : 70 % de 105
 *      = 73,5, soit 72,5 au pas de 2,5 (disque de 1,25 compté double à la barre).
 *      Depuis le prescrit, S4 vaudrait 77,5 — ce que l'éditeur annonce, puisqu'il
 *      ne connaît pas encore le réalisé.
 */
test.afterEach(nettoyer);

const TRAME = {
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }],
  selectedPrincipaux: ['SQUAT'],
  s1StartDate: S1_DATEE.debut, s1EndDate: S1_DATEE.fin,
  weeksPlanned: 4,
  principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '2', reps: '3', repsUnit: 'count',
                 weight: '100', increment: '5', incrementUnit: 'kg' }],
  accessories: [],
};

/** Séries et charge de la ligne SQUAT, semaine par semaine — lues dans la réponse de brokkr. */
async function semaines(): Promise<string[][]> {
  return (await arbre()).macros[0].blocks[0].weeks.map(w => {
    const l = w.sessions![0].exercises[0] as { sets?: string; weight?: string };
    return [l.sets ?? '', l.weight ?? ''];
  });
}

async function ajouterUneSemaine(page: Page, attendues: number): Promise<void> {
  await page.getByRole('button', { name: 'Semaine', exact: true }).click();
  await expect.poll(async () => (await semaines()).length, { timeout: 10_000 }).toBe(attendues);
}

test('le coach pose ses exceptions dans la trame, et S2 à S4 les suivent jusqu’au réalisé', async ({ page }) => {
  await poserUnMacro([], { sansSemaine: true, datesDeS1: S1_DATEE });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, TRAME);
  const genere = await fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}/generate-week`, {
    method: 'POST', headers: { Authorization: `Bearer ${await jeton()}` },
  });
  expect(genere.status).toBe(201);

  await seConnecter(page);
  await page.goto('/training');
  await modeCoach(page);
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();

  // ── 1. le geste : 3 séries en S2, S4 à 70 % de S3 ─────────────────────────
  await page.getByRole('button', { name: /^Options de / }).first().click();
  await page.locator('[data-progression]').first().click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('textbox', { name: /Séries de S2|Sets for W2/ }).fill('3');

  const s4 = fenetre.locator('[data-exception="4"]');
  await s4.getByRole('radio', { name: /% de S3|% of W3/ }).click();
  await s4.getByRole('textbox', { name: /% de S3|% of W3/ }).fill('70');

  // L'éditeur projette sur le PRESCRIT : il annonce 77,5 en S4.
  await expect(fenetre.locator('[data-charge]')).toHaveText(['100 kg', '105 kg', '110 kg', '77,5 kg']);
  await fenetre.screenshot({ path: 'test-results/regles-par-semaine.png' });
  await fenetre.getByRole('button', { name: /^Terminé$|^Done$/ }).click();

  await expect.poll(async () => (await arbre()).macros[0].blocks[0].base.principles[0].weekRules,
                    { timeout: 10_000, message: 'les exceptions ne sont pas arrivées en base' })
    .toEqual([{ week: 2, sets: 3, loadPercent: null }, { week: 4, sets: null, loadPercent: 70 }]);

  // ── 2. la génération, par le bouton du coach ──────────────────────────────
  await page.goto('/training');
  await modeCoach(page);
  await ajouterUneSemaine(page, 2);
  await ajouterUneSemaine(page, 3);

  // L'athlète fait 105 en S3, sous les 110 prescrits.
  const s3 = (await arbre()).macros[0].blocks[0].weeks[2].sessions![0].exercises[0];
  expect(await patchBrut(COACH, `/exercises/${String(s3.id)}`, { weightDone: '105' })).toBe(200);

  await ajouterUneSemaine(page, 4);

  // ── 3. ce que le ticket promet ────────────────────────────────────────────
  expect(await semaines()).toEqual([
    ['2', '100'],      // la trame
    ['3', '105'],      // 3 séries ET l'incrément
    ['3', '110'],      // les 3 séries tiennent, l'incrément continue
    ['3', '72.5'],     // 70 % du FAIT (105), au disque près — pas 115, pas 77,5
  ]);
});

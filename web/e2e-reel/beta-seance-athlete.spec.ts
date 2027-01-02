import { expect, type Page } from '@playwright/test';

import { ATHLETE, COACH, colonne, jourLocal, poserDuRealise, poserUnMacro } from './aides';
import { confirmer, geste, ouvrir, sansEcrire, test, tirerVersLeBas } from './beta-aides';

/** L'ATHLÈTE NOTE SA SÉANCE, dans la bêta : chaque toucher s'enregistre, et n'écrit
 *  que sur l'exercice ouvert. Aucun bouton « Enregistrer » : ce qui n'est pas écrit
 *  ici est perdu pour l'athlète sans qu'il le sache. */

const SQUAT = 'ligne B1/S1/Lundi/SQUAT';
const LIGNES = [
  { name: 'SQUAT', sets: '3', reps: '5', weight: '100', aimedRPE: '8', rest: '180' },
  { name: 'DIPS', sets: '3', reps: '8', weight: '20', aimedRPE: '7' },
];
const noter = (page: Page, rpe: string) => page.locator('.rpe').getByRole('button', { name: rpe, exact: true }).click();
const titre = (page: Page) => page.locator('.saisie h3').first();
async function auClavier(page: Page, bouton: string | RegExp, valeur: string) {
  await page.getByRole('button', { name: bouton }).click();
  const f = page.getByRole('dialog');
  await f.getByRole('textbox').fill(valeur);
  await f.getByRole('button', { name: 'Valider' }).click();
}
const parExercice = (page: Page) => page.getByRole('button', { name: "Tout l'exercice" }).click();
const parSerie = (page: Page) => page.getByRole('button', { name: 'Série par série' }).click();

test('ouvrir, changer d’exercice et de vue n’écrit rien', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await sansEcrire(async () => {
    await ouvrir(page, ATHLETE, '/training');
    await expect(titre(page)).toHaveText('Squat');
    await parSerie(page);
    await parExercice(page);
    await page.getByRole('button', { name: /Dips/ }).first().click();
    await expect(titre(page)).toHaveText('Dips');
    await page.getByRole('button', { name: /Historique/ }).click();
    await page.getByRole('button', { name: /^Tous/ }).click();
    await page.locator('.cols').getByRole('button', { name: /Squat/ }).click();
    await expect(titre(page)).toHaveText('Squat');
    await page.getByRole('button', { name: 'Modifier la charge' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  });
});

test('un RPE pour tout l’exercice s’écrit au toucher, se corrige, et s’efface en le retouchant', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await expect(titre(page)).toHaveText('Squat');
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'] } });
  await geste(() => noter(page, '9,5'), { [SQUAT]: { felt_rpe: ['8', '9.5'] } });
  await geste(() => auClavier(page, 'Modifier la charge', '102,5'), { [SQUAT]: { weight_done: [null, '102.5'] } });
  await geste(() => auClavier(page, 'Modifier les reps', '4'), { [SQUAT]: { reps_done: [null, '4'] } });
  await geste(() => noter(page, '9,5'), { [SQUAT]: { felt_rpe: ['9.5', null] } });
});

test('série par série : chaque RPE va à sa série, la charge changée aussi, et la moyenne suit', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await parSerie(page);
  await expect(page.getByText('Série 1 sur 3')).toBeVisible();
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });

  // La charge d'une série à venir s'écrit dès qu'on la change ; la série déjà notée garde, écrite, celle qu'on y lisait.
  await expect(page.getByText('Série 2 sur 3')).toBeVisible();
  await geste(() => auClavier(page, 'Modifier la charge', '105'),
    { [SQUAT]: { weight_done: [null, '102.5'], weight_done_by_set: [null, ['100', '105']] } });
  await geste(() => noter(page, '9'), { [SQUAT]: { felt_rpe: ['8', '8.5'], felt_rpe_by_set: [['8'], ['8', '9']] } });

  await expect(page.getByText('Série 3 sur 3')).toBeVisible();
  await expect(page.locator('.gb .kg')).toHaveText('105');
});

test('une série notée avant les autres, puis corrigée, n’en touche pas d’autre', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await parSerie(page);
  await page.locator('.sers').getByRole('button', { name: /Série 2/ }).click();
  await expect(page.getByText('Série 2 sur 3')).toBeVisible();
  await geste(() => noter(page, '7'), { [SQUAT]: { felt_rpe: [null, '7'], felt_rpe_by_set: [null, ['', '7']] } });
  await page.locator('.sers').getByRole('button', { name: /Série 2/ }).click();
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: ['7', '8'], felt_rpe_by_set: [['', '7'], ['', '8']] } });
});

test('la copie remplit les séries vides ; revenir à « tout l’exercice » efface le détail, après question', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await parSerie(page);
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await geste(() => page.getByRole('button', { name: /Copier la série 1/i }).click(),
    { [SQUAT]: { felt_rpe_by_set: [['8'], ['8', '8', '8']] } });
  await sansEcrire(async () => {
    await parExercice(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  });
  await geste(async () => { await parExercice(page); await confirmer(page, 'Effacer'); },
    { [SQUAT]: { felt_rpe: ['8', null], felt_rpe_by_set: [['8', '8', '8'], null] } });
});

test('la forme, la note, le repos pris', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  const forme = page.locator('.fo5');
  await geste(() => forme.getByRole('button', { name: '4' }).click(), { 'seance B1/S1/Lundi': { form_of_the_day: [null, 4] } });
  await geste(() => forme.getByRole('button', { name: '4' }).click(), { 'seance B1/S1/Lundi': { form_of_the_day: [4, null] } });
  const note = page.getByLabel('Ta note');
  await geste(async () => { await note.fill('Genou un peu raide'); await note.blur(); }, { [SQUAT]: { athlete_feedback: [null, 'Genou un peu raide'] } });
  await geste(() => auClavier(page, /Repos pris/, '200'), { [SQUAT]: { rest_actual: [null, '200'] } });
});

test('les tours d’un AMRAP se comptent, et ne descendent pas sous zéro', async ({ page }) => {
  const g = { sets: '1', reps: '10', groupId: 'g1', groupKind: 'amrap', clusterMode: '600' };
  await poserUnMacro([{ name: 'SQUAT', ...g }, { name: 'DIPS', ...g }]);
  await ouvrir(page, ATHLETE, '/training');
  const tous = (a: number | null, b: number | null) => ({ [SQUAT]: { tours_realises: [a, b] }, 'ligne B1/S1/Lundi/DIPS': { tours_realises: [a, b] } });
  await geste(() => page.getByRole('button', { name: 'Un tour de plus' }).click(), tous(null, 1));
  await geste(() => page.getByRole('button', { name: 'Un tour de moins' }).click(), tous(1, 0));
  await expect(page.getByRole('button', { name: 'Un tour de moins' })).toBeDisabled();
});

test('deux séries sur trois, faute de temps : l’exercice est fini, et une série notée ne se retire pas', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await parSerie(page);
  await geste(() => noter(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await geste(() => noter(page, '9'), { [SQUAT]: { felt_rpe: ['8', '8.5'], felt_rpe_by_set: [['8'], ['8', '9']] } });
  await expect(page.getByText('Série 3 sur 3')).toBeVisible();
  const moins = page.getByRole('button', { name: 'Une série de moins' });
  // MUTATION QUI ROUGIT : garder ouverte la série 3, choisie à la main, une fois retirée.
  await page.locator('.sers').getByRole('button', { name: /Série 3/ }).click();
  await geste(() => moins.click(), { [SQUAT]: { series_faites: [null, 2] } });
  await expect(page.getByText('Série 2 sur 2')).toBeVisible();
  await expect(moins).toBeDisabled();
  await expect(page.getByText('1 sur 2 faits')).toBeVisible();
  // Revenir au nombre prévu, c'est ne rien dire.
  await geste(() => page.getByRole('button', { name: 'Une série de plus' }).click(), { [SQUAT]: { series_faites: [2, null] } });
});

test('une saisie en cours part quand même si l’onglet se cache ou se recharge', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  const note = page.getByLabel('Ta note');
  await geste(async () => {
    await note.fill('Écrite sans quitter le champ');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }, { [SQUAT]: { athlete_feedback: [null, 'Écrite sans quitter le champ'] } });
});

test('sans réseau, la saisie attend sur l’appareil et part au retour', async ({ page, context }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training');
  await expect(titre(page)).toHaveText('Squat');
  await context.setOffline(true);
  await sansEcrire(() => noter(page, '8'));
  await expect(page.locator('.rpe').getByRole('button', { name: '8', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await geste(() => context.setOffline(false), { [SQUAT]: { felt_rpe: [null, '8'] } });
});

/* ── Au téléphone : l'exercice s'ouvre dans une feuille ── */

const DIPS = 'ligne B1/S1/Lundi/DIPS';
const ligneDe = (page: Page, nom: RegExp) => page.locator('.se-l').filter({ hasText: nom });
const feuille = (page: Page) => page.getByRole('dialog');
const parSerieAuTel = (page: Page) => page.getByRole('button', { name: 'Par série', exact: true }).click();
/** Le RPE est une liste : celle de la série dite, sinon de la série à noter. */
const noterAuTel = (page: Page, rpe: string, serie?: number) =>
  (serie ? page.getByLabel(`RPE, série ${serie}`, { exact: true }) : feuille(page).locator('.cour select')).selectOption({ label: rpe });
async function ecrireAuTel(page: Page, label: string, valeur: string) {
  await page.getByLabel(label, { exact: true }).fill(valeur);
  await page.getByLabel(label, { exact: true }).blur();
}

test('au téléphone : la séance entière se lit d’abord, et tout se note dans la feuille de l’exercice', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await sansEcrire(async () => {
    await ouvrir(page, ATHLETE, '/training', { telephone: true });
    for (const t of ['100 kg', '3 × 5', '3:00', 'RPE 8', 'visé']) await expect(ligneDe(page, /Squat/)).toContainText(t);
    for (const t of ['20 kg', '3 × 8', 'RPE 7']) await expect(ligneDe(page, /Dips/)).toContainText(t);
    await expect(ligneDe(page, /Squat/)).toHaveAttribute('aria-current', 'true');
    await expect(feuille(page)).toHaveCount(0);
    await ligneDe(page, /Squat/).click();
    await expect(feuille(page).getByRole('heading', { name: 'Squat' })).toBeVisible();
    await parSerieAuTel(page);
  });
  // Une charge ou des reps changées s'écrivent aussitôt, sans faire une série faite.
  await geste(() => ecrireAuTel(page, 'Charge, série 1', '102,5'), { [SQUAT]: { weight_done: [null, '102.5'], weight_done_by_set: [null, ['102.5']] } });
  await geste(() => ecrireAuTel(page, 'Répétitions, série 1', '4'), { [SQUAT]: { reps_done: [null, '4'], reps_done_by_set: [null, ['4']] } });
  await expect(page.getByText('0 sur 2 faits')).toBeVisible();
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await expect(feuille(page).getByRole('timer', { name: 'Repos' })).toBeVisible();
  await expect(page.getByLabel('Charge, série 2')).toHaveValue('102,5');
  // Une série notée se corrige dans sa case, et ne touche qu'elle.
  await geste(() => ecrireAuTel(page, 'Charge, série 1', '100'), { [SQUAT]: { weight_done: ['102.5', '100'], weight_done_by_set: [['102.5'], ['100']] } });
  await geste(() => noterAuTel(page, '9', 1), { [SQUAT]: { felt_rpe: ['8', '9'], felt_rpe_by_set: [['8'], ['9']] } });
  // La série suivante s'écrit avec ce qu'on y lisait : une liste par série n'a pas de trou en face d'une série notée.
  await geste(() => noterAuTel(page, '8', 2), { [SQUAT]: {
    felt_rpe: ['9', '8.5'], felt_rpe_by_set: [['9'], ['9', '8']], weight_done_by_set: [['100'], ['100', '100']],
    reps_done: ['4', '4.5'], reps_done_by_set: [['4'], ['4', '5']],
  } });
  await sansEcrire(async () => {
    await page.getByRole('button', { name: 'Historique' }).click();
    await expect(feuille(page).getByText('Sur ce bloc')).toBeVisible();
    await page.getByRole('button', { name: 'Revenir à la saisie' }).click();
    await feuille(page).getByRole('button', { name: 'Fermer' }).click();
    // La feuille partie, le repos reste sur la page.
    await expect(feuille(page)).toHaveCount(0);
    await expect(page.locator('.brepos')).toBeVisible();
    await expect(ligneDe(page, /Squat/)).toContainText('2 sur 3');
  });
});

test('au téléphone : « Suivant » enchaîne sans refermer, et la dernière mène au bilan', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await geste(() => noterAuTel(page, '9'), { [SQUAT]: { felt_rpe: [null, '9'] } });
  await sansEcrire(() => feuille(page).getByRole('button', { name: /^Suivant\s*Dips, 20 kg/ }).click());
  await expect(feuille(page).getByRole('heading', { name: 'Dips' })).toBeVisible();
  await geste(() => noterAuTel(page, '7'), { [DIPS]: { felt_rpe: [null, '7'] } });
  await sansEcrire(() => feuille(page).getByRole('button', { name: 'Voir le bilan' }).click());
  await expect(feuille(page)).toHaveCount(0);
  await expect(page.getByText('2 sur 2 faits')).toBeVisible();
  await expect(ligneDe(page, /Squat/)).toContainText('visé 8, +1');
});

test('au téléphone : tirer la feuille vers le bas la ferme et garde la charge en cours de frappe', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await geste(async () => {
    await page.getByLabel('Charge', { exact: true }).fill('110');
    await tirerVersLeBas(page);
  }, { [SQUAT]: { weight_done: [null, '110'] } });
});

test('au téléphone : une gêne se signale depuis la feuille, sur la ligne ouverte', async ({ page, garde }) => {
  const vider = "DELETE FROM douleurs WHERE athlete_id = (SELECT id FROM athletes WHERE legacy_id = 'e2e-athlete')";
  colonne(vider); garde.apres(() => colonne(vider));
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await feuille(page).getByRole('button', { name: 'Gêne' }).click();
  const zone = feuille(page).getByRole('button', { name: /^Pectoraux droite/ }).first();
  await zone.focus();
  await sansEcrire(() => page.keyboard.press('Enter'));
  await geste(async () => {
    await feuille(page).getByPlaceholder('Mon épaule, la tendinite…').fill('Petit pec');
    await feuille(page).getByRole('button', { name: /Suivre cette douleur/ }).click();
  }, {
    '+ douleur douleur/Petit pec': { nom: 'Petit pec', fin: null },
    '+ zone zone chest:droite': {},
    [`+ releve relevé du ${jourLocal()}`]: { intensite: 3, entrainement: true },
  });
  // La feuille revient à la saisie, et la touche dit ce qui a été noté sur cette ligne.
  await expect(feuille(page).getByRole('button', { name: /Gêne.*3 sur 10/ })).toBeVisible();
  await expect(page.getByLabel('Charge', { exact: true })).toHaveValue('100');
});

test('au téléphone : une rep de moins sur la dernière série laisse aux autres ce qui était prévu', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await parSerieAuTel(page);
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe_by_set: [['8'], ['8', '8']] } });
  await geste(() => ecrireAuTel(page, 'Répétitions, série 3', '4'), { [SQUAT]: { reps_done: [null, '4.7'], reps_done_by_set: [null, ['5', '5', '4']] } });
  await geste(() => noterAuTel(page, '9'), { [SQUAT]: { felt_rpe: ['8', '8.5'], felt_rpe_by_set: [['8', '8'], ['8', '8', '9']] } });
});

test('au téléphone : détailler une série d’un exercice noté en entier garde aux autres ce qui valait pour tous', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await poserDuRealise({ SQUAT: { feltRPE: '8', weightDone: '105' } });
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await sansEcrire(() => parSerieAuTel(page));
  await geste(() => noterAuTel(page, '9', 3), { [SQUAT]: { felt_rpe: ['8', '8.5'], felt_rpe_by_set: [null, ['8', '8', '9']] } });
  await geste(() => ecrireAuTel(page, 'Charge, série 3', '111'), { [SQUAT]: { weight_done: ['105', '107'], weight_done_by_set: [null, ['105', '105', '111']] } });
});

test('au téléphone : recharger juste après avoir noté relit les notes, et la suivante n’en efface aucune', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await parSerieAuTel(page);
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe_by_set: [['8'], ['8', '8']] } });
  await sansEcrire(async () => {
    await page.reload();
    await expect(ligneDe(page, /Squat/)).toContainText('2 sur 3');
    await ligneDe(page, /Squat/).click();
  });
  await geste(() => noterAuTel(page, '9'), { [SQUAT]: { felt_rpe: ['8', '8.5'], felt_rpe_by_set: [['8', '8'], ['8', '8', '9']] } });
});

test('au téléphone : un seul RPE pour l’exercice, sa charge, son repos et sa note', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'] } });
  await geste(() => ecrireAuTel(page, 'Charge', '105'), { [SQUAT]: { weight_done: [null, '105'] } });
  await geste(() => auClavier(page, /Repos pris/, '200'), { [SQUAT]: { rest_actual: [null, '200'] } });
  await expect(page.getByRole('button', { name: 'Repos pris : 3:20' })).toBeVisible();
  await geste(async () => {
    await page.getByRole('button', { name: 'Note', exact: true }).click();
    await page.getByRole('textbox', { name: 'Ta note' }).fill('Lourd');
    await page.getByRole('button', { name: 'OK' }).click();
  }, { [SQUAT]: { athlete_feedback: [null, 'Lourd'] } });
});

test('au téléphone : un seul RPE pour deux séries sur trois, et le coach le lit', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await geste(() => page.getByRole('button', { name: 'Une série de moins' }).click(), { [SQUAT]: { series_faites: [null, 2] } });
  await expect(feuille(page).getByText('Séries faites sur 3')).toBeVisible();
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'] } });
  await expect(page.getByText('1 sur 2 faits')).toBeVisible();
  await sansEcrire(async () => {
    await parSerieAuTel(page);
    await expect(page.getByLabel('RPE, série 2', { exact: true })).toBeVisible();
    await expect(page.getByLabel('RPE, série 3', { exact: true })).toHaveCount(0);
  });
});

for (const telephone of [true, false]) {
  test(`${telephone ? 'au téléphone' : 'sur ordinateur'} : des reps écrites sans ressenti ne font pas une série faite, et s’annulent`, async ({ page }) => {
    const seule = { sets: '1', reps: '5', weight: '125' };
    const note = (rpe: string) => (telephone ? noterAuTel(page, rpe) : noter(page, rpe));
    await poserUnMacro([{ name: 'SQUAT', ...seule }, { name: 'DIPS', ...seule }]);
    await poserDuRealise({ SQUAT: { repsDoneBySet: ['5'] } });
    await ouvrir(page, ATHLETE, '/training', { telephone });
    if (!telephone) await page.getByRole('button', { name: /Squat/ }).first().click();
    else await ligneDe(page, /Squat/).click();
    await expect(page.getByText('0 sur 2 faits')).toBeVisible();
    await geste(() => (telephone ? ecrireAuTel(page, 'Répétitions, série 1', '') : auClavier(page, 'Modifier les reps', '')),
      { [SQUAT]: { reps_done: ['5', null], reps_done_by_set: [['5'], null] } });
    if (telephone) await expect(page.getByLabel('Répétitions, série 1')).toHaveValue('5');
    await geste(() => note('8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
    await expect(page.getByText('1 sur 2 faits')).toBeVisible();
    // Retoucher la note l'efface, ou choisir « – » dans la liste : la série redevient à faire.
    await geste(() => note(telephone ? '–' : '8'), { [SQUAT]: { felt_rpe: ['8', null], felt_rpe_by_set: [['8'], null] } });
    await expect(page.getByText('0 sur 2 faits')).toBeVisible();
  });
}

test('au téléphone : dans un biset, noter l’un ouvre l’autre, chacun sur sa ligne', async ({ page }) => {
  const g = { groupId: 'g1', groupKind: 'biset', rest: '120' };
  await poserUnMacro(LIGNES.map(l => ({ ...l, ...g })));
  await ouvrir(page, ATHLETE, '/training', { telephone: true });
  await ligneDe(page, /Squat/).click();
  await sansEcrire(() => parSerieAuTel(page));
  await geste(() => noterAuTel(page, '8'), { [SQUAT]: { felt_rpe: [null, '8'], felt_rpe_by_set: [null, ['8']] } });
  await expect(feuille(page).getByRole('heading', { name: 'Dips' })).toBeVisible();
  await expect(page.locator('.brepos')).toHaveCount(0);
  await geste(() => noterAuTel(page, '7'), { [DIPS]: { felt_rpe: [null, '7'], felt_rpe_by_set: [null, ['7']] } });
  await expect(feuille(page).getByRole('heading', { name: 'Squat' })).toBeVisible();
  await expect(page.locator('.brepos')).toBeVisible();
});

test('une séance dont chaque exercice porte un ressenti compte dans la semaine, même notée en partie', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await poserDuRealise({ SQUAT: { feltRPEBySet: ['8', '', '9'] }, DIPS: { feltRPE: '7' } });
  await sansEcrire(async () => {
    await ouvrir(page, ATHLETE, '/training');
    await expect(page.locator('.kp')).toContainText('1 sur 1 séances');
  });
});

test('le coach qui regarde en « vue athlète » n’a rien à toucher', async ({ page }) => {
  await poserUnMacro(LIGNES);
  await sansEcrire(async () => {
    await ouvrir(page, COACH, '/training');
    await page.getByRole('button', { name: 'Changer de vue' }).click();
    await page.getByRole('button', { name: 'Vue athlète' }).click();
    await expect(page.locator('.saisie').getByText('Squat')).toBeVisible();
    await expect(page.locator('.rpe')).toHaveCount(0);
    await expect(page.getByLabel('Ta note')).toHaveCount(0);
    await expect(page.locator('.fo5')).toHaveCount(0);
    // Au téléphone, sa feuille se lit de même.
    await page.setViewportSize({ width: 390, height: 844 });
    await ligneDe(page, /Squat/).click();
    await expect(feuille(page).getByRole('heading', { name: 'Squat' })).toBeVisible();
    await expect(feuille(page).locator('input, select, textarea')).toHaveCount(0);
    await expect(feuille(page).getByRole('button', { name: /Note|Gêne|Suivant/ })).toHaveCount(0);
  });
});

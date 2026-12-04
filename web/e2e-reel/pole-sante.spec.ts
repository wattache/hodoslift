import { expect, test, type Page } from '@playwright/test';
import { ATHLETE, BROKKR, KINE, arbre, colonne, jeton, jourLocal, nettoyer, patchBrut, poserUnMacro, seConnecter } from './aides';

/** LE PÔLE SANTÉ, DE L'ÉCRAN À LA COLONNE.
 *
 *  Ce que la maquette ne peut pas dire — ses écritures ne persistent pas, et
 *  elle n'écrit pas les douleurs du tout :
 *    1. ranger un suivi pose une date et NE RETIRE RIEN (`kine_uid` reste) ;
 *    2. « 1/3 » se compte au serveur, sur les lignes kiné vraiment notées ;
 *    3. l'athlète sans kiné attitré qui signale choisit dans une LISTE, et le
 *       choisi devient son kiné — par les deux gestes qui notent une douleur ;
 *    4. dans une structure sans kiné, la liste montre le coach, qui le devient.
 *
 *  Vues rouges, la faute fabriquée dans une copie du front : l'interrupteur qui
 *  envoie l'état actuel, le compte de séances tu, la question jamais posée, la
 *  note du jour sur la carte qui ne la pose pas, le coach présenté en kiné.
 */

const FICHE = "legacy_id = 'e2e-athlete'";
const fiche = (expression: string) =>
  colonne(`SELECT coalesce((${expression})::text, '') FROM athletes WHERE ${FICHE}`);

/** Le décor de `seeds/e2e.sql`, rendu tel quel — la fiche d'abord : un coach ne
 *  quitte pas une structure où il lui reste une fiche. */
function remettreLeDecor() {
  colonne(`UPDATE athletes SET structure = 'french-forge', kine_uid = 'e2e-kine', suivi_kine_termine_le = NULL
            WHERE ${FICHE};
           DELETE FROM kines_de_structure WHERE uid = 'e2e-coach';
           DELETE FROM kines WHERE uid = 'e2e-coach';
           DELETE FROM coachs_de_structure WHERE uid = 'e2e-coach' AND structure = 'scappulift';
           DELETE FROM douleurs WHERE athlete_id = (SELECT id FROM athletes WHERE ${FICHE})`);
}

test.beforeEach(remettreLeDecor);
test.afterEach(async () => { await nettoyer(); remettreLeDecor(); });

const onglet = (page: Page, nom: RegExp) => page.getByRole('tab', { name: nom });
const EN_COURS = /Suivis en cours/;
const TERMINES = /Suivis terminés/;
const patient = (page: Page) =>
  page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: 'Athlète E2E' });

async function ouvrirLePole(page: Page) {
  await seConnecter(page, KINE);
  await page.goto('/signalements');
  await onglet(page, EN_COURS).click();
}

test('le kiné range un suivi : le patient change d’onglet, et reste son patient', async ({ page }) => {
  await ouvrirLePole(page);
  await expect(patient(page)).toBeVisible({ timeout: 10_000 });

  await patient(page).getByRole('switch').click();
  await expect(patient(page)).toHaveCount(0);
  await expect.poll(() => fiche('suivi_kine_termine_le IS NOT NULL')).toBe('true');
  // ⚠️ RANGÉ, PAS RETIRÉ : le lien tient, et ce qu'il ouvre aussi.
  expect(fiche('kine_uid')).toBe('e2e-kine');
  const douleurs = await fetch(`${BROKKR}/athletes/e2e-athlete/douleurs`, {
    headers: { Authorization: `Bearer ${await jeton(KINE)}` },
  });
  expect(douleurs.status).toBe(200);

  await onglet(page, TERMINES).click();
  await expect(patient(page)).toContainText('Suivi terminé le');

  // L'interrupteur le REPREND.
  await patient(page).getByRole('switch').click();
  await expect(patient(page)).toHaveCount(0);
  await expect.poll(() => fiche('suivi_kine_termine_le IS NULL')).toBe('true');
});

test('« 1/3 » : une séance kiné ne compte que si TOUS ses exercices kiné sont faits', async ({ page }) => {
  const seance = (nom: string) => ({ name: nom, exercises: [
    { name: 'SQUAT', sets: '5', reps: '3', weight: '100' },
    { name: 'CURL BICEPS', kind: 'rehab', sets: '3', reps: '12' },
    { name: 'LEG CURL', kind: 'rehab', sets: '3', reps: '12' },
  ] });
  await poserUnMacro([], { sessions: [seance('Lundi'), seance('Mercredi'), seance('Vendredi')] });

  const seances = (await arbre()).macros[0].blocks[0].weeks[0].sessions!;
  const noter = async (jour: string, exercice: string) => {
    const ligne = seances.find(s => s.name === jour)!.exercises.find(e => e.name === exercice)!;
    expect(await patchBrut(ATHLETE, `/exercises/${String(ligne.id)}`, { feltRPE: '7' })).toBe(200);
  };
  // Lundi : les deux exercices kiné. Mercredi : un sur deux. Vendredi : le squat seul.
  await noter('Lundi', 'CURL BICEPS');
  await noter('Lundi', 'LEG CURL');
  await noter('Mercredi', 'CURL BICEPS');
  await noter('Vendredi', 'SQUAT');

  await ouvrirLePole(page);
  // ⚠️ LE TEXTE VISIBLE, PAS `toContainText` : la ligne porte aussi le libellé
  // du téléphone (« kiné 1/3 »), masqué à cette largeur — il garderait la spec
  // verte avec une colonne fausse.
  await expect(patient(page).getByText('1/3', { exact: true })).toBeVisible({ timeout: 10_000 });
});

/** L'écran des douleurs de l'athlète, prêt à recevoir un geste. */
async function ouvrirSesDouleurs(page: Page) {
  await seConnecter(page, ATHLETE);
  await page.goto('/kine?vue=douleurs');
  await expect(page.locator('svg[role="group"]').first()).toBeVisible({ timeout: 15_000 });
}

/** Déclare une douleur depuis la figure, par l'écran. */
async function declarerParLaFigure(page: Page, nom: string) {
  await page.locator('svg[role="group"]').getByRole('button', { name: 'Pectoraux droite', exact: true }).first().click();
  await page.getByLabel(/appeler cette douleur/i).fill(nom);
  await page.getByRole('button', { name: /Suivre cette douleur/ }).click();
}

const feuille = (page: Page) => page.locator('[data-choix-du-kine]');

test('sans kiné attitré, l’athlète qui signale choisit dans la liste — et le choisi devient son kiné', async ({ page }, info) => {
  colonne(`UPDATE athletes SET kine_uid = NULL WHERE ${FICHE}`);
  await ouvrirSesDouleurs(page);

  await declarerParLaFigure(page, 'Mon pec');
  // La douleur est écrite AVANT la question : elle n'attend pas le choix.
  await expect(feuille(page)).toBeVisible({ timeout: 10_000 });
  expect(colonne(`SELECT count(*) FROM douleurs d JOIN athletes a ON a.id = d.athlete_id WHERE a.${FICHE}`)).toBe('1');
  expect(fiche('kine_uid')).toBe('');

  // Une LISTE : les kinés de SA structure, celui du harnais parmi eux.
  const kine = feuille(page).getByRole('radio', { name: /Kiné E2E/ });
  await expect(kine).toBeVisible();
  await expect(kine).toContainText('Kiné');
  await page.screenshot({ path: info.outputPath('a-qui-signaler.png') });

  await kine.click();
  await feuille(page).getByRole('button', { name: 'Signaler à Kiné E2E' }).click();
  await expect(feuille(page)).toHaveCount(0);
  await expect.poll(() => fiche('kine_uid')).toBe('e2e-kine');

  // Et la question ne revient plus : il a un kiné.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Mon pec' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /Noter aujourd'hui|Corriger la note/ }).first().click();
  await page.getByRole('button', { name: /^(Enregistrer|Corriger la note)$/ }).click();
  await expect.poll(() => colonne(
    `SELECT count(*) FROM douleur_logs l JOIN douleurs d ON d.id = l.douleur_id
       JOIN athletes a ON a.id = d.athlete_id WHERE a.${FICHE}`)).toBe('1');
  await expect(feuille(page)).toHaveCount(0);
});

test('la note du jour sur la carte pose la même question, et « Pas maintenant » n’écrit rien', async ({ page }) => {
  // Une douleur déjà suivie, déclarée HIER par l'API : il reste à la noter.
  const hier = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return jourLocal(d); })();
  const entete = { Authorization: `Bearer ${await jeton(ATHLETE)}`, 'Content-Type': 'application/json' };
  const cree = await fetch(`${BROKKR}/athletes/e2e-athlete/douleurs`, {
    method: 'POST', headers: entete, body: JSON.stringify({ nom: 'Mon genou', zones: ['knees:droite'], debut: hier }),
  });
  expect(cree.status).toBe(201);
  colonne(`UPDATE athletes SET kine_uid = NULL WHERE ${FICHE}`);

  await ouvrirSesDouleurs(page);
  await expect(page.getByRole('heading', { name: 'Mon genou' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /Noter aujourd'hui/ }).first().click();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();

  await expect(feuille(page)).toBeVisible({ timeout: 10_000 });
  await feuille(page).getByRole('button', { name: 'Pas maintenant' }).click();
  await expect(feuille(page)).toHaveCount(0);
  // La note est écrite, le kiné ne l'est pas.
  expect(colonne(
    `SELECT count(*) FROM douleur_logs l JOIN douleurs d ON d.id = l.douleur_id
       JOIN athletes a ON a.id = d.athlete_id WHERE a.${FICHE}`)).toBe('1');
  expect(fiche('kine_uid')).toBe('');
});

test('dans une structure sans kiné, la liste montre le coach — qui devient kiné', async ({ page }, info) => {
  // `scappulift` n'a aucun kiné dans le bac à sable : la fiche y passe, son
  // coach avec elle.
  expect(colonne(`SELECT count(*) FROM kines_de_structure WHERE structure = 'scappulift'`)).toBe('0');
  colonne(`INSERT INTO coachs_de_structure (uid, structure) VALUES ('e2e-coach', 'scappulift') ON CONFLICT DO NOTHING;
           UPDATE athletes SET structure = 'scappulift', kine_uid = NULL WHERE ${FICHE}`);
  await ouvrirSesDouleurs(page);

  await declarerParLaFigure(page, 'Mon pec');
  await expect(feuille(page)).toBeVisible({ timeout: 10_000 });
  // Toujours une liste, ici d'un seul nom : son coach, dit comme tel.
  const choix = feuille(page).getByRole('radio');
  await expect(choix).toHaveCount(1);
  await expect(choix).toContainText('Coach E2E');
  await expect(choix).toContainText('Ton coach');
  await expect(feuille(page)).toContainText('Coach E2E devient aussi ton kiné');
  await page.screenshot({ path: info.outputPath('a-qui-signaler-coach.png') });

  await feuille(page).getByRole('button', { name: 'Signaler à Coach E2E' }).click();
  await expect(feuille(page)).toHaveCount(0);
  await expect.poll(() => fiche('kine_uid')).toBe('e2e-coach');
  // Le rôle est posé dans CETTE structure, pas ailleurs.
  expect(colonne(`SELECT string_agg(structure, ',') FROM kines_de_structure WHERE uid = 'e2e-coach'`)).toBe('scappulift');
});

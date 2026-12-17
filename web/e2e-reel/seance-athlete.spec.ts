import { expect, test, type Page } from '@playwright/test';
import {
  ATHLETE, BROKKR, COACH, PROGRAMME, S1_DATEE, arbre, colonne, jeton, jourLocal, nettoyer, patchBrut, poserUnMacro,
  seConnecter,
} from './aides';

/** LE NOUVEL ÉCRAN DE SÉANCE DE L'ATHLÈTE, AU TÉLÉPHONE (bêta, maquettes du 15
 *  et du 16/12). Un scénario par geste de l'écran, contre la vraie pile : ce que
 *  l'athlète touche doit ARRIVER en base — le dev-mock n'écrit rien, et n'écrit
 *  pas du tout les douleurs.
 *
 *  ⚠️ LA BÊTA SE POSE EN COLONNE, PAR PERSONNE. `users.preferences.nouvelleSeance`
 *  est la seule porte : le premier scénario l'ouvre par l'interrupteur du profil,
 *  les autres la posent directement, et chacun la referme.
 *
 *  ÉPROUVÉE fautes à l'appui, une par scénario : la porte branchée sur le rôle,
 *  un RPE, une série, un mot ou la forme qui ne partent pas, le prévu ressaisi
 *  gardé comme écart, « + » qui n'accumule pas, le repos qui repart de zéro au
 *  retour, la gêne détachée de sa ligne, le refus tu ou « Réessayer » muet, la
 *  moyenne fausse, le style d'historique choisi sans être écrit ou pas appliqué,
 *  le RPE de la semaine pris sur sa première série, l'écart de charge faux, la
 *  séance ouverte passée en tête des jours, le volet des semaines sans style,
 *  la gêne notée invisible sur « ⋯ », un geste du menu qui ouvre le mauvais volet —
 *  chacune rougit son scénario. */

/** ⚠️ LA CONNEXION SE FAIT EN LARGEUR BUREAU, l'écran se regarde au téléphone :
 *  `seConnecter` reconnaît l'entrée dans l'app au bouton « Déconnexion » de la
 *  barre latérale, que le téléphone replie. */
const TELEPHONE = { width: 375, height: 812 };
async function connecterAuTelephone(page: Page, compte: { sub: string; email: string }) {
  await seConnecter(page, compte);
  await page.setViewportSize(TELEPHONE);
}

const UID_ATHLETE = 'e2e-athlete-user';
const UID_COACH = 'e2e-coach';

const beta = (uid: string, valeur: boolean | null) => colonne(
  valeur === null
    ? `UPDATE users SET preferences = preferences - 'nouvelleSeance' WHERE uid = '${uid}'`
    : `UPDATE users SET preferences = coalesce(preferences, '{}'::jsonb) || '{"nouvelleSeance": ${valeur}}'::jsonb WHERE uid = '${uid}'`);

/** Les douleurs de l'athlète E2E : elles survivent aux macros (cf. `suivi-kine`). */
const effacerLesDouleurs = () => colonne(
  "DELETE FROM douleurs WHERE athlete_id = (SELECT id FROM athletes WHERE legacy_id = 'e2e-athlete')");

test.afterEach(async () => {
  beta(UID_ATHLETE, null);
  colonne(`UPDATE users SET preferences = preferences - 'styleHistorique' WHERE uid = '${UID_ATHLETE}'`);
  beta(UID_COACH, null);
  effacerLesDouleurs();
  await nettoyer();
});

/** Les lignes de la séance, telles que brokkr les relit. */
async function lignes() {
  return (await arbre()).macros[0]?.blocks[0]?.weeks[0]?.sessions?.[0]?.exercises ?? [];
}

/** Un champ de la ligne LU EN COLONNE : `NULL` s'y distingue de `''`, ce que
 *  la lecture par l'API efface. */
const enColonne = (id: unknown, champ: string) =>
  colonne(`SELECT coalesce(${champ}::text, 'NULL') FROM training_exercises WHERE id = '${String(id)}'`);

/** L'athlète, la bêta ouverte, sur sa séance. */
async function ouvrirLaSeance(page: Page) {
  beta(UID_ATHLETE, true);
  await connecterAuTelephone(page, ATHLETE);
  await page.goto('/training');
  await expect(page.locator('[data-seance-athlete]')).toBeVisible({ timeout: 15_000 });
}

const clavier = (page: Page) => page.getByRole('radiogroup', { name: 'Ton RPE' });
const volet = (page: Page) => page.getByRole('dialog');

/** Un geste rare de la ligne ouverte : il vit derrière « ⋯ ». */
async function geste(page: Page, nom: RegExp) {
  await page.getByRole('button', { name: 'Plus', exact: true }).click();
  await volet(page).getByRole('button', { name: nom }).click();
}

test('l’interrupteur du profil ouvre l’écran à l’athlète, et pas au coach qui le regarde', async ({ page, browser }) => {
  /** ⚠️ LE LIEN, PAS LE RÔLE. L'écran est celui de qui S'ENTRAÎNE sur ce
   *  programme : un coach qui a la bêta, et qui regarde son athlète en mode
   *  Athlète, garde l'écran d'avant — il n'y écrit pas de RPE. */
  await poserUnMacro([{ name: 'SQUAT', sets: '5', reps: '3', weight: '100' }]);

  await connecterAuTelephone(page, ATHLETE);
  await page.goto('/profil');
  const interrupteur = page.getByRole('switch', { name: 'Nouvel écran de séance' });
  await expect(interrupteur).toHaveAttribute('aria-checked', 'false');
  await interrupteur.click();
  await expect.poll(() => colonne(
    `SELECT coalesce(preferences ->> 'nouvelleSeance', 'NULL') FROM users WHERE uid = '${UID_ATHLETE}'`),
  { message: 'le choix n’est jamais arrivé en base' }).toBe('true');

  await page.goto('/training');
  await expect(page.locator('[data-seance-athlete]')).toBeVisible({ timeout: 15_000 });

  beta(UID_COACH, true);
  const autre = await browser.newContext();
  const coach = await autre.newPage();
  try {
    await connecterAuTelephone(coach, COACH);
    await coach.goto('/training');
    await expect(coach.getByText(/^Lundi/).first()).toBeVisible({ timeout: 15_000 });
    await expect(coach.locator('[data-seance-athlete]')).toHaveCount(0);
  } finally {
    await autre.close();
  }
});

test('les jours restent dans l’ordre de la semaine, et le volet des semaines garde sa forme', async ({ page }) => {
  /** La séance ouverte ne passe pas en tête : on cherche « Mardi » entre Lundi
   *  et Jeudi, pas ailleurs. Le volet des semaines se voit à sa semaine
   *  courante, posée sur un fond, pas en texte brut. */
  const ligne = [{ name: 'SQUAT', sets: '3', reps: '5', weight: '100' }];
  await poserUnMacro(ligne, { sessions: ['Lundi', 'Mardi', 'Jeudi'].map(name => ({ name, exercises: ligne })) });
  await ouvrirLaSeance(page);

  const onglets = page.getByRole('tablist', { name: 'Séances de la semaine' }).getByRole('tab');
  await onglets.filter({ hasText: 'Jeudi' }).click();
  await expect(onglets.filter({ hasText: 'Jeudi' })).toHaveAttribute('aria-selected', 'true');
  await expect(onglets).toHaveText([/^Lundi/, /^Mardi/, /^Jeudi/]);

  await page.locator('[data-seance-athlete] button[aria-haspopup="dialog"]').first().click();
  const courante = volet(page).locator('.semaines .w[aria-current="true"]');
  await expect(courante).toBeVisible();
  expect(await courante.evaluate(e => getComputedStyle(e).backgroundColor),
    'la semaine ouverte n’a plus de fond : le volet a perdu sa feuille de style').not.toBe('rgba(0, 0, 0, 0)');
});

test('un RPE d’un toucher arrive en base, replie la ligne et ouvre la suivante', async ({ page }) => {
  await poserUnMacro([
    { name: 'SQUAT', sets: '5', reps: '3', weight: '100', aimedRPE: '8' },
    { name: 'DIPS', sets: '4', reps: '6' },
  ]);
  const [squat, dips] = await lignes();
  await ouvrirLaSeance(page);

  // La première ligne à noter est ouverte d'office, la prescription en gros.
  await expect(page.locator(`[data-ligne-ouverte="${squat.id}"]`)).toBeVisible();
  await clavier(page).getByRole('radio', { name: '8.5', exact: true }).click();

  await expect.poll(async () => (await lignes())[0]?.feltRPE,
    { timeout: 10_000, message: 'le RPE n’est jamais arrivé en base' }).toBe('8.5');
  await expect(page.getByLabel('1 exercices notés sur 2')).toBeVisible();
  // Repliée sur son RPE, et la suivante s'ouvre.
  await expect(page.locator(`[data-ligne="${squat.id}"]`)).toContainText('8.5');
  await expect(page.locator(`[data-ligne-ouverte="${dips.id}"]`)).toBeVisible();
});

test('série par série : le RPE va à la série en cours, puis à la suivante', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100', aimedRPE: '8' }]);
  await ouvrirLaSeance(page);

  await page.getByRole('button', { name: 'série par série', exact: true }).click();
  await clavier(page).getByRole('radio', { name: '8', exact: true }).click();
  await expect.poll(async () => (await lignes())[0]?.feltRPEBySet,
    { timeout: 10_000 }).toEqual(['8']);
  await clavier(page).getByRole('radio', { name: '9', exact: true }).click();
  await expect.poll(async () => (await lignes())[0]?.feltRPEBySet,
    { timeout: 10_000, message: 'la deuxième note n’est pas allée à la série 2' }).toEqual(['8', '9']);
});

test('série par série : la charge se tape, et le prévu n’est jamais écrit à sa place', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100', aimedRPE: '8' }]);
  await ouvrirLaSeance(page);

  await page.getByRole('button', { name: 'série par série', exact: true }).click();
  const charge2 = page.getByRole('textbox', { name: 'Charge · série 2' });
  await expect(charge2).toHaveValue('');
  await expect(charge2).toHaveAttribute('placeholder', '100');
  await charge2.fill('102,5');
  await charge2.press('Enter');
  await expect.poll(async () => (await lignes())[0]?.weightDoneBySet,
    { timeout: 10_000, message: 'la charge tapée n’est jamais arrivée à la série 2' }).toEqual(['', '102.5']);
  await clavier(page).getByRole('radio', { name: '8', exact: true }).click();
  await expect.poll(async () => (await lignes())[0]?.feltRPEBySet, { timeout: 10_000 }).toEqual(['8']);
  // Noter le RPE n'a pas recopié le prévu dans la série 1.
  expect((await lignes())[0]?.weightDoneBySet).toEqual(['', '102.5']);
});

test('corriger un chiffre : l’écart s’écrit, le prévu ressaisi redevient vide', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100' }]);
  const [squat] = await lignes();
  await ouvrirLaSeance(page);

  await page.getByRole('button', { name: 'Charge faite : 100 kg. Corriger' }).click();
  await volet(page).getByRole('button', { name: '102.5', exact: true }).click();
  await volet(page).getByRole('button', { name: 'Enregistrer · 102.5 kg' }).click();
  await expect.poll(async () => (await lignes())[0]?.weightDone,
    { timeout: 10_000, message: 'la charge faite n’est jamais arrivée' }).toBe('102.5');

  // ⚠️ RESSAISIR LE PRÉVU N'EST PAS UN ÉCART. La case redevient vide en base :
  // sinon la ligne se lirait « 100 → 100 kg » pour toujours.
  await page.getByRole('button', { name: 'Charge faite : 102.5 kg. Corriger' }).click();
  await volet(page).getByRole('button', { name: '100', exact: true }).click();
  await volet(page).getByRole('button', { name: 'Enregistrer · 100 kg' }).click();
  await expect.poll(() => enColonne(squat.id, 'weight_done'),
    { timeout: 10_000, message: 'le prévu ressaisi est resté écrit comme un écart' }).toBe('NULL');
});

test('la forme du jour et les tours d’un AMRAP arrivent en base', async ({ page }) => {
  await poserUnMacro([
    { name: 'SQUAT', reps: '15', groupId: 'g-amrap', groupKind: 'amrap', clusterMode: '600' },
    { name: 'DIPS', reps: '10', groupId: 'g-amrap', groupKind: 'amrap', clusterMode: '600' },
  ]);
  await ouvrirLaSeance(page);

  await page.getByRole('radiogroup', { name: 'Forme du jour' }).getByRole('radio', { name: '4' }).click();
  await page.getByRole('button', { name: 'Un tour de plus' }).click();
  await page.getByRole('button', { name: 'Un tour de plus' }).click();

  await expect.poll(async () => {
    const seance = (await arbre()).macros[0]?.blocks[0]?.weeks[0]?.sessions?.[0];
    return { forme: seance?.formOfTheDay, tours: seance?.exercises.map(e => e.toursRealises ?? null) };
    // Les tours appartiennent au GROUPE : brokkr les porte sur chaque membre.
  }, { timeout: 10_000 }).toEqual({ forme: 4, tours: [2, 2] });
});

test('le repos compte pendant qu’on est ailleurs, et pré-remplit « Repos pris »', async ({ page }) => {
  /** ⚠️ L'APP QUITTÉE POUR UNE VIDÉO OU SPOTIFY. Le système peut la décharger :
   *  on recharge la page, avec un départ reculé de 3'40 sur le disque — le
   *  temps passé ailleurs. Au retour, le repos de 3' est DÉPASSÉ, pas reparti
   *  de zéro ni figé où on l'avait laissé. */
  await poserUnMacro([{ name: 'SQUAT', sets: '5', reps: '3', weight: '100', rest: '180' }]);
  await ouvrirLaSeance(page);

  await page.getByRole('button', { name: "repos 3'", exact: true }).click();
  await expect(page.getByRole('timer')).toContainText('Repos');
  await page.evaluate(() => {
    const m = JSON.parse(localStorage.getItem('eitri-minuteur') ?? 'null');
    m.enMarcheDepuis = Date.now() - 220_000;
    localStorage.setItem('eitri-minuteur', JSON.stringify(m));
  });
  await page.reload();
  await expect(page.getByRole('timer')).toContainText(/\+0:[34]\d/, { timeout: 15_000 });

  await page.getByRole('button', { name: 'Arrêter le minuteur' }).click();
  await geste(page, /^Repos pris/);
  await expect(volet(page)).toContainText("Le chrono a compté 3'4");
  await volet(page).getByRole('button', { name: /^Enregistrer · 3'4\d$/ }).click();
  await expect.poll(async () => Number((await lignes())[0]?.restActual),
    { timeout: 10_000, message: 'le repos mesuré n’est jamais arrivé' }).toBeGreaterThanOrEqual(220);
  expect((await lignes())[0]?.rest, 'la consigne du coach est intacte').toBe('180');
});

test('un mot au coach arrive sur la ligne', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '80' }]);
  await ouvrirLaSeance(page);

  await geste(page, /^Un mot au coach/);
  await volet(page).getByLabel('Un mot').fill('Dernière série lente');
  await volet(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect.poll(async () => (await lignes())[0]?.athleteFeedback,
    { timeout: 10_000, message: 'le mot n’est jamais arrivé' }).toBe('Dernière série lente');
});

test('une gêne notée depuis la ligne se rattache à CETTE ligne', async ({ page }) => {
  effacerLesDouleurs();
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '80' }]);
  const [squat] = await lignes();
  await ouvrirLaSeance(page);

  await geste(page, /^Gêne/);
  await volet(page).getByRole('button', { name: /^Deltoïde antérieur droite/ }).first().click();
  await volet(page).getByRole('radio', { name: '4', exact: true }).click();
  await volet(page).getByLabel('Son nom').fill('Épaule droite');
  await volet(page).getByRole('button', { name: 'Enregistrer · 4/10' }).click();
  // Sans kiné attitré, « À qui signaler » peut suivre : ce n'est pas l'objet ici.
  const pasMaintenant = page.getByRole('button', { name: 'Pas maintenant' });
  await pasMaintenant.click({ timeout: 3_000 }).catch(() => {});

  await expect.poll(() => colonne(
    `SELECT l.intensite || '|' || l.log_date || '|' || coalesce(e.exercise_id::text, 'NULL')
       FROM douleur_logs l JOIN douleurs d ON d.id = l.douleur_id
       LEFT JOIN douleur_log_exercices e ON e.log_id = l.id
      WHERE d.nom = 'Épaule droite'
        AND d.athlete_id = (SELECT id FROM athletes WHERE legacy_id = 'e2e-athlete')`),
  { timeout: 10_000, message: 'la gêne n’est pas arrivée rattachée à la ligne' })
    .toBe(`4|${jourLocal()}|${squat.id}`);

  // La gêne notée se voit sur la carte, sans rouvrir le menu.
  await expect(page.getByRole('button', { name: 'Plus', exact: true }).getByLabel('gêne notée')).toBeVisible();
});

test('un RPE refusé se dit sur la ligne, et « Réessayer » le fait partir', async ({ page }) => {
  await poserUnMacro([{ name: 'SQUAT', sets: '5', reps: '3', weight: '100', aimedRPE: '8' }]);
  const [squat] = await lignes();
  await ouvrirLaSeance(page);

  await page.route('**/exercises/**', route =>
    route.request().method() === 'PATCH' ? route.fulfill({ status: 500, body: 'panne' }) : route.fallback());
  await clavier(page).getByRole('radio', { name: '8', exact: true }).click();
  // Trois réessais (1 s, 3 s, 8 s), puis le refus se dit — là où on a noté.
  await expect(page.getByText('Pas enregistré. Ton RPE reste ici.')).toBeVisible({ timeout: 25_000 });
  expect(enColonne(squat.id, 'felt_rpe')).toBe('NULL');

  await page.unroute('**/exercises/**');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect.poll(async () => (await lignes())[0]?.feltRPE,
    { timeout: 10_000, message: '« Réessayer » n’a rien renvoyé' }).toBe('8');
  await expect(page.getByText('Pas enregistré. Ton RPE reste ici.')).toHaveCount(0);
  await expect(page.locator(`[data-ligne="${squat.id}"]`)).toContainText('8');
});

test('fin de séance : le constat face au visé', async ({ page }) => {
  await poserUnMacro([
    { name: 'SQUAT', sets: '5', reps: '3', weight: '100', aimedRPE: '8' },
    { name: 'DIPS', sets: '4', reps: '6', aimedRPE: '8' },
  ]);
  const [, dips] = await lignes();
  await ouvrirLaSeance(page);

  await clavier(page).getByRole('radio', { name: '8', exact: true }).click();
  await expect(page.locator(`[data-ligne-ouverte="${dips.id}"]`)).toBeVisible();
  await page.locator(`[data-ligne-ouverte="${dips.id}"]`).getByRole('radiogroup', { name: 'Ton RPE' }).getByRole('radio', { name: '9', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Séance faite' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('8.5 · visé 8')).toBeVisible();
  await expect.poll(async () => (await lignes()).map(e => e.feltRPE), { timeout: 10_000 }).toEqual(['8', '9']);
});


test('l’historique lit les semaines passées, et le style choisi dans le volet suit l’athlète', async ({ page, browser }) => {
  /** Trois semaines notées puis la quatrième, en cours : le volet doit lire
   *  chaque semaine passée (charge, RPE série par série, leur moyenne sur la
   *  courbe), et le style choisi doit ARRIVER en base — c'est lui qui dira
   *  quel style les testeurs gardent. */
  await poserUnMacro([{ name: 'SQUAT', sets: '4', reps: '5', weight: '110', aimedRPE: '7' }], { datesDeS1: S1_DATEE });
  const blocId = String((await arbre()).macros[0].blocks[0].id);
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${blocId}/next-week`, {
      method: 'POST', headers: { Authorization: `Bearer ${await jeton()}` },
    });
    if (!r.ok) throw new Error(`POST /next-week → ${r.status} ${await r.text()}`);
  }
  const passe = [
    { weight: '110', aimedRPE: '7', feltRPEBySet: ['7', '7', '7.5', '7.5'] },
    { weight: '112.5', aimedRPE: '7.5', feltRPEBySet: ['7', '7.5', '7.5', '8'] },
    { weight: '117.5', aimedRPE: '8', feltRPEBySet: ['7.5', '8', '8', '8.5'] },
    { weight: '120', aimedRPE: '8.5' },
  ];
  const semaines = (await arbre()).macros[0].blocks[0].weeks;
  expect(semaines).toHaveLength(4);
  for (const [i, champs] of passe.entries()) {
    const id = String(semaines[i].sessions![0].exercises[0].id);
    expect(await patchBrut(COACH, `/exercises/${id}`, champs)).toBe(200);
  }
  await ouvrirLaSeance(page);

  await page.getByRole('button', { name: 'Historique' }).click();
  const v = volet(page);
  const s3 = v.locator('[data-semaine="S3"]');
  await expect(s3).toContainText('117.5');
  await expect(s3).toContainText('+5');
  await expect(s3).toContainText('8.5');
  await expect(v.getByText(/S4\s*cette semaine/)).toContainText('120 kg');

  await v.getByRole('tab', { name: 'Courbe' }).click();
  const courbe = v.getByRole('img', { name: 'La charge et le RPE, semaine par semaine' });
  // Le RPE de la semaine est la MOYENNE de ses séries : 7.5, 8, 8, 8.5 → 8.
  await expect(courbe.locator('[data-semaine="S3"]')).toHaveText(/117\.5\s*8\s*S3/);
  await expect(courbe.locator('[data-semaine="S2"]')).toHaveText(/112\.5\s*7\.5\s*S2/);
  await expect(v.getByText('+7.5 kg en 2 semaines')).toBeVisible();

  await expect(page.locator('.feuille.hs-neon')).toBeVisible();
  await v.getByRole('button', { name: 'Style' }).click();
  await v.getByRole('radiogroup', { name: 'Style' }).getByRole('radio', { name: 'Carnet' }).click();
  await expect(page.locator('.feuille.hs-carnet')).toBeVisible();
  await expect.poll(() => colonne(
    `SELECT coalesce(preferences ->> 'styleHistorique', 'NULL') FROM users WHERE uid = '${UID_ATHLETE}'`),
  { message: 'le style choisi n’est jamais arrivé en base' }).toBe('carnet');

  // Un autre appareil, sans rien sur son disque : c'est brokkr qui rend le choix.
  const ailleurs = await browser.newContext();
  try {
    const autre = await ailleurs.newPage();
    await connecterAuTelephone(autre, ATHLETE);
    await autre.goto('/training');
    await expect(autre.locator('[data-seance-athlete]')).toBeVisible({ timeout: 15_000 });
    await autre.getByRole('button', { name: 'Historique' }).click();
    await expect(autre.locator('.feuille.hs-carnet')).toBeVisible();
  } finally {
    await ailleurs.close();
  }
});

test('la dernière fois se lit sur la ligne ouverte, et l’historique garde reps, repos et mot', async ({ page }) => {
  /** Ce que l'athlète écrit une semaine — reps série par série, repos pris, un
   *  mot — doit se relire la semaine suivante : rappelé sur la ligne ouverte,
   *  et sous chaque semaine du volet, même une semaine sans RPE. */
  await poserUnMacro([{ name: 'SQUAT', sets: '4', reps: '4', weight: '110', aimedRPE: '7' }], { datesDeS1: S1_DATEE });
  const blocId = String((await arbre()).macros[0].blocks[0].id);
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${blocId}/next-week`, {
      method: 'POST', headers: { Authorization: `Bearer ${await jeton()}` },
    });
    if (!r.ok) throw new Error(`POST /next-week → ${r.status} ${await r.text()}`);
  }
  const passe = [
    { weight: '110', feltRPEBySet: ['7', '7', '7.5', '7.5'], repsDoneBySet: ['', '', '3', '3'], restActual: '165',
      athleteFeedback: 'Série 3 je glissais, plus de magnésie.' },
    { weight: '112.5', athleteFeedback: 'Séance coupée, genou.' },
    { weight: '117.5', feltRPEBySet: ['7.5', '8', '8', '8.5'], restActual: '200', athleteFeedback: 'Propre, je peux monter.' },
    { weight: '120' },
  ];
  const semaines = (await arbre()).macros[0].blocks[0].weeks;
  for (const [i, champs] of passe.entries()) {
    expect(await patchBrut(COACH, `/exercises/${String(semaines[i].sessions![0].exercises[0].id)}`, champs)).toBe(200);
  }
  await ouvrirLaSeance(page);

  const rappel = page.getByRole('button', { name: /S3\s*la dernière fois/ });
  await expect(rappel).toContainText('à 117.5 kg');
  await expect(rappel).toContainText("repos 3'20");
  await expect(rappel).toContainText('RPE 7.5 → 8.5');
  await expect(rappel).toContainText('Propre, je peux monter.');

  await rappel.click();
  const v = volet(page);
  await expect(v.getByText('Propre, je peux monter.')).toBeVisible();
  await expect(v.getByText('Séance coupée, genou.')).toBeVisible();
  await expect(v.getByText('Série 3 je glissais, plus de magnésie.')).toBeVisible();
  await expect(v.getByText('4·4·3·3', { exact: true })).toBeVisible();
  await expect(v.getByText("2'45", { exact: true })).toBeVisible();
});

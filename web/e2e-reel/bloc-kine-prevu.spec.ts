import { expect, test } from '@playwright/test';
import {
  ATHLETE, BROKKR, KINE, PROGRAMME, arbre, colonne, jeton, jourEtMois, nettoyer, ouvrirLaBase, poserUnMacro, poserUneBase,
  seConnecter, semaineDuJour,
} from './aides';

/** LE BLOC DU KINÉ QUI ATTEND SA SEMAINE — prévu, vu de l'athlète, posé par le coach.
 *
 *  Le kiné démarre son bloc avant que la semaine du coach existe : brokkr le
 *  garde prévu (`blocs_kine_prevus`) et ne crée rien. L'athlète lit ce qui
 *  l'attend, à sa date. Le coach crée la semaine : le bloc s'y pose dans la même
 *  écriture, et la carte disparaît.
 *
 *  Le « + Semaine » du kiné devant le coach attend de la même façon.
 *
 *  MUTATIONS QUI ROUGISSENT : la carte absente de l'écran (`BlocKinePrevu` retiré
 *  de la vue) ; `generate-week` du coach sans la pose (aucune ligne `rehab`) ;
 *  « Démarrer mon bloc » sans la confirmation de remplacement. */
test.afterEach(nettoyer);

const SUIVANTE = semaineDuJour(1);
const DU_COACH = {
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }],
  selectedPrincipaux: ['SQUAT'],
  principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count', weight: '100' }],
  accessories: [],
  s1StartDate: SUIVANTE.debut,
  s1EndDate: SUIVANTE.fin,
};
const DU_KINE = { name: 'CURL BICEPS', kind: 'rehab', day: 'J1', variant: [], sets: '3', reps: '12' };

/** Les lignes du kiné posées dans le programme, lues en base. */
const lignesDuKine = () => colonne(
  `SELECT coalesce(string_agg(e.name || ' ' || e.sets || '×' || e.reps, ', '), '')
     FROM training_exercises e
     JOIN training_sessions s ON s.id = e.session_id
     JOIN training_weeks w ON w.id = s.week_id
     JOIN training_blocks b ON b.id = w.block_id
     JOIN training_macros m ON m.id = b.macro_id
    WHERE m.program_id = '${PROGRAMME}' AND e.kind = 'rehab'`);

/** La trame du kiné et l'appel au bloc du coach, sur un macro neuf sans semaine. */
async function unBlocSansSemaine() {
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, DU_COACH);
  const appeler = async (compte: { sub: string; email?: string } | undefined, methode: string, chemin: string, corps?: unknown) =>
    fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${await jeton(compte)}`, 'Content-Type': 'application/json' },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    });
  return { bloc, appeler };
}

test('le kiné prévoit son bloc, l’athlète le voit venir, la semaine du coach le reçoit', async ({ page }) => {
  const { appeler } = await unBlocSansSemaine();

  // Le kiné démarre son bloc : la semaine n'existe pas, il est prévu à sa date.
  expect((await appeler(KINE, 'PUT', '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).status).toBe(200);
  const prevu = await appeler(KINE, 'POST', '/generate-week', { natures: ['rehab'] });
  expect(prevu.status).toBe(201);
  expect(await prevu.json()).toEqual({ plannedStart: SUIVANTE.debut });
  expect(lignesDuKine()).toBe('');

  // L'athlète voit ce qui l'attend, à sa date.
  await seConnecter(page, ATHLETE);
  await page.goto('/training');
  const carte = page.getByTestId('bloc-kine-prevu');
  await expect(carte).toBeVisible({ timeout: 15_000 });
  await expect(carte).toContainText('À venir avec ton kiné');
  await expect(carte).toContainText(jourEtMois(SUIVANTE.debut));
  await expect(carte).toContainText('CURL BICEPS');
  await carte.screenshot({ path: 'test-results/bloc-kine-prevu-carte.png' });

  // Le coach génère sa semaine 1 : le bloc du kiné s'y pose, en tête de séance.
  expect((await appeler(undefined, 'POST', '/generate-week')).status).toBe(201);
  expect(lignesDuKine()).toBe('CURL BICEPS 3×12');
  expect(colonne(`SELECT count(*) FROM blocs_kine_prevus WHERE program_id = '${PROGRAMME}'`)).toBe('0');

  // Plus rien n'attend : la carte s'en va. L'absence se constate sur la réponse
  // relue, pas sur un écran qui n'aurait encore rien chargé.
  const relu = page.waitForResponse(r => r.url().includes('/kine/planned-block') && r.ok());
  await page.reload();
  expect(await (await relu).json()).toBeNull();
  await expect(carte).toHaveCount(0);
});

test('le kiné qui redémarre son bloc prévu confirme, et la nouvelle trame remplace l’ancienne', async ({ page }) => {
  const { appeler } = await unBlocSansSemaine();
  expect((await appeler(KINE, 'PUT', '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).status).toBe(200);
  expect((await appeler(KINE, 'POST', '/generate-week', { natures: ['rehab'] })).status).toBe(201);
  // Il retouche sa trame : 4 séries au lieu de 3.
  expect((await appeler(KINE, 'PUT', '/base', { base: { ...DU_COACH, accessories: [{ ...DU_KINE, sets: '4' }] } })).status).toBe(200);
  const seriesPrevues = () => colonne(
    `SELECT a->>'sets' FROM blocs_kine_prevus, jsonb_array_elements(trame->'accessories') a
      WHERE program_id = '${PROGRAMME}' AND a->>'name' = 'CURL BICEPS'`);
  expect(seriesPrevues()).toBe('3');

  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await ouvrirLaBase(page);
  await expect(page.getByTestId('debut-du-bloc-kine')).toContainText('Bloc prévu au', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Démarrer mon bloc' }).click();

  // La pop-up dit ce qui sera remplacé, à sa date.
  const dialogue = page.getByRole('dialog');
  await expect(dialogue).toContainText('Remplacer le bloc prévu ?', { timeout: 10_000 });
  await expect(dialogue).toContainText(jourEtMois(SUIVANTE.debut));
  await dialogue.getByRole('button', { name: 'Remplacer', exact: true }).click();
  await expect.poll(seriesPrevues, { timeout: 10_000 }).toBe('4');
  expect(colonne(`SELECT count(*) FROM blocs_kine_prevus WHERE program_id = '${PROGRAMME}'`)).toBe('1');
  expect(lignesDuKine()).toBe('');
});

test('le « + Semaine » du kiné devant le coach attend sa semaine, et la semaine du coach la reçoit', async ({ page }) => {
  /** Le kiné ne crée jamais de semaine : sa prolongation attend, avec sa date,
   *  que le coach crée la sienne (`semaines_kine_en_attente`).
   *  MUTATIONS QUI ROUGISSENT : la création rendue au kiné (une semaine 2 de
   *  trop) ; la réponse `plannedStart` traitée comme une semaine (pas de toast) ;
   *  `continues` ignoré par la carte (un bloc qui « commence » alors qu'il tourne). */
  const { appeler } = await unBlocSansSemaine();
  const APRES = semaineDuJour(2);
  const semaines = () => colonne(
    `SELECT count(*) FROM training_weeks w JOIN training_blocks b ON b.id = w.block_id
       JOIN training_macros m ON m.id = b.macro_id WHERE m.program_id = '${PROGRAMME}'`);
  const enAttente = () => colonne(
    `SELECT coalesce(string_agg(debut::text, ','), '') FROM semaines_kine_en_attente WHERE program_id = '${PROGRAMME}'`);

  // Le coach génère sa semaine 1 ; le kiné y démarre son bloc.
  expect((await appeler(KINE, 'PUT', '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).status).toBe(200);
  expect((await appeler(undefined, 'POST', '/generate-week')).status).toBe(201);
  expect((await appeler(KINE, 'POST', '/generate-week', { natures: ['rehab'] })).status).toBe(201);
  expect(lignesDuKine()).toBe('CURL BICEPS 3×12');

  // Le kiné appuie sur « + Semaine » : la semaine 2 du coach n'existe pas, la sienne attend.
  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: 'Semaine', exact: true }).click();
  await expect(page.getByText(/^Semaine prévue au/)).toBeVisible({ timeout: 10_000 });
  await expect.poll(enAttente, { timeout: 10_000 }).toBe(APRES.debut);
  expect(semaines()).toBe('1');
  const carte = page.getByTestId('bloc-kine-prevu');
  await expect(carte).toContainText(jourEtMois(APRES.debut), { timeout: 10_000 });
  // Son bloc tourne déjà en semaine 1 : la carte annonce la suite, pas un début.
  await expect(carte).toContainText('Prochaine semaine du kiné');
  await expect(carte).not.toContainText('à partir du');
  await expect(carte).toContainText('CURL BICEPS');

  // Le coach ajoute sa semaine 2 : les lignes du kiné s'y posent, et plus rien n'attend.
  expect((await appeler(undefined, 'POST', '/next-week')).status).toBe(201);
  expect(semaines()).toBe('2');
  expect(lignesDuKine()).toBe('CURL BICEPS 3×12, CURL BICEPS 3×12');
  expect(enAttente()).toBe('');
});

import { expect, test } from '@playwright/test';
import {
  ATHLETE, BROKKR, KINE, PROGRAMME, arbre, colonne, jeton, jourEtMois, modeCoach, nettoyer, ouvrirLaBase, patchBrut, poserUnMacro,
  poserUneBase, seConnecter, semaineDuJour,
} from './aides';

/** LE KINÉ QUI ARRIVE EN COURS DE BLOC — deux programmations, des semaines communes.
 *
 *  Le kiné démarre SON bloc depuis sa trame, PAR LES DATES : sa semaine 1 est
 *  celle qui suit la semaine en cours (brokkr, `bloc_kine_prevu.semaine_visee`),
 *  dans les séances du coach. Il ne la crée pas : absente, son bloc est prévu et
 *  se pose quand le coach la crée. Elle se lit « semaine 1 » pour lui. Puis
 *  chacun prolonge SES lignes par « + Semaine » — le kiné sans créer : sa
 *  semaine attend celle du coach.
 *
 *  Le cas réel : Laura, semaine 3 entamée, son kiné arrive. Ici, la semaine 1 du
 *  bloc est la semaine EN COURS — les dates du décor suivent aujourd'hui.
 *
 *  MUTATIONS QUI ROUGISSENT : la semaine 1 du kiné prise à la semaine en cours
 *  (ses lignes dans la semaine entamée) ; `next-week` sans la pose du bloc prévu ;
 *  « + Semaine » sur le bloc entier (le coach recopie l'exercice du kiné). */
test.afterEach(nettoyer);

/** La trame du coach, sa semaine 1 décalée de `n` semaines depuis celle d'aujourd'hui. */
const trameDuCoach = (n = 0) => ({
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }],
  selectedPrincipaux: ['SQUAT'],
  principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count', weight: '100' }],
  accessories: [],
  s1StartDate: semaineDuJour(n).debut,
  s1EndDate: semaineDuJour(n).fin,
});
const DU_COACH = trameDuCoach();

/** Le temps passe d'une semaine : chaque semaine du programme recule de 7 jours. */
async function reculerDUneSemaine() {
  const coach = { Authorization: `Bearer ${await jeton()}`, 'Content-Type': 'application/json' };
  const moinsSept = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  for (const m of (await arbre()).macros) for (const b of m.blocks) for (const w of b.weeks) {
    expect((await fetch(`${BROKKR}/programs/${PROGRAMME}/weeks/${w.id}`, {
      method: 'PATCH', headers: coach,
      body: JSON.stringify({ startDate: moinsSept(String(w.startDate)), endDate: moinsSept(String(w.endDate)) }),
    })).status).toBe(200);
  }
}
const DU_KINE = { name: 'CURL BICEPS', kind: 'rehab', day: 'J1', variant: [], sets: '3', reps: '12' };

test('semaine en cours entamée : le bloc du kiné attend la semaine suivante, le coach la crée, puis chacun prolonge ses lignes', async ({ page }) => {
  const { appeler, parSemaine } = await semaineUnEntamee();

  // Le kiné pose sa part de la trame, puis démarre son bloc PAR SON BOUTON : la
  // semaine qui suit n'existe pas encore, son bloc y est prévu — rien n'est créé.
  expect(await appeler(KINE, '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).toBe(200);
  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await ouvrirLaBase(page);
  const suivante = semaineDuJour(1);
  // Brokkr dit où son bloc démarrera : la semaine qui suit, sur les semaines de l'athlète.
  await expect(page.getByTestId('debut-du-bloc-kine')).toContainText(jourEtMois(suivante.fin), { timeout: 10_000 });
  await page.getByRole('button', { name: 'Démarrer mon bloc' }).click();
  await expect(page.getByText('Bloc prévu au', { exact: false }).first())
    .toContainText(jourEtMois(suivante.debut), { timeout: 10_000 });
  expect(await parSemaine()).toEqual([['SQUAT']]);

  // Le coach prolonge : la semaine 2 naît, et le bloc du kiné s'y pose.
  expect(await appeler(undefined, '/next-week')).toBe(201);
  expect(await parSemaine()).toEqual([['SQUAT'], ['CURL BICEPS', 'SQUAT']]);

  // Le kiné prolonge par son bouton : il ne crée pas de semaine 3, la sienne attend.
  await page.getByRole('button', { name: 'Semaine', exact: true }).click();
  await expect.poll(() => colonne(
    `SELECT count(*) FROM semaines_kine_en_attente WHERE program_id = '${PROGRAMME}'`), { timeout: 10_000 }).toBe('1');
  expect(await parSemaine()).toEqual([['SQUAT'], ['CURL BICEPS', 'SQUAT']]);

  // Le coach prolonge : la semaine 3 naît, et la ligne du kiné s'y pose.
  expect(await appeler(undefined, '/next-week')).toBe(201);
  expect(await parSemaine()).toEqual([['SQUAT'], ['CURL BICEPS', 'SQUAT'], ['CURL BICEPS', 'SQUAT']]);
});

/** Le bloc de Laura en petit : la semaine 1 du coach — la semaine `n` depuis
 *  celle d'aujourd'hui —, entamée par l'athlète. */
async function semaineUnEntamee(n = 0) {
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, trameDuCoach(n));
  const appeler = async (compte: { sub: string; email?: string } | undefined, chemin: string, corps?: unknown) =>
    fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}${chemin}`, {
      method: chemin === '/base' ? 'PUT' : 'POST',
      headers: { Authorization: `Bearer ${await jeton(compte)}`, 'Content-Type': 'application/json' },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    }).then(r => r.status);
  const parSemaine = async () => ((await arbre()).macros[0]?.blocks[0]?.weeks ?? []).map(
    w => (w.sessions ?? []).flatMap(s => s.exercises.map(e => e.name)));
  expect(await appeler(undefined, '/generate-week')).toBe(201);
  const squat = (await arbre()).macros[0].blocks[0].weeks[0].sessions![0].exercises[0];
  expect(await patchBrut(ATHLETE, `/exercises/${String(squat.id)}`, { repsDone: '5' })).toBe(200);
  return { bloc, appeler, parSemaine };
}

/** Le kiné démarre son bloc après la semaine 1 entamée : prévu, puis posé par le
 *  « + Semaine » du coach — sa semaine 1 est la 2 du bloc. */
async function leKineDemarreEnSemaine2(n = 0) {
  const entamee = await semaineUnEntamee(n);
  expect(await entamee.appeler(KINE, '/base', { base: { ...trameDuCoach(n), accessories: [DU_KINE] } })).toBe(200);
  expect(await entamee.appeler(KINE, '/generate-week')).toBe(201);
  expect(await entamee.appeler(undefined, '/next-week')).toBe(201);
  return entamee;
}

/** Le kiné a démarré son bloc 1 dans le bloc A du coach (sa semaine 1 en est la
 *  2, la semaine qui vient), puis le coach a ouvert le bloc B et sa semaine 1 —
 *  la semaine 2 du kiné, dans deux semaines. Les blocs du coach portent un NOM :
 *  « Bloc 1 » ne peut être que celui du kiné. */
async function leCoachOuvreUnSecondBloc() {
  const { bloc } = await leKineDemarreEnSemaine2();
  const coach = { Authorization: `Bearer ${await jeton()}`, 'Content-Type': 'application/json' };
  const programme = `${BROKKR}/programs/${PROGRAMME}`;
  const macro = (await arbre()).macros[0];
  expect((await fetch(`${programme}/blocks/${bloc.id}`, {
    method: 'PATCH', headers: coach, body: JSON.stringify({ name: 'COACH A' }),
  })).status).toBe(200);
  const cree = await fetch(`${programme}/macros/${macro.id}/blocks`, {
    method: 'POST', headers: coach, body: JSON.stringify({ name: 'COACH B' }),
  });
  expect(cree.status).toBe(201);
  const suivant = (await arbre()).macros[0].blocks[1];
  await poserUneBase(suivant.id, trameDuCoach(2));
  expect((await fetch(`${programme}/blocks/${suivant.id}/generate-week`, { method: 'POST', headers: coach })).status).toBe(201);
  return { bloc, suivant, programme };
}

/** `bloc.semaine=blocDuKine.semaineDuKine` de chaque semaine des deux blocs — lu en base. */
function placesChezLeKine(blocs: string[]): string {
  return colonne(
    `SELECT string_agg(b.number || '.' || l.number || '=' || coalesce(l.bloc_kine || '.' || l.numero_kine, '-'), ' '
                       ORDER BY b.number, l.number)
       FROM semaines_lues l JOIN training_blocks b ON b.id = l.block_id
      WHERE b.id IN (${blocs.map(id => `'${id}'`).join(', ')})`);
}

/** « nom séries×reps » de chaque ligne, semaine par semaine — lu en base. */
function lignesParSemaine(blocId: string): string[] {
  return colonne(
    `SELECT w.number || ':' || e.name || ' ' || coalesce(e.sets, '') || '×' || coalesce(e.reps, '')
       FROM training_exercises e
       JOIN training_sessions s ON s.id = e.session_id
       JOIN training_weeks w ON w.id = s.week_id
      WHERE w.block_id = '${blocId}' ORDER BY w.number, s.position, e.position`,
  ).split('\n').filter(Boolean);
}

test('le kiné reporte sa trame sur SA semaine 1 — la 2 du bloc —, et la semaine entamée ne bouge pas', async ({ page }) => {
  /** MUTATION QUI ROUGIT : le report qui vise toujours la semaine 1 du bloc
   *  (`aligner_la_semaine_1` sur `weeks[0]`) — la ligne du kiné atterrit dans la
   *  semaine que l'athlète a entamée. */
  const { bloc, appeler } = await leKineDemarreEnSemaine2();
  expect(lignesParSemaine(bloc.id)).toEqual(['1:SQUAT 5×5', '2:CURL BICEPS 3×12', '2:SQUAT 5×5']);

  // Il retouche sa trame après coup, sans report : la semaine 2 ne bouge pas.
  expect(await appeler(KINE, '/base', { base: { ...DU_COACH, accessories: [{ ...DU_KINE, reps: '15' }] } })).toBe(200);
  expect(lignesParSemaine(bloc.id)).toEqual(['1:SQUAT 5×5', '2:CURL BICEPS 3×12', '2:SQUAT 5×5']);

  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await ouvrirLaBase(page);
  await page.getByRole('button', { name: 'Régénérer la semaine 1' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Appliquer$|^Apply$/ }).click();

  await expect.poll(() => lignesParSemaine(bloc.id), { timeout: 10_000 })
    .toEqual(['1:SQUAT 5×5', '2:CURL BICEPS 3×15', '2:SQUAT 5×5']);
});

test('semaine 1 entamée : le coach voit pourquoi il ne génère plus', async ({ page }) => {
  /** Sa semaine 1 est celle du BLOC : il ne glisse pas en semaine 2 comme le kiné.
   *  MUTATION QUI ROUGIT : la semaine 1 du coach jamais « commencée » (brokkr) —
   *  le bouton s'ouvre sur une semaine que l'athlète a déjà entamée. */
  await semaineUnEntamee();
  await seConnecter(page);
  await page.goto('/training');
  await modeCoach(page);
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();

  await expect(page.getByText('La semaine 1 est déjà entraînée', { exact: false })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Générer la semaine 1' })).toBeDisabled();
});

test('le kiné lit SES blocs, sans macro : son bloc 1 enjambe les blocs du coach', async ({ page }) => {
  /** Le coach ouvre un second bloc, le kiné y prolonge : c'est sa semaine 2. Sa
   *  barre ne montre ni le macro ni les blocs du coach — un « Bloc 1 », et ses
   *  deux semaines, dont la seconde vit dans le bloc suivant du coach.
   *
   *  MUTATIONS QUI ROUGISSENT : la barre du kiné nourrie par l'arbre du coach
   *  (`enBlocsDuKine` faux — ses blocs nommés y reviennent) ; `kineBlock` pas
   *  servi par brokkr — il n'a aucun bloc à lire. */
  const { bloc, suivant, programme } = await leCoachOuvreUnSecondBloc();
  expect((await fetch(`${programme}/blocks/${suivant.id}/next-week`, {
    method: 'POST', headers: { Authorization: `Bearer ${await jeton(KINE)}` },
  })).status).toBe(201);
  // En base : la semaine 1 du bloc B est la semaine 2 du bloc 1 du kiné.
  expect(placesChezLeKine([bloc.id, suivant.id])).toBe('1.1=- 1.2=1.1 2.1=1.2');

  await seConnecter(page, KINE);
  await page.goto('/training');
  const barre = page.getByRole('navigation').filter({ has: page.getByRole('button', { name: /^Semaine \d+$/ }) });
  // En « Athlète », il lit la charpente du coach : ses deux blocs y sont.
  await expect(page.getByRole('button', { name: 'COACH A', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'COACH B', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await expect(barre.getByRole('button', { name: 'Bloc 1', exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'COACH A', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'COACH B', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Macro 1$/ })).toHaveCount(0);
  await expect(barre.getByRole('button', { name: /^Semaine \d+$/ })).toHaveCount(2);

  // Sa semaine 2 vit dans le bloc B du coach : on y arrive par SA barre.
  await barre.getByRole('button', { name: 'Semaine 2', exact: true }).click();
  await expect(page.getByText(jourEtMois(semaineDuJour(2).debut), { exact: false }).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('CURL BICEPS').first()).toBeVisible();
  await barre.getByRole('button', { name: 'Semaine 1', exact: true }).click();
  await expect(page.getByText(jourEtMois(semaineDuJour(1).debut), { exact: false }).first()).toBeVisible({ timeout: 10_000 });
});

test('« BASE du bloc » est toujours SA trame, et « + Nouveau bloc » démarre son bloc suivant là où il est', async ({ page }) => {
  /** Sa trame est rangée dans le bloc A du coach, où son bloc 1 a commencé. Le
   *  coach est passé au bloc B : depuis sa semaine 2, qui y vit, « BASE du bloc »
   *  ouvre SA trame — pas celle du bloc B, où il n'a rien écrit. « Semaine » le
   *  ramène où il était. « + Nouveau bloc » ouvre la trame du bloc B : il y démarre son
   *  bloc 2, dont la semaine 1 est la semaine qui vient — celle où il était.
   *
   *  MUTATIONS QUI ROUGISSENT : « BASE du bloc » qui ouvre la trame du bloc du
   *  coach courant (aucun exercice à lui) ; le nouveau bloc sans confirmation quand
   *  le sien court (`kineBlockRunning`). */
  const { bloc, suivant } = await leCoachOuvreUnSecondBloc();
  // Une semaine plus tard : son bloc 1 court depuis la semaine en cours, le bloc B commence la suivante.
  await reculerDUneSemaine();
  expect(placesChezLeKine([bloc.id, suivant.id])).toBe('1.1=- 1.2=1.1 2.1=1.2');

  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  const barre = page.getByRole('navigation').filter({ has: page.getByRole('button', { name: /^Semaine \d+$/ }) });
  const semaine2 = barre.getByRole('button', { name: 'Semaine 2', exact: true });
  const sesExercices = page.locator('[data-ligne-de-trame] select').filter({ has: page.locator('option', { hasText: 'choisir' }) });
  await semaine2.click({ timeout: 15_000 });
  await expect(page.getByText(jourEtMois(semaineDuJour(1).debut), { exact: false }).first()).toBeVisible({ timeout: 10_000 });

  await ouvrirLaBase(page);
  await expect(page.getByRole('heading', { name: 'Bloc 1', exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(sesExercices).toHaveCount(1);
  await expect(sesExercices.first()).toHaveValue(DU_KINE.name);
  // La barre dit toujours où il était, et « Semaine » l'y ramène.
  await expect(semaine2).toHaveAttribute('aria-current', 'true');
  await page.getByRole('button', { name: 'Voir la semaine' }).click();
  await expect(page.getByText(jourEtMois(semaineDuJour(1).debut), { exact: false }).first()).toBeVisible({ timeout: 10_000 });

  // Le bouton de la barre ouvre la trame ; une fois ouverte, c'est celui de la trame qui conclut.
  const nouveauBloc = page.getByRole('button', { name: 'Nouveau bloc', exact: true });
  await nouveauBloc.click();
  await expect(page.getByRole('heading', { name: 'Nouveau bloc', exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(sesExercices).toHaveCount(0);
  // La trame conclut par son propre geste ; son bloc court, et le nouveau se confirme.
  await page.getByRole('button', { name: 'Démarrer mon bloc' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nouveau bloc', exact: true }).click();
  await expect.poll(() => placesChezLeKine([bloc.id, suivant.id]), { timeout: 10_000 }).toBe('1.1=- 1.2=1.1 2.1=2.1');
  await expect(barre.getByRole('button', { name: 'Bloc 2', exact: true })).toBeVisible({ timeout: 10_000 });
});

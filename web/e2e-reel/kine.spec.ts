import { expect, test } from '@playwright/test';
import { KINE, arbre, colonne, jeton, nettoyer, poserUnMacro, poserUneBase, seConnecter, semaineDuJour, BROKKR, PROGRAMME } from './aides';

/** LE KINÉ PROGRAMME SES LIGNES, sur l'athlète qu'il suit — et lit celles du coach.
 *
 *  Le troisième rôle traverse pour de vrai : compte émulateur `e2e-kine`,
 *  déclaré dans `kines` et lié à l'athlète de test par `athletes.kine_uid` —
 *  c'est le LIEN qui ouvre, pas le rôle. Le kiné d'un AUTRE athlète n'aurait rien.
 *
 *  Une ligne `rehab` est à lui, les autres au coach (`perimetre.NATURES_PAR_ROLE`,
 *  brokkr) : il écrit la sienne, le serveur lui refuse celle du coach. La
 *  charpente du programme est au coach ; créer la semaine suivante lui reste.
 *
 *  Les deux moitiés se testent différemment, comme pour l'athlète :
 *   - l'ENTRÉE et l'AFFORDANCE passent par l'interface ;
 *   - le DROIT lui-même par l'API brute — une affordance visible ne prouve pas
 *     que le serveur suit, et c'est justement le décalage qu'on veut interdire.
 */
test.afterEach(nettoyer);

test('le kiné entre, voit le programme de son athlète, et y écrit SES lignes', async ({ page }) => {
  // Une ligne du coach, et une ligne KINÉ — posées par le coach, qui duplique
  // ou génère des semaines entières sans en changer les natures.
  await poserUnMacro([
    { name: 'SQUAT', sets: '5', reps: '3', weight: '100' },
    { name: 'CURL BICEPS', kind: 'rehab', sets: '3', reps: '12', weight: '5' },
  ], { datesDeS1: { debut: '2026-09-07', fin: '2026-09-13' } });   // exigées pour ajouter une semaine
  // La semaine aussi est datée : sans dates, celle du kiné ne pourrait pas
  // attendre la semaine du coach (409 `semaine_non_alignable`).
  const datee = await fetch(`${BROKKR}/programs/${PROGRAMME}/weeks/${(await arbre()).macros[0].blocks[0].weeks[0].id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${await jeton()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate: '2026-09-07', endDate: '2026-09-13' }),
  });
  expect(datee.status).toBe(200);

  await seConnecter(page, KINE);

  // Son athlète est dans l'en-tête (la liste vient de /athletes/suivis). Il n'en
  // suit qu'un : le sélecteur est alors un nom qui ouvre son espace (constat 07).
  //
  // ⚠️ INSENSIBLE À LA CASSE (refonte des écrans, 09/2026) : la sidebar NORMALISE la casse à
  // l'affichage — « WILLI LAGACHETTE » y devient « Willi Lagachette », parce que
  // 16 prénoms sur 67 sont saisis tout en capitales en production et criaient
  // dans la colonne. Le compte de harnais « Athlète E2E » y devient donc
  // « Athlète E2e ». C'est la CASSE qui n'est plus garantie, pas le nom : la
  // spec cesse de l'exiger, et continue de garder ce qui compte — que cet
  // athlète-là soit bien dans la barre.
  await expect(page.getByRole('button', { name: /Athlète E2E/i }).first())
    .toBeVisible({ timeout: 10_000 });

  await page.goto('/training');
  // ⚠️ LA SÉANCE EST DÉPLIÉE D'OFFICE (refonte des écrans, 09/2026). Elle s'ouvrait par un clic sur
  // son en-tête ; le repli a disparu avec la cascade — une seule séance est à
  // l'écran (le bandeau la choisit quand il y en a plusieurs), et la replier ne
  // laissait qu'un titre au-dessus du vide. Le nom n'est plus un bouton : on
  // attend qu'il soit là, on ne le clique plus.
  await expect(page.getByText(/^Lundi/).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('SQUAT').first()).toBeVisible({ timeout: 10_000 });

  // L'AFFORDANCE D'ÉCRITURE EST LÀ, et c'est la SIENNE : le mode Kiné lui est
  // offert, pas le mode Coach — il ne coache pas cet athlète.
  await expect(page.getByRole('button', { name: 'Kiné', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Coach', exact: true })).toHaveCount(0);

  // …et le serveur suit. Deux grains : la LIGNE et la STRUCTURE.
  const t = await jeton(KINE);
  const { macros } = await arbre();
  const semaine = macros[0].blocks[0].weeks[0];
  const lignes = (semaine.sessions?.[0]?.exercises ?? []) as { id?: string; name?: string; kind?: string | null }[];
  // SA ligne est rendue EN TÊTE de séance : le bloc du kiné se fait avant celui du coach.
  expect(lignes.map(l => l.name)).toEqual(['CURL BICEPS', 'SQUAT']);
  const [sienne, duCoach] = lignes;
  const patch = (chemin: string, corps: unknown) =>
    fetch(`${BROKKR}/programs/${PROGRAMME}${chemin}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    }).then(r => r.status);
  expect(await patch(`/exercises/${sienne.id}`, { weight: '999' })).toBe(200);
  // MUTATION QUI ROUGIT : `refuser_la_nature` retiré de `patch_exercise` — 200.
  expect(await patch(`/exercises/${duCoach.id}`, { weight: '999' })).toBe(403);
  // LA CHARPENTE EST AU COACH : le nom d'une semaine ne se change pas de sa main.
  // MUTATION QUI ROUGIT : `PROGRAMMEURS` au lieu de `coach` dans `refuser_hors_perimetre`.
  expect(await patch(`/weeks/${semaine.id}`, { name: 'par le kiné' })).toBe(403);
  // …ni ne la CRÉE : il prolonge SES lignes, et sans semaine du coach elles
  // attendent la sienne, à leur date (`semaines_kine_en_attente`).
  const suivante = await fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${macros[0].blocks[0].id}/next-week`, {
    method: 'POST', headers: { Authorization: `Bearer ${t}` },
  });
  expect(suivante.status).toBe(201);
  expect(await suivante.json()).toEqual({ plannedStart: '2026-09-14' });

  // L'EFFET, pas seulement le code : un 200 qui n'écrit rien passerait sinon.
  const relu = await arbre();
  expect(relu.macros[0].blocks[0].weeks).toHaveLength(1);
  expect(colonne(`SELECT debut FROM semaines_kine_en_attente WHERE program_id = '${PROGRAMME}'`)).toBe('2026-09-14');
  const semaineRelue = relu.macros[0].blocks[0].weeks[0];
  expect(semaineRelue.name).not.toBe('par le kiné');
  expect(semaineRelue.sessions?.[0]?.exercises?.map(l => l.weight)).toEqual(['999', '100']);
});

test('le kiné génère SES lignes dans la semaine que le coach a déjà générée', async ({ page }) => {
  /** CHACUN GÉNÈRE SES LIGNES (brokkr, `generate-week`). La semaine 1 du coach
   *  est celle qui vient : c'est aussi celle où le bloc du kiné démarre.
   *
   *  Le décor passe par l'API ; le GESTE du kiné — son bouton « Démarrer mon
   *  bloc », en mode Kiné — par l'interface, et la preuve par `GET /training`.
   *
   *  MUTATIONS QUI ROUGISSENT : la génération refusée dès que la semaine porte
   *  une séance (brokkr) ; le bouton grisé pour la même raison (`canGenerate`). */
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  const duCoach = {
    daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }],
    selectedPrincipaux: ['SQUAT'],
    principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count', weight: '100' }],
    accessories: [],
    // La semaine qui vient : celle où le bloc du kiné démarre, PAR LES DATES.
    s1StartDate: semaineDuJour(1).debut,
    s1EndDate: semaineDuJour(1).fin,
  };
  await poserUneBase(bloc.id, duCoach);
  const appeler = async (compte: { sub: string; email?: string } | undefined, methode: string, chemin: string, corps?: unknown) =>
    fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${await jeton(compte)}`, 'Content-Type': 'application/json' },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    }).then(r => r.status);
  // Le kiné pose SA ligne dans la trame : le reste du corps n'est pas à lui, et ne s'écrit pas.
  expect(await appeler(KINE, 'PUT', '/base', { base: { ...duCoach, accessories: [
    { name: 'CURL BICEPS', kind: 'rehab', day: 'J1', variant: [], sets: '3', reps: '12' }] } })).toBe(200);

  const lignesDeS1 = async () => {
    const seances = (await arbre()).macros[0]?.blocks[0]?.weeks[0]?.sessions ?? [];
    return seances.map(s => ({ nom: s.name, lignes: s.exercises.map(e => e.name) }));
  };
  // Le coach génère le premier : sa ligne, SANS celle du kiné que la trame porte.
  expect(await appeler(undefined, 'POST', '/generate-week')).toBe(201);
  expect(await lignesDeS1()).toEqual([{ nom: 'J1', lignes: ['SQUAT'] }]);

  await seConnecter(page, KINE);
  await page.goto('/training');
  await page.getByRole('button', { name: 'Kiné', exact: true }).click();
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: 'Démarrer mon bloc' }).click();

  // Sa ligne a rejoint la séance du coach, en tête ; celle du coach n'a pas bougé.
  await expect.poll(lignesDeS1, { timeout: 10_000 }).toEqual([{ nom: 'J1', lignes: ['CURL BICEPS', 'SQUAT'] }]);
});

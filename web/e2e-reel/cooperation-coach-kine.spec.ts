import { expect, test } from '@playwright/test';
import {
  BROKKR, KINE, PROGRAMME, arbre, jeton, modeCoach, nettoyer, poserUnMacro, poserUneBase, seConnecter, semaineDuJour,
} from './aides';

/** LE COACH ET LE KINÉ SUR LA MÊME SEMAINE — deux comptes distincts, un athlète.
 *
 *  Chacun a sa part de la trame, la génère et la reporte quand il veut ; rien de
 *  ce que fait l'un ne touche aux lignes de l'autre (brokkr : `natures_visees`,
 *  `generate-week`, `alignement_semaine._report`).
 *
 *  `kine.spec.ts` traverse l'ordre « le coach génère, puis le kiné par son
 *  bouton ». Ici, l'ordre INVERSE — le kiné d'abord : sa semaine n'existe pas,
 *  son bloc est PRÉVU ; le coach la génère par SON bouton, et le bloc s'y pose —
 *  puis la suite de la vie de la semaine : chacun retouche sa trame et la
 *  reporte. Le témoin est l'IDENTITÉ de la ligne de l'autre : une ligne recréée
 *  porterait le même nom et passerait pour intacte.
 *
 *  MUTATIONS QUI ROUGISSENT : `generate-week` du coach sans la pose du bloc prévu
 *  (la séance n'a que le squat) ; le report sans la portée, qui retire ou
 *  réécrit la ligne de l'autre. */
test.afterEach(nettoyer);

type Compte = { sub: string; email?: string } | undefined;
type Ligne = { id?: string; name?: string; sets?: string; reps?: string };

const DU_COACH = {
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }],
  selectedPrincipaux: ['SQUAT'],
  principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '5', reps: '5', repsUnit: 'count', weight: '100' }],
  accessories: [],
  // La semaine qui vient : celle où le bloc du kiné démarre, PAR LES DATES.
  s1StartDate: semaineDuJour(1).debut,
  s1EndDate: semaineDuJour(1).fin,
};
const DU_KINE = { name: 'CURL BICEPS', kind: 'rehab', day: 'J1', variant: [], sets: '3', reps: '12' };

test('le kiné génère d’abord, le coach ensuite, puis chacun reporte sa trame sans toucher à l’autre', async ({ page }) => {
  await poserUnMacro([], { sansSemaine: true });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, DU_COACH);
  const appeler = async (compte: Compte, methode: string, chemin: string, corps?: unknown) =>
    fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${await jeton(compte)}`, 'Content-Type': 'application/json' },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    }).then(r => r.status);
  const semaine1 = async () => {
    const seances = (await arbre()).macros[0]?.blocks[0]?.weeks[0]?.sessions ?? [];
    return seances.map(s => ({ nom: s.name, lignes: s.exercises as Ligne[] }));
  };
  const resume = async () => (await semaine1()).map(s => ({
    nom: s.nom, lignes: s.lignes.map(l => `${l.name} ${l.sets ?? ''}×${l.reps ?? ''}`) }));

  // 1. LE KINÉ D'ABORD : sa part de la trame, puis son bloc — la semaine
  //    n'existe pas, il ne la crée pas : son bloc est prévu à sa date.
  expect(await appeler(KINE, 'PUT', '/base', { base: { ...DU_COACH, accessories: [DU_KINE] } })).toBe(200);
  expect(await appeler(KINE, 'POST', '/generate-week')).toBe(201);
  expect(await resume()).toEqual([]);

  // 2. LE COACH ENSUITE, PAR SON BOUTON : la semaine naît, et le bloc du kiné
  //    s'y pose dans la même écriture, sa ligne en tête.
  await seConnecter(page);
  await page.goto('/training');
  await modeCoach(page);
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();
  await page.getByRole('button', { name: 'Générer la semaine 1' }).click();
  await expect.poll(resume, { timeout: 10_000 }).toEqual([
    { nom: 'J1', lignes: ['CURL BICEPS 3×12', 'SQUAT 5×5'] }]);
  const [{ id: duKine }, duCoach] = (await semaine1())[0].lignes;

  // À l'écran du coach : le bloc du kiné se lit, replié, sans un champ.
  const blocDuKine = page.locator('[data-lignes-de-l-autre="kine"]').first();
  await expect(blocDuKine.locator('summary')).toBeVisible({ timeout: 10_000 });
  await blocDuKine.locator('summary').click();
  await expect(blocDuKine.getByText('CURL BICEPS')).toBeVisible();
  await expect(blocDuKine.locator('input, select, textarea, button')).toHaveCount(0);

  // 3. LE KINÉ AJOUTE UNE LIGNE À LA MAIN dans la séance, hors de toute trame.
  const seance = (await arbre()).macros[0].blocks[0].weeks[0].sessions?.[0]?.id;
  const ajout = await fetch(`${BROKKR}/programs/${PROGRAMME}/sessions/${seance}/exercises`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await jeton(KINE)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'LEG CURL', kind: 'rehab' }),
  });
  expect(ajout.status).toBe(201);

  // 4. LE COACH RETOUCHE SA TRAME ET LA REPORTE. Le report rend SES lignes égales
  //    à sa trame : la ligne que le kiné a ajoutée à la main, qu'aucune trame ne
  //    génère, reste là.
  const retouchee = { ...DU_COACH, principles: [{ ...DU_COACH.principles[0], sets: '4' }] };
  expect(await appeler(undefined, 'PUT', '/base', { base: retouchee, alignWeek: true })).toBe(200);
  expect((await resume())[0].lignes).toEqual(['CURL BICEPS 3×12', 'LEG CURL ×', 'SQUAT 4×5']);
  const aLaMain = (await semaine1())[0].lignes[1].id;

  // 5. LE KINÉ RETOUCHE LA SIENNE — il y inscrit sa ligne ajoutée à la main — ET
  //    LA REPORTE : la ligne du coach ne bouge pas.
  expect(await appeler(KINE, 'PUT', '/base', {
    base: { ...retouchee, accessories: [{ ...DU_KINE, reps: '15' }, { ...DU_KINE, name: 'LEG CURL', reps: '10' }] },
    alignWeek: true })).toBe(200);
  expect((await resume())[0].lignes).toEqual(['CURL BICEPS 3×15', 'LEG CURL 3×10', 'SQUAT 4×5']);

  // Deux reports plus tard, ce sont toujours les MÊMES lignes.
  expect((await semaine1())[0].lignes.map(l => l.id)).toEqual([duKine, aLaMain, duCoach.id]);
});

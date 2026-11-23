import { expect, test } from '@playwright/test';
import {
  arbre, BROKKR, colonne, jeton, modeCoach, nettoyer, poserUnMacro, poserUneBase, PROGRAMME, S1_DATEE, seConnecter,
} from './aides';

/** LA TRAME RETOUCHÉE APRÈS LA GÉNÉRATION, ET LA SEMAINE 1 QUI LA REJOINT.
 *
 *  Ce que cette spec garde, et que rien d'autre ne traverse :
 *
 *   1. L'ANNONCE. L'aperçu de l'éditeur dit ce que la retouche change à la
 *      semaine qui existe — une ligne « venue » d'une autre séance, une ligne
 *      retirée — et c'est brokkr qui le calcule (`week-diff`).
 *   2. LE REPORT. « Reporter sur la semaine 1 » écrit la trame ET réaligne la
 *      semaine dans la même requête. La ligne déplacée est la MÊME ligne : son
 *      identité est lue en base, pas dans la réponse de l'API.
 *
 *  ⚠️ ELLE NE PASSE PAS PAR LA RÉDACTION ASSISTÉE : le harnais n'a pas de clé, et
 *  la zone « Décrire les changements » n'y existe donc pas. Ce qu'un modèle fait
 *  d'une description s'éprouve contre l'API (`scripts/eprouver_redacteur.py`) ;
 *  ici, la retouche est posée à la main et le reste du chemin est le vrai.
 */
test.afterEach(nettoyer);

const ligne = (name: string, extra: Record<string, unknown> = {}) =>
  ({ name, variant: [], sets: '3', reps: '8', repsUnit: 'count', ...extra });

const TRAME = {
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }, { day: 'J2', tiers: { DIPS: 1 } }],
  selectedPrincipaux: ['SQUAT', 'DIPS'],
  s1StartDate: S1_DATEE.debut, s1EndDate: S1_DATEE.fin,
  principles: [ligne('SQUAT', { tier: 1, weight: '100' }), ligne('DIPS', { tier: 1, weight: '20' })],
  accessories: [{ ...ligne('CURL'), day: 'J1', groupId: '' }, { ...ligne('LEG CURL'), day: 'J2', groupId: '' }],
};

/** Les DIPS passent au premier jour, le LEG CURL disparaît : le second jour se vide. */
const RETOUCHEE = {
  ...TRAME,
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1, DIPS: 1 } }, { day: 'J2', tiers: {} }],
  accessories: [TRAME.accessories[0]],
};

/** « séance:mouvement:identité » de chaque ligne de la semaine 1, dans l'ordre — lu en base. */
function lignesDeLaSemaine(blocId: string): string[] {
  return colonne(
    `SELECT s.name || ':' || e.name || ':' || e.id FROM training_exercises e
       JOIN training_sessions s ON s.id = e.session_id
       JOIN training_weeks w ON w.id = s.week_id
      WHERE w.block_id = '${blocId}' ORDER BY s.position, e.position`,
  ).split('\n').filter(Boolean);
}

test('la grille annonce le report, puis « Reporter » réaligne la semaine 1 sans recréer ses lignes', async ({ page }) => {
  await poserUnMacro([], { sansSemaine: true, datesDeS1: S1_DATEE });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, TRAME);
  const genere = await fetch(`${BROKKR}/programs/${PROGRAMME}/blocks/${bloc.id}/generate-week`, {
    method: 'POST', headers: { Authorization: `Bearer ${await jeton()}` },
  });
  expect(genere.status).toBe(201);
  const avant = lignesDeLaSemaine(bloc.id);
  expect(avant.map(l => l.split(':').slice(0, 2).join(':'))).toEqual(['J1:SQUAT', 'J1:CURL', 'J2:DIPS', 'J2:LEG CURL']);
  const dips = avant[2].split(':')[2];

  // La retouche arrive APRÈS la génération, sans report : la semaine ne bouge pas.
  await poserUneBase(bloc.id, RETOUCHEE);
  expect(lignesDeLaSemaine(bloc.id)).toEqual(avant);

  await seConnecter(page);
  await page.goto('/training');
  await modeCoach(page);
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();

  const apercu = page.locator('article[aria-label^="Aperçu"]');
  await expect(apercu).toContainText(/venu de J2|moved from J2/, { timeout: 10_000 });
  await expect(apercu).toContainText(/retiré|removed/);
  await apercu.screenshot({ path: 'test-results/ecart-de-trame.png' });

  const reporter = page.getByRole('button', { name: /Reporter sur la semaine 1|Carry over to week 1/ });

  // RIEN NE S'ÉCRIT SANS UN OUI SUR LE RÉSUMÉ. Le dialogue dit chaque changement ;
  // « Annuler » laisse la semaine telle qu'elle était.
  await reporter.click();
  const resume = page.getByRole('dialog');
  await expect(resume).toContainText(/Appliquer ces changements|Apply these changes/);
  await expect(resume).toContainText('→ DIPS : J2 → J1');
  await expect(resume).toContainText('− J2 · LEG CURL');
  await resume.screenshot({ path: 'test-results/resume-a-valider.png' });
  await resume.getByRole('button', { name: /Annuler|Cancel/ }).click();
  await expect(resume).toHaveCount(0);
  expect(lignesDeLaSemaine(bloc.id)).toEqual(avant);

  await reporter.click();
  await page.getByRole('dialog').getByRole('button', { name: /^Appliquer$|^Apply$/ }).click();
  // L'écart est vide une fois la semaine réalignée : le bouton n'a plus lieu d'être.
  await expect(reporter).toHaveCount(0, { timeout: 10_000 });
  await expect(apercu).not.toContainText(/venu de J2|moved from J2/);

  const apres = lignesDeLaSemaine(bloc.id);
  expect(apres.map(l => l.split(':').slice(0, 2).join(':'))).toEqual(['J1:SQUAT', 'J1:DIPS', 'J1:CURL']);
  // La ligne de DIPS a changé de séance en gardant son identité.
  expect(apres[1].split(':')[2]).toBe(dips);
});

import { expect, test } from '@playwright/test';
import {
  arbre, colonne, modeCoach, nettoyer, poserUnMacro, poserUneBase, S1_DATEE, seConnecter,
} from './aides';

/** L'ÉCHANGE AUTOUR D'UNE PROPOSITION : CHAQUE MESSAGE LA RETOUCHE.
 *
 *  Ce que cette spec garde, et que rien d'autre ne traverse : l'ÉDITEUR. Au
 *  deuxième message, il envoie à brokkr la trame PROPOSÉE — pas son brouillon —
 *  et les tours déjà joués ; après « Abandonner », il repart du brouillon, sans
 *  passé. Une faute ici est muette : la requête part, une réponse revient, et le
 *  coach voit sa première demande disparaître de la grille.
 *
 *  ⚠️ LE MODÈLE EST REMPLACÉ, ET LUI SEUL. Le harnais n'a pas de clé : la route
 *  `proposal` est interceptée et rend une proposition écrite d'avance, et
 *  `week-diff` — jouée par le VRAI brokkr — est seulement annoncée « brique
 *  allumée ». Ce qu'un modèle fait d'un échange s'éprouve contre l'API
 *  (`scripts/eprouver_redacteur.py`).
 */
test.afterEach(nettoyer);

const ligne = (name: string, extra: Record<string, unknown> = {}) =>
  ({ name, variant: [], sets: '3', reps: '8', repsUnit: 'count', ...extra });

const TRAME = {
  daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }, { day: 'J2', tiers: { DIPS: 1 } }],
  selectedPrincipaux: ['SQUAT', 'DIPS'],
  s1StartDate: S1_DATEE.debut, s1EndDate: S1_DATEE.fin,
  principles: [ligne('SQUAT', { tier: 1, weight: '100' }), ligne('DIPS', { tier: 1, weight: '20' })],
  accessories: [{ ...ligne('CURL'), day: 'J1', groupId: '' }],
};

const QUESTION = 'Combien de séries pour le leg curl ?';

type Ligne = Record<string, unknown>;
type Corps = { text: string; base: { accessories: Ligne[] } & Record<string, unknown>; previous: unknown[] };

const legCurl = (corps: Corps) => corps.base.accessories.filter(a => a.name === 'LEG CURL');

test('le deuxième message retouche la proposition, et « Abandonner » referme l’échange', async ({ page }) => {
  await poserUnMacro([], { sansSemaine: true, datesDeS1: S1_DATEE });
  const bloc = (await arbre()).macros[0].blocks[0];
  await poserUneBase(bloc.id, TRAME);

  await seConnecter(page);
  // ⚠️ Les interceptions se posent APRÈS la connexion : une route sur la page
  // en change le chargement, et la popup de l'émulateur y est sensible.
  await page.route('**/base/week-diff', async route => {
    const reponse = await route.fetch();
    await route.fulfill({ response: reponse, json: { ...(await reponse.json()), canPropose: true } });
  });
  // Le faux rédacteur : au premier tour il ajoute un leg curl et pose une
  // question ; ensuite il passe à 4 séries le leg curl qu'on lui RENVOIE.
  const recus: Corps[] = [];
  await page.route('**/base/proposal', async route => {
    const corps = route.request().postDataJSON() as Corps;
    recus.push(corps);
    const deja = legCurl(corps).length > 0;
    const accessoires = deja
      ? corps.base.accessories.map(a => a.name === 'LEG CURL' ? { ...a, sets: '4' } : a)
      : [...corps.base.accessories, { ...corps.base.accessories[0], id: '', name: 'LEG CURL' }];
    await route.fulfill({ json: {
      base: { ...corps.base, accessories: accessoires },
      remarks: deja ? [] : [QUESTION], unknownMovements: [],
    } });
  });

  await page.goto('/training');
  await modeCoach(page);
  await page.getByRole('button', { name: /Éditer la BASE|Edit the block template/ }).click();

  const apercu = page.locator('article[aria-label^="Aperçu"]');
  await page.getByLabel(/Décrire les changements|Describe the changes/).fill('ajoute du leg curl le premier jour');
  await page.getByRole('button', { name: /^(Proposer|Propose)$/ }).click();
  const echange = page.getByRole('log');
  await expect(echange).toContainText('ajoute du leg curl le premier jour');
  await expect(echange).toContainText(QUESTION);
  await expect(apercu).toContainText(/ajouté|added/, { timeout: 10_000 });

  // LE DEUXIÈME MESSAGE : la proposition part, avec ce qui s'est dit.
  await page.getByLabel(/Corriger ou compléter|Correct or add/).fill('4 séries');
  await page.getByRole('button', { name: /^(Envoyer|Send)$/ }).click();
  await expect(echange).toContainText('4 séries');
  expect(legCurl(recus[0])).toHaveLength(0);
  expect(legCurl(recus[1])).toHaveLength(1);
  expect(recus[1].previous).toEqual([{ text: 'ajoute du leg curl le premier jour', remarks: [QUESTION] }]);
  await expect(apercu).toContainText(/ajouté|added/, { timeout: 10_000 });
  await echange.locator('..').screenshot({ path: 'test-results/echange-de-trame.png' });

  // ABANDONNER referme l'échange : la demande suivante repart du brouillon, sans passé.
  await page.getByRole('button', { name: /^(Abandonner|Discard)$/ }).click();
  await page.getByLabel(/Décrire les changements|Describe the changes/).fill('autre chose');
  await page.getByRole('button', { name: /^(Proposer|Propose)$/ }).click();
  await expect(page.getByRole('log')).toContainText('autre chose');
  expect(legCurl(recus[2])).toHaveLength(0);
  expect(recus[2].previous).toEqual([]);

  // Rien n'a été écrit : la trame en base porte toujours son seul accessoire.
  expect(colonne(`SELECT count(*) FROM training_base_accessories WHERE block_id = '${bloc.id}'`)).toBe('1');
});

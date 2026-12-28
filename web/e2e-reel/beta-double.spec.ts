import { expect } from '@playwright/test';

import { arbre, COACH, COACH_ATHLETE, colonne, nettoyerLeProgramme, poserUnMacro, PROGRAMME_DOUBLE } from './aides';
import { choisirAuMenu, confirmer, geste, ouvrir, sansEcrire, test } from './beta-aides';

/** LE COACH QUI S'ENTRAÎNE, dans la bêta : ses deux regards écrivent sur la même ligne,
 *  chacun ses colonnes. Et le plateau, le macrocycle, la page publique. */

test('le même compte prescrit en coach et note en athlète, sans mélanger les deux', async ({ page, garde }) => {
  garde.apres(() => nettoyerLeProgramme(PROGRAMME_DOUBLE, COACH_ATHLETE));
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100' }], { programme: PROGRAMME_DOUBLE, compte: COACH_ATHLETE });
  const ligne = async () => {
    const x = (await arbre(PROGRAMME_DOUBLE, COACH_ATHLETE)).macros[0].blocks[0].weeks[0].sessions![0].exercises[0] as Record<string, unknown>;
    return { sets: x.sets, weight: x.weight, ressenti: x.feltRPE ?? null, fait: x.weightDone ?? null };
  };
  await ouvrir(page, COACH_ATHLETE, '/training', { mode: 'coach' });
  const series = page.getByLabel('Séries, Squat', { exact: true });
  await series.fill('4');
  await series.blur();
  await expect.poll(ligne).toEqual({ sets: '4', weight: '100', ressenti: null, fait: null });

  await ouvrir(page, COACH_ATHLETE, '/training', { mode: 'athlete' });
  await expect(page.getByLabel('Séries, Squat', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^RPE 8$|^8$/ }).first().click();
  await expect.poll(ligne).toEqual({ sets: '4', weight: '100', ressenti: '8', fait: null });
});

test('macrocycle : créer, renommer, supprimer le nouveau laisse l’ancien entier', async ({ page, garde }) => {
  // Le bloc qu'on vient de supprimer se relit une dernière fois.
  garde.tolerer(/GET .*\/content → 404/);
  await poserUnMacro([{ name: 'SQUAT', sets: '3', reps: '5', weight: '100' }]);
  await ouvrir(page, COACH, '/training');
  const menu = page.getByRole('button', { name: 'Macrocycle', exact: true });
  await geste(() => choisirAuMenu(page, menu, 'Nouveau macrocycle'), { '+ macro M2': {}, '+ bloc B1': { name: null } });
  await expect(menu).toHaveText(/Macro 2/);
  await geste(async () => {
    await choisirAuMenu(page, menu, 'Renommer');
    await page.getByRole('dialog').getByRole('textbox').fill('Prépa mai');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  }, { 'macro M2': { name: [null, 'Prépa mai'] } });
  await sansEcrire(async () => { await choisirAuMenu(page, menu, 'Supprimer'); await page.getByRole('dialog').or(page.getByRole('alertdialog')).getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await choisirAuMenu(page, menu, 'Supprimer'); await confirmer(page, 'Supprimer'); }, { '- macro M2': {}, '- bloc B1': {} });
});

test('au plateau : annoncer puis juger n’écrit que l’essai ouvert', async ({ page, garde }) => {
  const VIDER = "DELETE FROM competitions WHERE name = 'E2E Plateau'";
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  colonne(`WITH c AS (INSERT INTO competitions (legacy_id, created_by, name, start_date, end_date, max_attempts, structure, reglement) VALUES ('e2e-beta-plateau', 'e2e-coach', 'E2E Plateau', current_date, current_date, 3, 'french-forge', 'fnsl') RETURNING id),
    m AS (INSERT INTO competition_movements (competition_id, movement, position) SELECT id, x, p FROM c, (VALUES ('SQUAT', 0)) v(x, p) RETURNING id, competition_id),
    p AS (INSERT INTO competition_participants (competition_id, name, gender, bodyweight_kg) SELECT id, n, 'M', 72 FROM c, (VALUES ('Alpha'), ('Bravo')) v(n) RETURNING id, name)
    INSERT INTO competition_attempts (participant_id, movement_id, attempt_index, weight_kg, weight_pessimistic, weight_realistic, weight_optimistic)
    SELECT p.id, m.id, i, 0, 140, 150, 160 FROM p, m, generate_series(1, 3) i`);
  const essais = () => colonne(`SELECT string_agg(p.name||a.attempt_index||' '||coalesce(a.weight_kg::float::text, '-')||' '||coalesce(a.result::text, '-'), ', ' ORDER BY p.name, a.attempt_index)
    FROM competition_attempts a JOIN competition_participants p ON p.id = a.participant_id WHERE p.competition_id = (SELECT id FROM competitions WHERE legacy_id = 'e2e-beta-plateau') AND (a.weight_kg > 0 OR a.result IS NOT NULL)`);
  await ouvrir(page, COACH, '/competitions/e2e-beta-plateau');
  await page.getByRole('group', { name: 'Vue' }).getByRole('button', { name: 'Plateau', exact: true }).click();
  await page.getByRole('button', { name: 'Alpha', exact: true }).click();
  const carte = page.getByRole('region', { name: 'Alpha' });
  await carte.getByRole('button', { name: /Réaliste/ }).click();
  await expect.poll(essais).toBe('Alpha1 150 -');
  await carte.getByRole('button', { name: 'Validé' }).click();
  await expect.poll(essais).toBe('Alpha1 150 rep');
  // La carte ne passe pas d'elle-même au suivant : le verdict d'après tomberait sur un autre athlète.
  await expect(carte).toBeVisible();
});

test('ma page publique : ce qu’on n’a pas touché reste écrit', async ({ page, garde }) => {
  const VIDER = "DELETE FROM coach_profiles WHERE coach_uid = 'e2e-coach'";
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  colonne("INSERT INTO coach_profiles (coach_uid, slug, bio, langues) VALUES ('e2e-coach', 'coach-e2e', 'Ma bio', '{fr}')");
  await ouvrir(page, COACH, '/ma-page');
  await expect(page.getByLabel('Bio')).toHaveValue('Ma bio', { timeout: 15_000 });
  await page.getByLabel('Une ligne sur toi').fill('Street lifting');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => colonne("SELECT slug||'/'||accroche||'/'||bio||'/'||langues::text||'/'||coalesce(instagram, '-') FROM coach_profiles WHERE coach_uid = 'e2e-coach'"))
    .toBe('coach-e2e/Street lifting/Ma bio/{fr}/-');
});

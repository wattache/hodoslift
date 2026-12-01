import { expect, test } from '@playwright/test';
import { ATHLETE, arbre, nettoyer, poserUnMacro, seConnecter } from './aides';

/** L'ATHLÈTE NOTE SA SÉANCE ENTIÈRE, exercices du kiné compris.
 *
 *  Une ligne `rehab` est au kiné assigné, et le coach n'y écrit rien
 *  (`perimetre.refuser_la_nature`). Le réalisé échappe à cette règle : il n'a pas
 *  de nature, l'athlète rapporte tout ce qu'il a fait. Sans l'exception, il ne
 *  pourrait plus noter ce que son kiné lui prescrit — et rien à l'écran ne le
 *  dirait avant l'échec de l'écriture.
 */
test.afterEach(nettoyer);

test('l’athlète note son réalisé sur la ligne du coach ET sur celle du kiné', async ({ page }) => {
  await poserUnMacro([
    { name: 'SQUAT', sets: '5', reps: '3', weight: '100' },
    { name: 'CURL BICEPS', kind: 'rehab', sets: '3', reps: '12', weight: '5' },
  ]);

  await seConnecter(page, ATHLETE);
  await page.goto('/training');
  await expect(page.getByText(/^Lundi/).first()).toBeVisible({ timeout: 15_000 });

  // Les deux lignes, dans l'ordre de l'écran : le kiné d'abord. Un seul panneau
  // de saisie est ouvert à la fois : on les remplit l'un après l'autre.
  const notes = page.getByTitle('Ajouter une note');
  await expect(notes).toHaveCount(2);
  for (const [rang, valeur] of [[0, '11'], [1, '4']] as const) {
    await notes.nth(rang).click();
    const reps = page.getByLabel('Rép. réelles');
    await expect(reps).toHaveCount(1);
    await reps.fill(valeur);
    await reps.blur();
    await page.waitForTimeout(600);
  }
  await page.waitForTimeout(1200);            // le debounce d'écriture est à 400 ms

  await expect.poll(async () => {
    const lignes = (await arbre()).macros[0]?.blocks[0]?.weeks[0]?.sessions?.[0]?.exercises ?? [];
    return Object.fromEntries(lignes.map(l => [l.name, l.repsDone ?? null]));
  }, { timeout: 10_000 }).toEqual({ 'CURL BICEPS': '11', SQUAT: '4' });
});

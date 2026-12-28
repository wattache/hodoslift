import { expect, type Locator } from '@playwright/test';

import { arbre, ATHLETE, BROKKR, colonne, jeton, jourLocal, KINE, poserUneBase, poserUnMacro, S1_DATEE } from './aides';
import { confirmer, daterLaSemaine1, geste, ouvrir, sansEcrire, test } from './beta-aides';

/** LE SUIVI KINÉ, dans la bêta : de la donnée de santé. L'athlète déclare et note,
 *  son kiné lit et écrit ses lignes, ses notes et ses bilans, et rien d'autre. */

const JOUR = jourLocal();
const FICHE = "(SELECT id FROM athletes WHERE legacy_id = 'e2e-athlete')";
const VIDER = `DELETE FROM douleurs WHERE athlete_id = ${FICHE}; DELETE FROM kine_notes WHERE athlete_id = ${FICHE}; DELETE FROM bilans WHERE athlete_id = ${FICHE}`;

async function api(methode: string, chemin: string, corps: unknown, compte = ATHLETE) {
  const r = await fetch(`${BROKKR}${chemin}`, {
    method: methode, headers: { Authorization: `Bearer ${await jeton(compte)}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
  });
  expect(r.ok, `${methode} ${chemin} → ${r.status}`).toBe(true);
  return r.json() as Promise<{ id: string }>;
}
async function uneDouleur(jour: string, intensite: number) {
  const { id } = await api('POST', '/athletes/e2e-athlete/douleurs', { nom: 'Mon dos', zones: ['erector-spinae:gauche'] });
  await api('PUT', `/athletes/e2e-athlete/douleurs/${id}/logs/${jour}`, { intensite, commentaire: null });
}
/** Touche une zone là où elle est pleine : le milieu d'un tracé en deux morceaux tombe à côté. */
async function toucher(corps: Locator, code: string) {
  const zone = corps.locator(`[data-z="${code}"]`).first();
  await zone.scrollIntoViewIfNeeded();
  // « Modifier les zones » fait défiler jusqu'au corps : on attend qu'il soit arrivé.
  let y = NaN;
  await expect.poll(async () => { const avant = y; y = (await zone.boundingBox())!.y; return y === avant; }, { intervals: [150] }).toBe(true);
  const p = await zone.evaluate(e => {
    const t = e as unknown as SVGPathElement;
    const m = t.getScreenCTM()!;
    const b = t.getBBox();
    for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
      const q = new DOMPoint(b.x + (b.width * i) / 20, b.y + (b.height * j) / 20);
      const s = q.matrixTransform(m);
      const [x, y] = [Math.round(s.x), Math.round(s.y)];
      // En pleine zone, pas sur son bord : la souris tombe sur un pixel entier.
      if ([[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dy]) => document.elementFromPoint(x + dx, y + dy) === t)) return { x, y };
    }
    return null;
  });
  expect(p, `rien à toucher sur ${code}`).not.toBeNull();
  await corps.page().mouse.click(p!.x, p!.y);
}
const HIER = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return jourLocal(d); })();

test('l’athlète déclare une douleur en touchant le corps', async ({ page, garde }) => {
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  await ouvrir(page, ATHLETE, '/kine');
  await toucher(page.getByRole('group', { name: 'Corps de face' }), 'knees:droite');
  await geste(async () => {
    await page.getByPlaceholder('Mon épaule, la tendinite…').fill('Genou qui tire');
    await page.getByRole('button', { name: /Suivre cette douleur/ }).click();
  }, {
    '+ douleur douleur/Genou qui tire': { nom: 'Genou qui tire', fin: null },
    '+ zone zone knees:droite': {},
    [`+ releve relevé du ${JOUR}`]: { intensite: 3, commentaire: null },
  });
});

test('la note du jour s’écrit au toucher, se corrige, et garde hier intact', async ({ page, garde }) => {
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  await uneDouleur(HIER, 6);
  await ouvrir(page, ATHLETE, '/kine');
  const note = page.getByRole('group', { name: "Douleur aujourd'hui, Mon dos" });
  const DU_JOUR = `releve relevé du ${JOUR}`;
  await geste(() => note.getByRole('button', { name: '4 sur 10' }).click(), { [`+ ${DU_JOUR}`]: { intensite: 4, commentaire: null } });
  await geste(() => note.getByRole('button', { name: '2 sur 10' }).click(), { [DU_JOUR]: { intensite: [4, 2] } });
  await geste(async () => { await page.getByLabel('Commentaire', { exact: true }).fill('Mieux'); await page.getByLabel('Commentaire', { exact: true }).blur(); },
    { [DU_JOUR]: { commentaire: [null, 'Mieux'] } });
  await geste(() => page.getByRole('group', { name: 'Entraîné ce jour-là ?' }).getByRole('button', { name: 'Repos' }).click(), { [DU_JOUR]: { entrainement: [null, false] } });
  await geste(() => page.getByRole('button', { name: 'Ça ne fait plus mal' }).click(), { 'douleur douleur/Mon dos': { fin: [null, JOUR] } });
});

test('corriger les zones d’une douleur ne touche ni ses relevés ni son nom', async ({ page, garde }) => {
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  await uneDouleur(HIER, 6);
  await ouvrir(page, ATHLETE, '/kine');
  await page.getByRole('button', { name: 'Modifier les zones' }).click();
  const dos = page.getByRole('group', { name: 'Corps de dos' });
  await sansEcrire(() => toucher(dos, 'erector-spinae:droite'));
  await geste(() => page.locator('.feuille').getByRole('button', { name: 'Terminé' }).click(), { '+ zone zone erector-spinae:droite': {} });
});

test('le kiné lit la douleur sans pouvoir la noter ni la déclarer', async ({ page, garde }) => {
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  await uneDouleur(HIER, 6);
  await sansEcrire(async () => {
    await ouvrir(page, KINE, '/kine');
    await expect(page.getByRole('heading', { name: 'Mon dos' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.note10')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ça ne fait plus mal' })).toHaveCount(0);
    await expect(page.locator('.corpsf [role="button"]')).toHaveCount(0);
  });
});

test('les notes du kiné : ajouter, corriger, supprimer', async ({ page, garde }) => {
  colonne(VIDER); garde.apres(() => colonne(VIDER));
  await ouvrir(page, KINE, '/kine?vue=notes');
  await geste(async () => { await page.getByLabel('Nouvelle note').fill('Mobilité en baisse'); await page.getByRole('button', { name: 'Ajouter la note' }).click(); },
    { '+ note_kine note kiné': { contenu: 'Mobilité en baisse', kine_uid: 'e2e-kine' } });
  await geste(async () => {
    await page.getByRole('button', { name: /^Corriger la note/ }).click();
    await page.getByRole('dialog').getByRole('textbox').fill('Mobilité stable');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  }, { 'note_kine note kiné': { contenu: ['Mobilité en baisse', 'Mobilité stable'] } });
  const supprimer = page.getByRole('button', { name: /^Supprimer la note/ });
  await sansEcrire(async () => { await supprimer.click(); await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click(); });
  await geste(async () => { await supprimer.click(); await confirmer(page, 'Supprimer'); }, { '- note_kine note kiné': {} });
});

const MELEE = [
  { name: 'SQUAT', sets: '3', reps: '5', weight: '100' },
  { name: 'EXTERNAL ROTATION', sets: '3', reps: '15', kind: 'rehab' },
];
const DU_KINE = 'ligne B1/S1/Lundi/EXTERNAL ROTATION';

test('dans la séance, le kiné règle et supprime ses lignes ; celles du coach n’ont pas de case', async ({ page }) => {
  await poserUnMacro(MELEE, { datesDeS1: S1_DATEE });
  daterLaSemaine1();
  await ouvrir(page, KINE, '/training');
  const series = page.getByLabel('Séries, External rotation');
  await expect(series).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel(/, Squat$/)).toHaveCount(0);
  await geste(async () => { await series.fill('4'); await series.blur(); }, { [DU_KINE]: { sets: ['3', '4'] } });
  await page.getByRole('button', { name: 'Détail de External rotation' }).click();
  await geste(async () => { await page.locator('.more').getByRole('button', { name: 'Supprimer' }).click(); }, { [`- ${DU_KINE}`]: {} });
});

test('« Prévoir ma semaine » ne crée pas la semaine du coach : elle l’attend', async ({ page }) => {
  await poserUnMacro(MELEE, { datesDeS1: S1_DATEE });
  daterLaSemaine1();
  await ouvrir(page, KINE, '/training');
  await geste(() => page.getByRole('button', { name: 'Prévoir ma semaine' }).click(), { '+ semaine_kine semaine kiné du 2026-09-14': {} });
});

test('la trame du kiné ajoute ses exercices sans réécrire ceux du coach', async ({ page }) => {
  await poserUnMacro(MELEE, { datesDeS1: S1_DATEE });
  daterLaSemaine1();
  await poserUneBase((await arbre()).macros[0].blocks[0].id, {
    daySplit: [{ day: 'J1', tiers: { SQUAT: 1 } }, { day: 'J2', tiers: {} }, { day: 'J3', tiers: {} }], selectedPrincipaux: ['SQUAT'], granularity: {}, weeksPlanned: 4,
    s1StartDate: S1_DATEE.debut, s1EndDate: S1_DATEE.fin, principles: [{ name: 'SQUAT', tier: 1, variant: [], sets: '3', reps: '5', weight: '100' }],
    accessories: [{ name: 'DIPS', day: 'J1', variant: [], sets: '4', reps: '8' }],
  });
  await ouvrir(page, KINE, '/training');
  await page.getByRole('group', { name: 'Affichage' }).getByRole('button', { name: 'Trame' }).click();
  await expect(page.getByRole('heading', { name: 'Mes exercices' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel(/, (Squat|Dips)$/)).toHaveCount(0);
  // Ses exercices passent en tête du jour : celui du coach ne perd que son rang.
  await geste(async () => {
    await page.getByRole('button', { name: 'Ajouter un exercice, J1' }).click();
    await page.getByPlaceholder('Chercher un exercice').fill('external rotation');
    await page.locator('.pop').getByRole('button', { name: 'External rotation', exact: true }).click();
  }, { '+ renfo B1/trame/J1/EXTERNAL ROTATION': { kind: 'rehab', day: 'J1', position: 0 }, 'renfo B1/trame/J1/DIPS': { position: [0, 1] } });
});

const MODELE = 'E2E Bêta';
const EFFACER_LE_MODELE = `DELETE FROM bilans WHERE athlete_id = ${FICHE}; DELETE FROM bilan_modeles WHERE nom LIKE 'E2E B%'`;

test('un bilan : commencer, remplir, terminer ; terminé, il ne bouge plus', async ({ page, garde }) => {
  colonne(EFFACER_LE_MODELE); garde.apres(() => colonne(EFFACER_LE_MODELE));
  const m = await api('POST', '/bilan-modeles', { nom: MODELE }, KINE);
  const r = await api('POST', `/bilan-modeles/${m.id}/rubriques`, { libelle: 'Force' }, KINE) as unknown as { rubriques: { id: string }[] };
  await api('POST', `/bilan-modeles/${m.id}/rubriques/${r.rubriques[0].id}/tests`, { libelle: 'Grip', mesure: 'secondes', bilateral: true }, KINE);
  await ouvrir(page, KINE, '/kine?vue=bilans');
  const nouveau = page.getByRole('button', { name: 'Nouveau bilan' });
  await expect(nouveau).toBeVisible({ timeout: 15_000 });
  await geste(async () => {
    await nouveau.click();
    const choix = page.locator('.pop').getByRole('button', { name: /^E2E Bêta/ });
    await choix.or(page.getByText('0 sur 1 tests')).first().waitFor();
    if (await choix.count()) await choix.click();
    await expect(page.getByText('0 sur 1 tests')).toBeVisible();
  }, { '+ bilan bilan E2E Bêta': { statut: 'en_cours', bilan_date: JOUR } });
  await geste(async () => { const n = page.getByLabel('Notes du bilan'); await n.fill('RAS'); await n.blur(); }, { 'bilan bilan E2E Bêta': { notes: [null, 'RAS'] } });
  for (const [cote, v] of [['gauche', '32'], ['droite', '35']]) {
    const c = page.getByLabel(new RegExp(`^Grip, .*${cote}`));
    await c.fill(v); await c.blur();
  }
  await expect.poll(() => colonne(`SELECT mesure_gauche||'/'||mesure_droite FROM bilan_resultats x JOIN bilans b ON b.id = x.bilan_id WHERE b.athlete_id = ${FICHE}`)).toMatch(/^32(\.0+)?\/35(\.0+)?$/);
  await expect(page.getByText('1 sur 1 tests')).toBeVisible();
  await geste(async () => { await page.getByRole('button', { name: 'Terminer le bilan' }).click(); await confirmer(page, 'Terminer le bilan'); },
    { 'bilan bilan E2E Bêta': { statut: ['en_cours', 'finalise'] } });
  await page.locator('table').getByRole('button').first().click();
  await expect(page.getByText('ne se modifie plus')).toBeVisible();
  await expect(page.locator('input:enabled, textarea:enabled')).toHaveCount(0);
});

test('au pôle santé, terminer un suivi puis le reprendre ne retire pas le kiné', async ({ page, garde }) => {
  const remettre = () => colonne(`UPDATE athletes SET suivi_kine_termine_le = NULL WHERE id = ${FICHE}`);
  garde.apres(remettre);
  await ouvrir(page, KINE, '/signalements');
  await page.getByRole('group', { name: 'Section' }).getByRole('button', { name: /Suivis en cours/ }).click();
  const patient = page.locator('tr').filter({ hasText: 'Athlète' });
  await patient.getByRole('button', { name: 'Terminer le suivi' }).click();
  await expect.poll(() => colonne(`SELECT (suivi_kine_termine_le IS NOT NULL)||'/'||kine_uid FROM athletes WHERE id = ${FICHE}`)).toBe('true/e2e-kine');
  await page.getByRole('group', { name: 'Section' }).getByRole('button', { name: /Suivis terminés/ }).click();
  await patient.getByRole('button', { name: 'Reprendre le suivi' }).click();
  await expect.poll(() => colonne(`SELECT (suivi_kine_termine_le IS NOT NULL)||'/'||kine_uid FROM athletes WHERE id = ${FICHE}`)).toBe('false/e2e-kine');
});

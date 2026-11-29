import { expect, test } from '@playwright/test';

/** L'IMAGE DE DÉMONSTRATION DANS LE BILAN — FRE-99, lot B.
 *
 *  ⚠️ C'EST L'ÉCRAN QUI MANQUAIT, ET SON ABSENCE NE FAISAIT ROUGIR AUCUN TEST.
 *  Le composeur affichait la photo, le bilan non — donc l'image n'existait
 *  nulle part là où quelqu'un exécute le mouvement. La kiné compose une fois ;
 *  l'athlète et le praticien lisent à chaque passage.
 *
 *  Deux états sont gardés ici, et le second est celui qu'on oublie :
 *
 *   · une image rattachée s'affiche, et s'agrandit d'un geste — parce qu'un
 *     bilan porte jusqu'à 32 tests et qu'on ne déroule pas 32 photos ;
 *   · un résultat rattaché SANS URL le DIT. Le jour où la clé Scaleway expirera
 *     (FRE-104), ne rien montrer ferait passer une panne pour « ce test n'a pas
 *     d'image » — et personne ne la signalerait.
 */

async function ouvrirLeBilan(page: import('@playwright/test').Page) {
  await page.goto('/kine');
  await page.getByRole('tab', { name: /Bilans/ }).click();
  // Une carte par bilan : on y entre par son bouton, « Reprendre » tant qu'il est en cours.
  await page.getByRole('button', { name: 'Reprendre' }).first().click();
}

/** Le bilan n'affiche qu'UN test à la fois : on y va par la liste des tests. */
async function allerAuTest(page: import('@playwright/test').Page, libelle: RegExp) {
  await page.getByRole('navigation', { name: 'Tous les tests' })
    .getByRole('button', { name: libelle }).click();
  await expect(page.getByRole('heading', { level: 2, name: libelle })).toBeVisible();
}

test('le test montre SES images en grand, et la bande choisit laquelle', async ({ page }) => {
  await ouvrirLeBilan(page);
  await allerAuTest(page, /Squat overhead/);

  // ⚠️ UNE GRANDE IMAGE, les autres en bande : c'est la raison d'être de l'écran
  // « un test à la fois ». La première est montrée d'office.
  const premiere = page.getByRole('button', { name: 'Départ, vue de face' });
  const seconde = page.getByRole('button', { name: /Démonstration 2 — Squat overhead/ });
  await expect(premiere).toHaveAttribute('aria-pressed', 'true');
  await expect(seconde).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('img', { name: 'Départ, vue de face' })).toBeVisible();

  // ⚠️ UNE SEULE EN GRAND : choisir la seconde remplace la première.
  await seconde.click();
  await expect(seconde).toHaveAttribute('aria-pressed', 'true');
  await expect(premiere).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('img', { name: /Démonstration 2 — Squat overhead/ })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Départ, vue de face' })).toHaveCount(0);
});

test('une image rattachée mais injoignable se DIT', async ({ page }) => {
  await ouvrirLeBilan(page);
  await allerAuTest(page, /Grip/);

  await expect(page.getByText(/image de démonstration momentanément indisponible/))
    .toBeVisible();
});

test('un test SANS image n’affiche ni vignette ni excuse', async ({ page }) => {
  /** ⚠️ L'ASSERTION QUI ÉVITE LE BRUIT. La très grande majorité des tests vaut
   *  par son protocole écrit : afficher un cadre vide ou une mention sur chacun
   *  transformerait l'absence — normale — en défaut apparent. */
  await ouvrirLeBilan(page);
  await allerAuTest(page, /Érecteur du rachis/);

  await expect(page.getByText('La démonstration')).toHaveCount(0);
  await expect(page.getByText(/momentanément indisponible/)).toHaveCount(0);
});

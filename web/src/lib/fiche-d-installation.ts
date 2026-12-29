/** LA FICHE D'INSTALLATION DE LA BÊTA — ce que le téléphone lit quand on pose
 *  l'icône sur l'écran d'accueil.
 *
 *  ⚠️ L'ICÔNE ROUVRE CE QUE DIT LA FICHE, PAS LA PAGE D'OÙ ON L'A POSÉE. L'app et
 *  la bêta sont servies par la même page, et sa fiche ouvre `/` : sans cet
 *  échange, l'icône posée depuis `/beta` rouvre l'app. Avec lui, le téléphone
 *  garde deux icônes côte à côte, une par fiche.
 *
 *  Les valeurs de la bêta vivent dans `index.html`, sur l'attribut `data-beta`
 *  de chaque balise concernée, à côté de celles de l'app.
 *
 *  ⚠️ LA FICHE DE LA BÊTA NE PORTE PAS DE `scope`. La connexion passe par
 *  `/__/auth/…`, hors de `/beta` : borné à `/beta`, le téléphone la traiterait
 *  comme une sortie de l'app. */
export function poserLaFicheDeLaBeta(doc: Document = document): void {
  for (const balise of doc.head.querySelectorAll('[data-beta]')) {
    balise.setAttribute(balise.hasAttribute('href') ? 'href' : 'content', balise.getAttribute('data-beta')!);
  }
}

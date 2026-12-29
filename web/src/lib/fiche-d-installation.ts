/** LA PAGE SERVIE SOUS `/beta` — celle que le téléphone lit quand on pose
 *  l'icône sur l'écran d'accueil.
 *
 *  ⚠️ L'ICÔNE ROUVRE CE QUE DIT LA FICHE, PAS L'ADRESSE D'OÙ ON L'A POSÉE. La
 *  fiche de l'app ouvre `/` : servie telle quelle sous `/beta`, la page donne une
 *  icône qui rouvre l'app. La bêta a donc sa fiche, son icône et son nom, écrits
 *  dans `index.html` sur l'attribut `data-beta` des balises concernées.
 *
 *  ⚠️ L'ÉCHANGE SE FAIT DANS LA PAGE SERVIE, JAMAIS DANS LE NAVIGATEUR. Un iPhone
 *  lit ces balises dans la réponse du serveur : échangées par l'app après son
 *  démarrage, elles arrivent trop tard, et la feuille d'installation propose
 *  l'app. `vite.config.ts` sert donc cette page en développement et l'écrit dans
 *  `dist/beta.html` à la construction ; `firebase.json` y envoie `/beta`.
 *
 *  ⚠️ LA FICHE DE LA BÊTA NE PORTE PAS DE `scope`. La connexion passe par
 *  `/__/auth/…`, hors de `/beta` : borné à `/beta`, le téléphone la traiterait
 *  comme une sortie de l'app.
 *
 *  Raises: quand aucune balise ne porte `data-beta` — une page de la bêta
 *  identique à celle de l'app ne se publie pas en silence. */
const BALISE = /<(?:link|meta)\b[^>]*\sdata-beta="[^"]*"[^>]*>/g;

export function pageDeLaBeta(html: string): string {
  let echangees = 0;
  const page = html.replace(BALISE, balise => {
    echangees += 1;
    const valeur = /\sdata-beta="([^"]*)"/.exec(balise)![1];
    return balise.replace(/\sdata-beta="[^"]*"/, '').replace(/\s(href|content)="[^"]*"/, ` $1="${valeur}"`);
  });
  if (echangees === 0) throw new Error('index.html : aucune balise ne porte data-beta, la page de /beta serait celle de l’app');
  return page;
}

/** Vrai pour `/beta` et tout ce qui est dessous — la règle que `firebase.json` écrit en deux lignes. */
export const estSousBeta = (adresse: string): boolean => /^\/beta(?:[/?#]|$)/.test(adresse);

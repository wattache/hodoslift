import { useCallback, useEffect, useRef, useState } from 'react';

/** LA DICTÉE — le coach parle, le texte s'écrit dans la zone où il tape.
 *
 *  C'est la reconnaissance vocale DU NAVIGATEUR (`SpeechRecognition`) : rien à
 *  installer, pas de fournisseur de plus. Chrome et Safari la fournissent,
 *  Firefox non — `disponible` le dit, et le bouton n'existe que là où elle est.
 *
 *  ⚠️ LA CLASSE NE PROUVE PAS LE SERVICE. Les navigateurs bâtis sur Chromium
 *  l'exposent tous, mais seul Chrome a le service de Google derrière : ailleurs
 *  l'écoute s'arrête aussitôt sur `network`. Brave se reconnaît (`navigator.brave`)
 *  et n'a donc pas de bouton ; les autres le découvrent à l'essai (`sansService`).
 *
 *  ⚠️ LA VOIX NE PASSE PAS PAR HODOS. Le navigateur l'envoie à son propre
 *  service (Google pour Chrome, Apple pour Safari) et ne rend que du texte. */

/** Ce que le navigateur rend : une suite de morceaux, chacun avec sa meilleure lecture. */
interface Resultats { readonly length: number; [rang: number]: { [rang: number]: { transcript: string } } }
interface Reconnaissance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((evenement: { results: Resultats }) => void) | null;
  onerror: ((evenement: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type Fabrique = new () => Reconnaissance;

const fabrique = (): Fabrique | null => {
  if (typeof window === 'undefined' || 'brave' in navigator) return null;
  const fenetre = window as unknown as { SpeechRecognition?: Fabrique; webkitSpeechRecognition?: Fabrique };
  return fenetre.SpeechRecognition ?? fenetre.webkitSpeechRecognition ?? null;
};

/** La langue de reconnaissance pour une langue de l'interface. */
const LANGUES: Record<string, string> = { fr: 'fr-FR', en: 'en-US', pl: 'pl-PL' };
export const langueDeDictee = (langueDeLInterface: string | undefined): string =>
  LANGUES[(langueDeLInterface ?? '').slice(0, 2)] ?? 'fr-FR';

/** Le texte de la zone pendant la dictée : ce qu'elle portait AVANT, puis ce qui
 *  vient d'être dit. Les morceaux se relisent tous à chaque fois — le navigateur
 *  corrige les derniers au fil de l'écoute. */
export function texteDicte(avant: string, resultats: Resultats): string {
  let dit = '';
  for (let i = 0; i < resultats.length; i += 1) dit += resultats[i][0].transcript;
  dit = dit.replace(/\s+/g, ' ').trim();
  const debut = avant.trimEnd();
  return debut && dit ? `${debut} ${dit}` : debut || dit;
}

/** Pourquoi la dictée s'est arrêtée sans rien rendre. `refus` : le micro est
 *  interdit à la page ; `sansService` : le navigateur n'a personne pour
 *  transcrire ; `panne` : tout le reste. Un silence n'est pas une erreur. */
export type ErreurDeDictee = 'refus' | 'sansService' | 'panne';
const SILENCES = new Set(['no-speech', 'aborted']);
const REFUS = new Set(['not-allowed', 'service-not-allowed']);
const erreurDe = (code: string): ErreurDeDictee =>
  REFUS.has(code) ? 'refus' : code === 'network' ? 'sansService' : 'panne';

export function useDictee(langue: string, surTexte: (texte: string) => void) {
  const [ecoute, setEcoute] = useState(false);
  const [erreur, setErreur] = useState<ErreurDeDictee | null>(null);
  const reconnaissance = useRef<Reconnaissance | null>(null);
  const rendre = useRef(surTexte);
  rendre.current = surTexte;

  /** Coupe l'écoute SANS rendre ce qui restait à dire : le coach a repris la
   *  main (une frappe, un envoi), et un dernier morceau réécrirait par-dessus. */
  const couper = useCallback(() => {
    const r = reconnaissance.current;
    if (!r) return;
    r.onresult = null;
    r.abort();
  }, []);

  /** Démarre l'écoute à la suite de `avant` — ou l'arrête si elle tourne, en
   *  gardant les derniers mots. */
  const basculer = useCallback((avant: string) => {
    if (reconnaissance.current) { reconnaissance.current.stop(); return; }
    const Classe = fabrique();
    if (!Classe) return;
    const r = new Classe();
    r.lang = langue;
    r.interimResults = true;
    // ⚠️ Sur Android, l'écoute continue de Chrome rend chaque morceau en répétant
    // les précédents : une phrase par appui, et le texte s'ajoute au précédent.
    r.continuous = !/Android/i.test(navigator.userAgent);
    r.onresult = evenement => rendre.current(texteDicte(avant, evenement.results));
    r.onerror = evenement => {
      if (!SILENCES.has(evenement.error)) setErreur(erreurDe(evenement.error));
    };
    r.onend = () => { reconnaissance.current = null; setEcoute(false); };
    reconnaissance.current = r;
    setErreur(null);
    try {
      r.start();
      setEcoute(true);
    } catch {
      reconnaissance.current = null;
      setErreur('panne');
    }
  }, [langue]);

  // La zone disparaît : le micro ne reste pas ouvert derrière elle.
  useEffect(() => () => { reconnaissance.current?.abort(); }, []);

  return { disponible: fabrique() !== null, ecoute, erreur, basculer, couper };
}

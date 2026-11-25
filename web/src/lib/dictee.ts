import { useCallback, useEffect, useRef, useState } from 'react';

/** LA DICTÉE — le coach parle, le texte s'écrit dans la zone où il tape.
 *
 *  Le navigateur ENREGISTRE (`MediaRecorder`) ; c'est brokkr qui transcrit, par
 *  Speech-to-Text de Google, avec les noms de la bibliothèque comme vocabulaire.
 *  La reconnaissance propre aux navigateurs n'en accepte aucun : Safari lisait
 *  « deep » pour « dips ».
 *
 *  ⚠️ LA VOIX PASSE PAR HODOS, puis chez Google (région `eu`). Rien n'est gardé.
 *
 *  ⚠️ UNE MINUTE AU PLUS : au-delà, Google refuse l'envoi. L'écoute se coupe
 *  seule avant, et ce qui a été dit part. */

/** La langue de reconnaissance pour une langue de l'interface. */
const LANGUES: Record<string, string> = { fr: 'fr-FR', en: 'en-US', pl: 'pl-PL' };
export const langueDeDictee = (langueDeLInterface: string | undefined): string =>
  LANGUES[(langueDeLInterface ?? '').slice(0, 2)] ?? 'fr-FR';

/** L'écoute s'arrête d'elle-même ici, sous la minute que Google accepte. */
export const DUREE_MAX_MS = 55_000;

/** Le texte de la zone après la dictée : ce qu'elle portait AVANT, puis ce qui a été dit. */
export function texteDicte(avant: string, dit: string): string {
  const propre = dit.replace(/\s+/g, ' ').trim();
  const debut = avant.trimEnd();
  return debut && propre ? `${debut} ${propre}` : debut || propre;
}

/** Ce qui transcrit un enregistrement : brokkr, en pratique. */
export type Transcrire = (audio: Blob, langue: string) => Promise<string>;

/** Pourquoi la dictée n'a rien rendu. `refus` : le micro est interdit à la page ;
 *  `panne` : l'enregistrement ou la transcription a échoué. Un silence n'est pas
 *  une erreur : il rend un texte vide. */
export type ErreurDeDictee = 'refus' | 'panne';

const sait = (): boolean =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  && typeof MediaRecorder !== 'undefined';

export function useDictee(langue: string, transcrire: Transcrire | undefined, surTexte: (texte: string) => void) {
  const [ecoute, setEcoute] = useState(false);
  const [transcription, setTranscription] = useState(false);
  const [erreur, setErreur] = useState<ErreurDeDictee | null>(null);
  const enregistreur = useRef<MediaRecorder | null>(null);
  // Chaque dictée a son numéro : un résultat qui arrive pour une dictée coupée
  // entre-temps n'écrit plus rien.
  const dictee = useRef(0);
  const rendre = useRef(surTexte);
  rendre.current = surTexte;

  /** Coupe la dictée SANS rendre ce qui a été dit : le coach a repris la main
   *  (une frappe, un envoi), et le texte transcrit réécrirait par-dessus. */
  const couper = useCallback(() => {
    dictee.current += 1;
    setTranscription(false);
    const r = enregistreur.current;
    if (r && r.state !== 'inactive') r.stop();
  }, []);

  /** Démarre l'enregistrement à la suite de `avant` — ou l'arrête s'il tourne, et
   *  la transcription part. */
  const basculer = useCallback(async (avant: string) => {
    if (enregistreur.current) { enregistreur.current.stop(); return; }
    if (!transcrire) return;
    const numero = ++dictee.current;
    setErreur(null);
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      setErreur(e instanceof DOMException && e.name === 'NotAllowedError' ? 'refus' : 'panne');
      return;
    }
    // Coupée pendant que le navigateur demandait le micro : on le rend aussitôt.
    if (numero !== dictee.current) { flux.getTracks().forEach(piste => piste.stop()); return; }
    const r = new MediaRecorder(flux);
    const morceaux: Blob[] = [];
    const delai = setTimeout(() => { if (r.state !== 'inactive') r.stop(); }, DUREE_MAX_MS);
    r.ondataavailable = e => { if (e.data.size > 0) morceaux.push(e.data); };
    r.onstop = () => {
      clearTimeout(delai);
      flux.getTracks().forEach(piste => piste.stop());
      enregistreur.current = null;
      setEcoute(false);
      if (numero !== dictee.current || morceaux.length === 0) return;
      setTranscription(true);
      transcrire(new Blob(morceaux, { type: r.mimeType }), langue)
        .then(dit => { if (numero === dictee.current) rendre.current(texteDicte(avant, dit)); })
        .catch(() => { if (numero === dictee.current) setErreur('panne'); })
        .finally(() => { if (numero === dictee.current) setTranscription(false); });
    };
    enregistreur.current = r;
    r.start();
    setEcoute(true);
  }, [langue, transcrire]);

  // La zone disparaît : le micro ne reste pas ouvert derrière elle.
  useEffect(() => () => { couper(); }, [couper]);

  return { disponible: !!transcrire && sait(), ecoute, transcription, erreur, basculer, couper };
}

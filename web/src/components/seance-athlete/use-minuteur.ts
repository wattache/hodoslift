import { useCallback, useEffect, useRef, useState } from 'react';

import { useEcranAllume } from '@/lib/ecran-allume';
import {
  allonger, ecouleMs, lancerUnAmrap, lancerUnEmom, lancerUnRepos, lire, mettreEnPause, passage, relireMinuteur,
  reprendre, type Lecture, type Minuteur,
} from '@/lib/minuteur';

/** LE MINUTEUR DE L'ÉCRAN DE SÉANCE, branché sur le disque.
 *
 *  ⚠️ LE DISQUE EST LA VÉRITÉ, pas l'état React : on quitte l'app pour une
 *  vidéo ou Spotify, le système peut la décharger, et au retour le minuteur
 *  repart de ses instants (`lib/minuteur.ts`). Rien ne compte entre deux
 *  lectures, donc rien ne se perd quand plus rien ne tourne.
 *
 *  Le repos MESURÉ d'une ligne — le temps entre « repos » et la fermeture de la
 *  barre — se garde aussi : c'est lui qui pré-remplit « Repos pris ». */

const CLE = 'eitri-minuteur';
const CLE_MESURES = 'eitri-repos-mesures';

function lireLeDisque(): Minuteur | null {
  try { return relireMinuteur(JSON.parse(localStorage.getItem(CLE) ?? 'null')); } catch { return null; }
}

function ecrireLeDisque(m: Minuteur | null) {
  try {
    if (m) localStorage.setItem(CLE, JSON.stringify(m)); else localStorage.removeItem(CLE);
  } catch { /* privé, plein : le minuteur vit le temps de la page */ }
}

function lireLesMesures(): Record<string, number> {
  try {
    const brut = JSON.parse(localStorage.getItem(CLE_MESURES) ?? '{}') as unknown;
    return brut && typeof brut === 'object' ? brut as Record<string, number> : {};
  } catch { return {}; }
}

/** Un bip court, joué seulement si l'écran est devant l'athlète. Le contexte
 *  audio naît au toucher qui lance le minuteur : iOS refuse de jouer sans. */
let audio: AudioContext | null = null;
function preparerLeSon() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    void audio.resume();
  } catch { /* pas de son : la vibration et l'écran suffisent */ }
}
function bip(fois: number) {
  try { navigator.vibrate?.(fois > 1 ? [180, 90, 180] : 120); } catch { /* pas de vibreur */ }
  if (!audio) return;
  for (let i = 0; i < fois; i++) {
    const o = audio.createOscillator();
    const g = audio.createGain();
    const t0 = audio.currentTime + i * 0.22;
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
    o.connect(g).connect(audio.destination);
    o.start(t0);
    o.stop(t0 + 0.18);
  }
}

export interface MinuteurDeLEcran {
  minuteur: Minuteur | null;
  lecture: Lecture | null;
  lancerRepos: (ligneId: string | null, secondes: number) => void;
  lancerEmom: (ligneId: string | null, intervalle: number, tours: number) => void;
  lancerAmrap: (ligneId: string | null, secondes: number) => void;
  plus30: () => void;
  basculerPause: () => void;
  fermer: () => void;
  /** Le repos mesuré par le minuteur pour cette ligne, en secondes. */
  mesure: (ligneId: string | undefined) => number | null;
}

export function useMinuteur(): MinuteurDeLEcran {
  const [minuteur, poser] = useState<Minuteur | null>(lireLeDisque);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [mesures, setMesures] = useState<Record<string, number>>(lireLesMesures);
  const derniereLecture = useRef(Date.now());

  const changer = useCallback((m: Minuteur | null) => {
    ecrireLeDisque(m);
    poser(m);
    setMaintenant(Date.now());
  }, []);

  /** Un repos qu'on ferme, ou qu'un autre remplace, laisse sa mesure. */
  const garderLaMesure = useCallback((m: Minuteur | null) => {
    if (!m || m.genre !== 'repos' || !m.ligneId) return;
    const s = Math.round(ecouleMs(m, Date.now()) / 1000);
    if (s < 5) return;
    setMesures(avant => {
      const apres = { ...avant, [m.ligneId!]: s };
      try { localStorage.setItem(CLE_MESURES, JSON.stringify(apres)); } catch { /* idem */ }
      return apres;
    });
  }, []);

  // Le rendu suit l'horloge tant qu'un minuteur existe ; au retour au premier
  // plan, une lecture immédiate — sans attendre le prochain battement.
  useEffect(() => {
    if (!minuteur) return;
    const battre = () => setMaintenant(Date.now());
    const id = window.setInterval(battre, 250);
    document.addEventListener('visibilitychange', battre);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', battre); };
  }, [minuteur]);

  // Un autre onglet, ou la même app rouverte, a pu changer le disque.
  useEffect(() => {
    const relire = (e: StorageEvent) => { if (e.key === CLE) poser(lireLeDisque()); };
    window.addEventListener('storage', relire);
    return () => window.removeEventListener('storage', relire);
  }, []);

  // ⚠️ LE SIGNAL NE JOUE QUE SI L'ON A REGARDÉ JUSQU'AU BOUT : revenir d'une
  // vidéo dix minutes après la fin d'un repos ne doit pas biper pour rien.
  useEffect(() => {
    const avant = derniereLecture.current;
    derniereLecture.current = maintenant;
    if (!minuteur || maintenant - avant > 2000 || document.visibilityState !== 'visible') return;
    const p = passage(minuteur, avant, maintenant);
    if (p === 'fin') bip(2);
    else if (p === 'tour') bip(1);
  }, [maintenant, minuteur]);

  useEcranAllume(!!minuteur && minuteur.enMarcheDepuis !== null);

  const lancer = useCallback((m: Minuteur) => {
    preparerLeSon();
    garderLaMesure(lireLeDisque());
    changer(m);
  }, [changer, garderLaMesure]);

  return {
    minuteur,
    lecture: minuteur ? lire(minuteur, maintenant) : null,
    lancerRepos: (ligneId, s) => lancer(lancerUnRepos(s * 1000, Date.now(), ligneId)),
    lancerEmom: (ligneId, intervalle, tours) => lancer(lancerUnEmom(intervalle * 1000, tours, Date.now(), ligneId)),
    lancerAmrap: (ligneId, s) => lancer(lancerUnAmrap(s * 1000, Date.now(), ligneId)),
    plus30: () => { if (minuteur) changer(allonger(minuteur, 30_000)); },
    basculerPause: () => {
      if (!minuteur) return;
      changer(minuteur.enMarcheDepuis === null ? reprendre(minuteur, Date.now()) : mettreEnPause(minuteur, Date.now()));
    },
    fermer: () => { garderLaMesure(minuteur); changer(null); },
    mesure: (ligneId) => (ligneId ? mesures[ligneId] ?? null : null),
  };
}

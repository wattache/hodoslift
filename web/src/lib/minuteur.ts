/** LE MINUTEUR DE LA SÉANCE — repos, EMOM, AMRAP — sans React.
 *
 *  ⚠️ IL GARDE DES INSTANTS, PAS UN COMPTEUR, comme le chrono (`lib/chrono.ts`).
 *  Un `setInterval` qui retire une seconde s'arrête dès que l'application passe
 *  en arrière-plan : on lance son repos, on ouvre une vidéo ou Spotify, on
 *  revient, et le décompte aurait perdu tout ce temps (William, 16/12). Ici le
 *  temps écoulé est toujours `maintenant − départ` : il est juste au retour,
 *  après un verrouillage, et même après un rechargement de la page.
 *
 *  Une seule forme pour les trois : un temps total découpé en tours d'égale
 *  durée. Un repos est un tour unique ; un EMOM de huit minutes, huit tours d'une
 *  minute ; un AMRAP, un tour de toute sa durée. */

export type GenreDeMinuteur = 'repos' | 'emom' | 'amrap';

export interface Minuteur {
  genre: GenreDeMinuteur;
  /** La durée d'un tour (ms). */
  intervalleMs: number;
  /** Le nombre de tours ; 1 pour un repos et un AMRAP. */
  tours: number;
  /** Instant (ms) de la dernière mise en marche ; `null` en pause. */
  enMarcheDepuis: number | null;
  /** Le temps déjà compté avant la dernière mise en marche. */
  cumulMs: number;
  /** La ligne de séance qui l'a lancé : c'est elle qui reçoit le repos mesuré. */
  ligneId: string | null;
}

export function lancerUnRepos(dureeMs: number, maintenant: number, ligneId: string | null = null): Minuteur {
  return { genre: 'repos', intervalleMs: dureeMs, tours: 1, enMarcheDepuis: maintenant, cumulMs: 0, ligneId };
}

export function lancerUnEmom(intervalleMs: number, tours: number, maintenant: number, ligneId: string | null = null): Minuteur {
  return { genre: 'emom', intervalleMs, tours: Math.max(1, tours), enMarcheDepuis: maintenant, cumulMs: 0, ligneId };
}

export function lancerUnAmrap(dureeMs: number, maintenant: number, ligneId: string | null = null): Minuteur {
  return { genre: 'amrap', intervalleMs: dureeMs, tours: 1, enMarcheDepuis: maintenant, cumulMs: 0, ligneId };
}

export function ecouleMs(m: Minuteur, maintenant: number): number {
  return m.cumulMs + (m.enMarcheDepuis === null ? 0 : Math.max(0, maintenant - m.enMarcheDepuis));
}

export function dureeTotaleMs(m: Minuteur): number {
  return m.intervalleMs * m.tours;
}

export interface Lecture {
  /** Ce qui reste du tour en cours ; négatif passé la fin d'un repos. */
  resteMs: number;
  /** Le tour en cours, 1 pour le premier ; plafonné au dernier. */
  tour: number;
  /** La part du temps total déjà écoulée, entre 0 et 1. */
  fait: number;
  /** Le temps total est écoulé. */
  fini: boolean;
}

/** ⚠️ UN REPOS DÉPASSÉ CONTINUE DE COMPTER, EN NÉGATIF : c'est ce qui donne le
 *  repos réellement pris au moment où l'on ferme la barre. Un EMOM ou un AMRAP,
 *  eux, s'arrêtent à zéro — leur fin est la fin de l'effort. */
export function lire(m: Minuteur, maintenant: number): Lecture {
  const ecoule = ecouleMs(m, maintenant);
  const total = dureeTotaleMs(m);
  const fini = ecoule >= total;
  if (m.genre === 'repos') {
    return { resteMs: total - ecoule, tour: 1, fait: total > 0 ? Math.min(1, ecoule / total) : 1, fini };
  }
  if (fini) return { resteMs: 0, tour: m.tours, fait: 1, fini };
  const tour = Math.floor(ecoule / m.intervalleMs) + 1;
  return { resteMs: m.intervalleMs - (ecoule % m.intervalleMs), tour, fait: ecoule / total, fini };
}

export function mettreEnPause(m: Minuteur, maintenant: number): Minuteur {
  return m.enMarcheDepuis === null ? m : { ...m, enMarcheDepuis: null, cumulMs: ecouleMs(m, maintenant) };
}

export function reprendre(m: Minuteur, maintenant: number): Minuteur {
  return m.enMarcheDepuis === null ? { ...m, enMarcheDepuis: maintenant } : m;
}

/** « +30 s » : le repos s'allonge, le temps déjà écoulé ne bouge pas. */
export function allonger(m: Minuteur, ms: number): Minuteur {
  return m.genre === 'repos' ? { ...m, intervalleMs: m.intervalleMs + ms } : m;
}

/** Le passage qui mérite un signal entre deux lectures : la fin d'un repos, le
 *  changement de tour d'un EMOM, la fin d'un AMRAP. `null` s'il n'y en a pas. */
export function passage(m: Minuteur, avantMs: number, apresMs: number): 'fin' | 'tour' | null {
  const a = lire(m, avantMs);
  const b = lire(m, apresMs);
  if (!a.fini && b.fini) return 'fin';
  if (m.genre === 'emom' && b.tour > a.tour) return 'tour';
  return null;
}

/** « 1:48 », et « +0:40 » pour un repos dépassé. Arrondi à la seconde SUPÉRIEURE
 *  tant qu'il reste du temps : un décompte qui affiche 0:00 doit être fini. */
export function formatDecompte(resteMs: number): string {
  const depasse = resteMs < 0;
  const total = depasse ? Math.floor(-resteMs / 1000) : Math.ceil(resteMs / 1000);
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${depasse ? '+' : ''}${m}:${s}`;
}

/** Le minuteur tel que le disque le rend, ou `null` s'il ne ressemble à rien. */
export function relireMinuteur(brut: unknown): Minuteur | null {
  if (!brut || typeof brut !== 'object') return null;
  const m = brut as Partial<Minuteur>;
  const genreConnu = m.genre === 'repos' || m.genre === 'emom' || m.genre === 'amrap';
  const nombres = typeof m.intervalleMs === 'number' && m.intervalleMs > 0
    && typeof m.tours === 'number' && m.tours >= 1 && typeof m.cumulMs === 'number';
  const marche = m.enMarcheDepuis === null || typeof m.enMarcheDepuis === 'number';
  if (!genreConnu || !nombres || !marche) return null;
  return { genre: m.genre!, intervalleMs: m.intervalleMs!, tours: m.tours!, cumulMs: m.cumulMs!,
           enMarcheDepuis: m.enMarcheDepuis ?? null, ligneId: typeof m.ligneId === 'string' ? m.ligneId : null };
}

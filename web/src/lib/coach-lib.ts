import { useMemo } from 'react';
import { useLibrary } from '@/api/hooks/use-library';
import type { LibraryEntry } from '@/api/types';

/** Le domaine où l'on programme : celui du coach, celui du kiné — ou aucun. */
export type DomaineDeProgrammation = 'coach' | 'kine' | null;

/** Les exercices de renforcement qu'une liste de choix propose.
 *
 *  Chaque exercice dit à qui il sert (`domaine`, brokkr) : au coach, au kiné
 *  seul, ou aux deux. Le COACH ne lit pas ceux du kiné seul — trop spécifiques
 *  pour ses listes. Le KINÉ lit tout, les siens d'abord. Hors de ces deux
 *  modes, la liste est entière.
 *
 *  ⚠️ C'EST UN TRI DE LISTE, PAS UNE PERMISSION : brokkr accepte n'importe quel
 *  exercice de la bibliothèque sur une ligne, et un exercice déjà posé
 *  s'affiche quel que soit son domaine. */
export function renforcementPour(exercices: readonly LibraryEntry[], domaine: DomaineDeProgrammation = null): string[] {
  const renforcement = exercices.filter(e => !e.competition);
  const duKine = (e: LibraryEntry) => e.domaine === 'kine' || e.domaine === 'les_deux';
  if (domaine === 'coach') return renforcement.filter(e => e.domaine !== 'kine').map(e => e.name);
  if (domaine === 'kine') return [...renforcement.filter(duKine), ...renforcement.filter(e => !duKine(e))].map(e => e.name);
  return renforcement.map(e => e.name);
}

/** Les exercices qui ne servent PAS le domaine où l'on programme : ceux du coach
 *  seul pour le kiné, ceux du kiné seul pour le coach. Un exercice partagé sert
 *  les deux ; hors de ces deux modes, rien n'est hors domaine. */
export function horsDomainePour(exercices: readonly LibraryEntry[], domaine: DomaineDeProgrammation = null): string[] {
  const autre = domaine === 'kine' ? 'coach' : domaine === 'coach' ? 'kine' : null;
  return exercices.filter(e => (e.domaine ?? 'coach') === autre).map(e => e.name);
}

/** Les exercices que la liste d'une TRAME propose, triés : ceux du domaine où
 *  l'on programme, ou — `tous` — la bibliothèque entière. Le kiné lit d'abord
 *  SES exercices, et ouvre le reste quand il lui faut un exercice du coach.
 *
 *  ⚠️ TRI DE LISTE, PAS PERMISSION, comme `renforcementPour`. */
export function exercicesDeLaTrame(lib: Pick<CoachLib, 'principaux' | 'renforcement' | 'horsDomaine'>, tous: boolean): string[] {
  const ecartes = new Set(lib.horsDomaine);
  const noms = new Set([...lib.renforcement, ...lib.principaux, ...lib.horsDomaine]);
  return [...noms].filter(n => tous || !ecartes.has(n)).sort((a, b) => a.localeCompare(b));
}

/** Listes « coach » dérivées de la bibliothèque unifiée :
 *  - principaux    = exercices flagués `competition`
 *  - renforcement  = exercices non flagués
 *  - variantes / assistances / tempos / formats = leurs catégories.
 *  Shape historique (tableaux de noms) attendue par les éditeurs. */
export interface CoachLib {
  principaux: string[];
  renforcement: string[];
  /** Les exercices hors du domaine où l'on programme (`horsDomainePour`). */
  horsDomaine: string[];
  variantes: string[];
  assistances: string[];
  tempos: string[];
  formats: string[];
}

export function useCoachLib(domaine: DomaineDeProgrammation = null): CoachLib {
  const { data: library } = useLibrary();
  return useMemo(() => {
    const exercices = library?.exercices ?? [];
    return {
      principaux: exercices.filter(e => e.competition).map(e => e.name),
      renforcement: renforcementPour(exercices, domaine),
      horsDomaine: horsDomainePour(exercices, domaine),
      variantes: (library?.variantes ?? []).map(e => e.name),
      assistances: (library?.assistances ?? []).map(e => e.name),
      tempos: (library?.tempos ?? []).map(e => e.name),
      formats: (library?.formats ?? []).map(e => e.name),
    };
  }, [library, domaine]);
}

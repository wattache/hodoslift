import { useCallback, useEffect, useRef, useState } from 'react';

import type { Lecture } from '@/api/hooks/use-competitions';
import type { Comp, Participant } from '@/components/competition/types';
import { computeScore } from '@/lib/comp-helpers';
import { aGarderPourPlusTard } from '@/lib/save-error';

const CALME_MS = 600;
const RENVOI_MS = 15_000;

/** Envoie un morceau de la compétition. Rejette quand il n'est pas écrit. */
export type EnvoiCompetition = (patch: Partial<Comp>, lecture: Lecture) => Promise<unknown>;

/** Les participants d'une compétition, écrits tout de suite à l'écran et groupés
 *  vers le serveur : une rafale de saisies fait un envoi. L'autre interface a sa
 *  copie : une correction ici se fait aussi là-bas.
 *
 *  ⚠️ LA LISTE ET SA VERSION SE PRENNENT ENSEMBLE. Chaque envoi remplace la liste
 *  entière ; il part donc avec la version de celle qu'on a sous les yeux
 *  (`lecture`). Si un autre coach a écrit entre-temps, le serveur refuse au lieu
 *  de perdre son verdict.
 *
 *  ⚠️ L'ÉTAT DU SERVEUR NE REMPLACE L'ÉCRAN QUE SI RIEN N'ATTEND NI NE VOLE :
 *  sinon une réponse en retard efface l'essai qu'on vient de saisir. La fin d'un
 *  envoi rejoue ce rattrapage — le cache porte alors la liste acquittée. Un envoi
 *  qui n'a pas abouti faute de réseau ou de serveur ATTEND encore : la saisie
 *  reste, et repart. */
export function useParticipants(comp: Comp, enVol: boolean, onUpdate: EnvoiCompetition) {
  const [participants, setParticipants] = useState<Participant[]>(comp.participants ?? []);
  const envoyer = useRef(onUpdate);
  useEffect(() => { envoyer.current = onUpdate; });
  const lecture = useRef(comp.version);
  const affichee = useRef<string | null>(comp.id);
  const attente = useRef<Participant[] | null>(null);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Écrit autre chose que les participants. L'échec est déjà dit par la mutation. */
  const ecrire = useCallback((patch: Partial<Comp>) => envoyer.current(patch, lecture).then(() => undefined, () => undefined), []);

  const vider = useCallback(function envoyerLAttente() {
    if (minuterie.current) { clearTimeout(minuterie.current); minuterie.current = null; }
    if (!attente.current) return;
    const participants = attente.current;
    const id = affichee.current;
    attente.current = null;
    envoyer.current({ participants }, lecture).catch((e: unknown) => {
      // Une saisie plus récente la contient déjà ; un écran quitté n'attend plus rien.
      if (!aGarderPourPlusTard(e) || attente.current || affichee.current !== id) return;
      attente.current = participants;
      minuterie.current = setTimeout(envoyerLAttente, RENVOI_MS);
    });
  }, []);
  useEffect(() => {
    affichee.current ??= comp.id;
    return () => { vider(); affichee.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- au montage et au démontage, pas au changement de compétition
  }, [vider]);

  useEffect(() => {
    if (comp.id !== affichee.current) {
      affichee.current = comp.id;
      attente.current = null;
      if (minuterie.current) { clearTimeout(minuterie.current); minuterie.current = null; }
    } else if (attente.current || enVol) return;
    lecture.current = comp.version;
    setParticipants(comp.participants ?? []);
  }, [comp.id, comp.participants, comp.version, enVol]);

  // Fermer l'onglet pendant le calme emporterait le dernier verdict.
  useEffect(() => {
    const avantFermeture = (e: BeforeUnloadEvent) => {
      if (!attente.current && !enVol) return;
      vider();
      e.preventDefault();
    };
    window.addEventListener('beforeunload', avantFermeture);
    return () => window.removeEventListener('beforeunload', avantFermeture);
  }, [enVol, vider]);

  const poser = (suite: Participant[]) => {
    const notes = suite.map(p => ({ ...p, score: computeScore(p.movements) }));
    setParticipants(notes);
    attente.current = notes;
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(vider, CALME_MS);
  };
  return { participants, poser, vider, ecrire };
}

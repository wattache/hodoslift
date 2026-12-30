import { useState, type DragEvent } from 'react';

import type { ExerciseEditing, SessionEditing } from '@/api/types';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { natureDe } from '@/lib/groupe';
import { partDuVisiteur } from '@/lib/natures';
import { useEnLigne } from '@/lib/reseau';
import { NATURES, type Domaine } from './contexte';
import type { Editeur } from './entete';
import { Ic } from './icones';
import { estFaite, nomEx, type GroupeLu } from './seance';

/** Les gestes sur une ligne de la semaine, les mêmes dans la liste et dans les colonnes. */

/** Où se pose une ligne qui arrive dans une séance : après la dernière de son auteur, celles du kiné restant en tête. */
export const finDe = (s: SessionEditing, domaine: Domaine) => {
  const part = partDuVisiteur(s.exercises, new Set(NATURES[domaine]));
  return part.rangVrai(part.miennes.length);
};

/* ── Glisser, déposer ── */
const GLISSE = 'text/hl-ligne';
/** La ligne en main : au survol, le navigateur cache ce que le glisser transporte. */
let enMain: { si: number; ei: number } | null = null;

/** Ce par quoi une ligne s'attrape. */
export const prise = (si: number, ei: number) => ({
  draggable: true,
  onDragStart: (ev: DragEvent<HTMLElement>) => {
    enMain = { si, ei };
    ev.dataTransfer.setData(GLISSE, `${si},${ei}`);
    ev.dataTransfer.effectAllowed = 'move';
    // C'est la ligne qu'on emmène, pas son numéro.
    const rangee = ev.currentTarget.closest<HTMLElement>('[data-ligne]');
    if (rangee) ev.dataTransfer.setDragImage(rangee, 12, rangee.offsetHeight / 2);
  },
  onDragEnd: () => { enMain = null; },
});
const portee = (ev: DragEvent) => ev.dataTransfer.types.includes(GLISSE);
const lue = (ev: DragEvent): readonly [number, number] | null => {
  const [si, ei] = ev.dataTransfer.getData(GLISSE).split(',').map(Number);
  return ei === undefined || Number.isNaN(ei) ? null : [si, ei];
};

/** Déposer sur une ligne : prendre sa place. Le trait dit de quel côté l'exercice arrivera. */
export function useDepotSurLaLigne(editor: Editeur | undefined, si: number, ei: number) {
  const [survol, setSurvol] = useState('');
  return {
    survol,
    onDragOver: (ev: DragEvent) => {
      if (!editor || !portee(ev)) return;
      ev.preventDefault();
      setSurvol(enMain?.si === si && enMain.ei < ei ? 'over bas' : 'over');
    },
    onDragLeave: () => setSurvol(''),
    onDrop: (ev: DragEvent) => {
      setSurvol('');
      const d = lue(ev);
      if (!editor || !d) return;
      ev.preventDefault();
      ev.stopPropagation();
      const [dsi, dei] = d;
      if (dsi !== si) editor.moveExerciseToSession(dsi, dei, si, ei);
      else if (dei !== ei) editor.moveExercise(si, dei, ei);
    },
  };
}

/** Déposer hors des lignes : l'exercice d'une autre séance se range en fin de séance. */
export const depotSurLaSeance = (editor: Editeur, s: SessionEditing, si: number, domaine: Domaine) => ({
  onDragOver: (ev: DragEvent) => { if (portee(ev)) ev.preventDefault(); },
  onDrop: (ev: DragEvent) => {
    const d = lue(ev);
    if (!d || d[0] === si) return;
    ev.preventDefault();
    editor.moveExerciseToSession(d[0], d[1], si, finDe(s, domaine));
  },
});

/* ── Lier, dupliquer, supprimer ── */
export interface SurUneLigne { x: ExerciseEditing; s: SessionEditing; si: number; ei: number; g: GroupeLu; rangs: number[]; editor: Editeur; setSel?: (id: string) => void }

/** Lier, dupliquer, supprimer : les mêmes gestes sur la ligne pliée et dans son détail. */
export function useGestesDeLaLigne({ x, s, si, ei, g, rangs, editor, setSel }: SurUneLigne) {
  const confirmer = useConfirm();
  const enLigne = useEnLigne();
  const suivant = rangs[rangs.indexOf(ei) + 1];
  const y = suivant === undefined ? undefined : s.exercises[suivant];
  return {
    enLigne,
    liable: !!y && !y.groupId?.trim(),
    ditLier: g.id ? 'Ajouter la suivante au groupe' : 'Lier à la suivante',
    lier: () => {
      if (!y) return;
      const gid = x.groupId?.trim() || `biset-${s.id}-${ei}-${suivant}`;
      if (!g.id) { editor.updateExercise(si, ei, 'groupId', gid); editor.updateExercise(si, suivant, 'groupId', gid); editor.updateExercise(si, ei, 'groupKind', 'biset'); return; }
      editor.updateExercise(si, suivant, 'groupId', gid);
      editor.updateExercise(si, suivant, 'groupKind', natureDe(x));
    },
    dupliquer: async () => { const copie = await editor.duplicateExercise(si, ei); if (copie) setSel?.(copie); },
    supprimer: async () => {
      if (!estFaite(x) || await confirmer({ title: `Supprimer ${nomEx(x.name)} ?`, description: 'Son résultat part avec.', confirmLabel: 'Supprimer', tone: 'destructive' })) editor.removeExercise(si, ei);
    },
  };
}

export function GestesDeLaLigne({ nom, sansLien, ...p }: SurUneLigne & { nom: string; sansLien?: boolean }) {
  const { enLigne, liable, ditLier, lier, dupliquer, supprimer } = useGestesDeLaLigne(p);
  return (
    <div className="gst">
      {liable && !sansLien && <button type="button" aria-label={`${ditLier}, ${nom}`} title={ditLier} onClick={lier}><Ic n="link" /></button>}
      <button type="button" aria-label={`Dupliquer ${nom}`} title={enLigne ? 'Dupliquer' : 'Disponible au retour du réseau'} disabled={!enLigne} onClick={dupliquer}><Ic n="cop" /></button>
      <button type="button" className="x" aria-label={`Supprimer ${nom}`} title="Supprimer" onClick={supprimer}><Ic n="bin" /></button>
    </div>
  );
}

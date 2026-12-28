import type { ExerciseEditing } from '@/api/types';
import { SensElastique } from '@/components/training/sens-elastique';
import { Combobox, ComboboxMultiple } from '@/components/ui/combobox';
import type { CoachLib } from '@/lib/coach-lib';
import { lireVariantes, MAX_VARIANTES } from '@/lib/variantes';
import { Champ, Fenetre, Seg } from './briques';
import type { Editeur } from './entete';
import { nomEx } from './seance';

const FORMATS = ['', 'EMOM', 'AMRAP', 'CLUSTER'];

/** Tout ce qui précise un exercice, au même endroit : le nom, les variantes, le format, le tempo, l'aide. */
export function Precisions({ x, si, ei, editor, lib, kine, chrono, onFermer }: {
  x: ExerciseEditing; si: number; ei: number; editor: Editeur; lib: CoachLib; kine?: boolean;
  /** Dans un EMOM ou un AMRAP, le temps appartient au groupe : la ligne n'a pas de format. */
  chrono?: boolean; onFermer: () => void;
}) {
  const ecrire = (champ: Parameters<Editeur['updateExercise']>[2], v: string | string[] | boolean) => editor.updateExercise(si, ei, champ, v);
  const formats = [...new Set([...FORMATS, x.format ?? ''])];
  return (
    <Fenetre ouverte onFermer={onFermer} titre={nomEx(x.name) || 'Nouvel exercice'} className="preci">
      <label>Exercice<Combobox value={x.name} options={[...new Set([...lib.principaux, ...lib.renforcement])]} label="Exercice" placeholder="Choisir" onCommit={v => ecrire('name', v)} /></label>
      <label>Variantes<ComboboxMultiple values={lireVariantes(x.variant)} options={lib.variantes} label="Variantes" placeholder="Aucune" max={MAX_VARIANTES} pastilles onCommit={v => ecrire('variant', v)} /></label>
      {!chrono && (
        <div className="fl2">
          <label>Format
            <select className="in" value={x.format ?? ''} onChange={e => ecrire('format', e.target.value)}>
              {formats.map(f => <option key={f} value={f}>{f ? nomEx(f) : 'Libre'}</option>)}
            </select></label>
          {x.format && <label>Motif<Champ label="Motif du format" valeur={x.clusterMode ?? ''} placeholder={x.format === 'CLUSTER' ? '1/1/1' : '120'} onValider={v => ecrire('clusterMode', v)} /></label>}
          {x.format === 'CLUSTER' && <label>Repos entre deux<Champ label="Repos du cluster" valeur={x.clusterRest ?? ''} placeholder="15s" onValider={v => ecrire('clusterRest', v)} /></label>}
        </div>
      )}
      <div className="fl2">
        <label>Tempo<Combobox value={x.tempo} options={lib.tempos} label="Tempo" placeholder="Libre" onCommit={v => ecrire('tempo', v)} /></label>
        <label>Élastique ou aide<Combobox value={x.assistance} options={lib.assistances} label="Assistance" placeholder="Aucune" onCommit={v => ecrire('assistance', v)} /></label>
      </div>
      {x.assistance && <div style={{ marginTop: 10 }}><SensElastique resiste={!!x.assistanceResiste} onChange={v => ecrire('assistanceResiste', v)} /></div>}
      {!kine && (
        <div style={{ marginTop: 16 }}><Seg label="Nature" plein valeur={x.kind === 'warmup' ? 'warmup' : 'training'} choix={[['training', 'Entraînement'], ['warmup', 'Échauffement']]}
          onChoisir={v => editor.setExerciseKind(si, ei, v)} /></div>
      )}
      <div className="f"><button type="button" className="b o" onClick={onFermer}>Terminé</button></div>
    </Fenetre>
  );
}

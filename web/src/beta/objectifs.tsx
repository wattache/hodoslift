import { useState } from 'react';

import type { BlockEditing, BlockObjective, ObjectifTechnique } from '@/api/types';
import { useCorrigerObjectif, usePoserObjectif, useSupprimerObjectif } from '@/api/hooks/use-objectifs-techniques';
import { formatEcrit } from '@/components/training/format';
import { phrase } from '@/components/training/block-objectives-editor';
import { ObjectifDialog } from '@/components/training/objectif-dialog';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Combobox } from '@/components/ui/combobox';
import type { CoachLib } from '@/lib/coach-lib';
import { createEmptyObjective } from '@/lib/training-editor';
import { Fenetre } from './briques';
import { AUJ, court, daysBetween } from './dates';
import type { Editeur } from './entete';
import { Ic } from './icones';
import { fr, kg, nomEx } from './seance';

/** Atteint : quelqu'un l'a coché, ou la charge visée a été soulevée sur ce bloc. */
export const estAtteint = (o: BlockObjective) => !!o.atteintLe || o.avancement?.etat === 'atteint';

function ouEnEst(o: BlockObjective, cible: string): string {
  const av = o.avancement;
  if (estAtteint(o)) return o.atteintLe ? `Atteint le ${court(o.atteintLe)}` : av?.semaine ? `Atteint en S${av.semaine}` : 'Atteint';
  if (av?.etat === 'dans_la_cible') return 'Dans la cible, pas encore au plus haut';
  if (!cible) return 'Pas de charge visée';
  if (av?.etat === 'en_route' && av.reste != null) return `Encore ${fr(av.reste)} kg`;
  return av?.etat === 'sans_ligne' ? 'À cocher une fois atteint' : 'Pas encore fait';
}

/** Un objectif se lit comme une phrase : « 45 sur 50 kg, encore 5 kg ».
 *  La ligne du dessous (variante, format, séries) distingue deux objectifs du même exercice. */
export function LectureObjectif({ o }: { o: BlockObjective }) {
  const [a, b] = [kg(o.weightMin), kg(o.weightMax)];
  const cible = a && b && a !== b ? `${a} à ${b} kg` : a || b ? `${a || b} kg` : '';
  const sous = [o.sets && o.reps ? `${o.sets} × ${o.reps}` : o.reps && `${o.reps} reps`, o.variant && nomEx(o.variant), o.format && formatEcrit(o), o.tempo && `tempo ${o.tempo}`, o.assistance].filter(Boolean).join(', ');
  const ok = estAtteint(o);
  return (
    <>
      {sous && <p className="ter pt">{sous}</p>}
      {cible && <div className="ov"><span className="moy">{o.avancement?.fait != null ? fr(o.avancement.fait) : '–'}</span><span className="un">sur {cible}</span></div>}
      <p className={ok ? 'oe ac' : 'oe mut'}>{ok && <Ic n="ok" />}{ouEnEst(o, cible)}</p>
      {!!o.avancement?.semaines?.length && (
        <ol className="osem" aria-label="Semaine par semaine">{o.avancement.semaines.map(s => (
          <li key={s.semaine} className={s.fait == null ? '' : s.prevu == null || s.fait >= s.prevu ? 'ok' : 'sous'}
              title={[s.prevu != null && `Prévu ${fr(s.prevu)} kg`, s.fait != null && `fait ${fr(s.fait)} kg`].filter(Boolean).join(', ')}>
            <small>S{s.semaine}</small>{s.fait != null ? fr(s.fait) : s.prevu != null ? fr(s.prevu) : '–'}</li>
        ))}</ol>
      )}
    </>
  );
}

/** Les objectifs du bloc : où l'athlète en est de ce qui est visé. */
export function ObjectifsDuBloc({ editor, block, lib, coach }: { editor: Editeur; block: BlockEditing; lib: CoachLib; coach: boolean }) {
  const confirmer = useConfirm();
  const [fen, setFen] = useState<{ i: number | null; o: BlockObjective } | null>(null);
  const L = block.objectives ?? [];
  const retirer = async (i: number) => {
    if (await confirmer({ title: `Supprimer l'objectif ${nomEx(L[i].exercise) || ''} ?`, confirmLabel: 'Supprimer', tone: 'destructive' })) { setFen(null); editor.removeObjective(i); }
  };
  const deplacer = (vers: number) => { if (fen?.i != null) { editor.moveObjective(fen.i, vers); setFen({ ...fen, i: vers }); } };
  return (
    <div className="card obj">
      <div className="ch"><h3>Objectifs du bloc</h3>{coach && <button type="button" className="b p" onClick={() => setFen({ i: null, o: createEmptyObjective() })}><Ic n="plus" />Objectif</button>}</div>
      {L.length === 0 ? <p className="mut">Aucun objectif sur ce bloc.</p> : (
        <div className="og">{L.map((o, i) => {
          const ok = !!o.atteintLe;
          return (
            <div key={o.id || i} className="oc">
              <div><b>{nomEx(o.exercise) || 'Exercice à choisir'}</b>
                {coach && <><button type="button" className="i" aria-label={ok ? 'Marquer comme non atteint' : 'Marquer comme atteint'} title={ok ? 'Marquer comme non atteint' : 'Marquer comme atteint'} aria-pressed={ok}
                                    onClick={() => editor.updateObjective(i, 'atteintLe', o.atteintLe ? '' : AUJ())}><Ic n="ok" /></button>
                  <button type="button" className="i" aria-label="Modifier" onClick={() => setFen({ i, o })}><Ic n="pen" /></button>
                  <button type="button" className="i" aria-label="Supprimer" onClick={() => void retirer(i)}><Ic n="bin" /></button></>}</div>
              <LectureObjectif o={o} />
            </div>
          );
        })}</div>
      )}
      {fen && (
        <ObjectifDialog key={fen.i ?? 'nouveau'} initial={fen.o} nouveau={fen.i === null} exerciseOptions={[...new Set([...lib.principaux, ...lib.renforcement])]}
          variantOptions={lib.variantes} assistanceOptions={lib.assistances} phrase={phrase} onClose={() => setFen(null)}
          onSave={o => { if (fen.i === null) editor.addObjective(o); else editor.replaceObjective(fen.i, o); setFen(null); }}
          onMonter={fen.i ? () => deplacer(fen.i! - 1) : undefined} onDescendre={fen.i !== null && fen.i < L.length - 1 ? () => deplacer(fen.i! + 1) : undefined}
          onRemove={fen.i === null ? undefined : () => void retirer(fen.i!)} />
      )}
    </div>
  );
}

const duree = (de: string, a: string) => { const n = daysBetween(de.slice(0, 10), a.slice(0, 10)); return n < 14 ? `${Math.max(1, n)} jour${n > 1 ? 's' : ''}` : `${Math.floor(n / 7)} semaines`; };

/** Les points techniques, un par ligne : à travailler, ou acquis et gardé en mémoire. */
export function PointsTechniques({ athleteId, points, lib, coach }: { athleteId: string; points: readonly ObjectifTechnique[]; lib: CoachLib; coach: boolean }) {
  const confirmer = useConfirm();
  const poser = usePoserObjectif(athleteId);
  const corriger = useCorrigerObjectif(athleteId);
  const supprimer = useSupprimerObjectif(athleteId);
  const [fen, setFen] = useState<{ id: string | null; mouvement: string; texte: string } | null>(null);
  const L = [...points].sort((a, b) => Number(!!a.closLe) - Number(!!b.closLe) || a.mouvement.localeCompare(b.mouvement));
  const enregistrer = () => {
    if (!fen?.texte.trim() || !fen.mouvement) return;
    if (fen.id) corriger.mutate({ objectifId: fen.id, texte: fen.texte.trim() }); else poser.mutate({ mouvement: fen.mouvement, texte: fen.texte.trim() });
    setFen(null);
  };
  return (
    <div className="card obj">
      <div className="ch"><h3>Points techniques</h3>{coach && <button type="button" className="b p" onClick={() => setFen({ id: null, mouvement: '', texte: '' })}><Ic n="plus" />Point</button>}</div>
      {L.length === 0 && <p className="mut">Aucun point technique.</p>}
      {L.map(o => (
        <div key={o.id} className="li">
          <span className={`g1 ${o.closLe ? 'ter' : ''}`}><b>{nomEx(o.mouvement)}</b><br />{o.texte}<br /><small>{o.closLe ? `Acquis le ${court(o.closLe)}${coach ? `, tenu ${duree(o.creeLe, o.closLe)}` : ''}` : `Depuis le ${court(o.creeLe)}, ${duree(o.creeLe, AUJ())}`}</small></span>
          {coach ? <button type="button" className="b p" aria-pressed={!!o.closLe} onClick={() => corriger.mutate({ objectifId: o.id, clos: !o.closLe })}>{o.closLe ? 'Acquis' : 'À travailler'}</button>
            : <span className="mut">{o.closLe ? 'Acquis' : 'À travailler'}</span>}
          {coach && <><button type="button" className="i" aria-label="Modifier" onClick={() => setFen({ id: o.id, mouvement: o.mouvement, texte: o.texte })}><Ic n="pen" /></button>
            <button type="button" className="i" aria-label="Supprimer" onClick={async () => { if (await confirmer({ title: 'Supprimer ce point ?', description: o.texte, confirmLabel: 'Supprimer', tone: 'destructive' })) supprimer.mutate(o.id); }}><Ic n="bin" /></button></>}
        </div>
      ))}
      {fen && (
        <Fenetre ouverte onFermer={() => setFen(null)} titre={fen.id ? nomEx(fen.mouvement) : 'Nouveau point'} className="preci">
          <form onSubmit={e => { e.preventDefault(); enregistrer(); }}>
            {!fen.id && <label>Mouvement<Combobox value={fen.mouvement} options={[...new Set([...lib.principaux, ...lib.renforcement])]} label="Mouvement" placeholder="Choisir" onCommit={v => setFen({ ...fen, mouvement: v })} /></label>}
            <label>À travailler<textarea className="in" rows={3} autoFocus={!!fen.id} value={fen.texte} onChange={e => setFen({ ...fen, texte: e.target.value })} /></label>
            <div className="f"><button type="button" className="b" onClick={() => setFen(null)}>Annuler</button><button className="b o" disabled={!fen.texte.trim() || !fen.mouvement}>Enregistrer</button></div>
          </form>
        </Fenetre>
      )}
    </div>
  );
}

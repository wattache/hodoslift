import { useState, type ReactNode } from 'react';

import type { ExerciseEditing, SessionEditing } from '@/api/types';
import { cleMouvement, parMouvementOuverts, useObjectifsTechniques } from '@/api/hooks/use-objectifs-techniques';
import { videoDeLaLigne } from '@/lib/exercise';
import { lesSeriesSeSaisissent, natureDe } from '@/lib/groupe';
import { seriesFaitesAEcrire } from '@/lib/par-serie';
import { parseSeconds } from '@/lib/time';
import { Clavier } from './clavier';
import type { Editeur } from './entete';
import { Ic } from './icones';
import { groupes, mmss, repos as enSecondes, reposPris, series, tours } from './seance';

/* Les morceaux d'une ligne de séance que l'ordinateur et le téléphone montrent tous les deux. */

/** Ce que le coach dit de l'exercice, au-delà des chiffres. La consigne se lit toujours ; les points
 *  techniques se déplient, sur la rangée de ce que l'appelant y met. */
export function TexteDeLaLigne({ x, athleteId, children }: { x: ExerciseEditing; athleteId: string; children?: ReactNode }) {
  const [deplie, setDeplie] = useState(false);
  const { data: techniques = [] } = useObjectifsTechniques(athleteId);
  const points = parMouvementOuverts(techniques).get(cleMouvement(x.name)) ?? [];
  const video = videoDeLaLigne(x);
  return (
    <>
      {(video || x.coachNote) && (
        <div className="txt">
          {x.coachNote && <p><span className="ter">{x.kind === 'rehab' ? 'Ton kiné : ' : 'Ton coach : '}</span>{x.coachNote}</p>}
          {video && <a style={{ color: 'var(--blue)' }} href={video} target="_blank" rel="noreferrer">Voir la vidéo</a>}
        </div>
      )}
      {(children || points.length > 0) && (
        <div className="ici-h">{children}
          {points.length > 0 && <button type="button" className="b g" aria-expanded={deplie} onClick={() => setDeplie(!deplie)}>Technique<Ic n="chev" tourne={deplie ? 180 : 0} /></button>}</div>
      )}
      {deplie && <div className="txt">{points.map(p => <p key={p.id} style={{ whiteSpace: 'pre-line' }}>{p.texte}</p>)}</div>}
    </>
  );
}

/** Un geste d'appoint sous la saisie : son nom, ou ce qu'on y a déjà mis. */
export function Touche({ ic, nom, lu, couleur, onClick }: { ic: string; nom: string; lu?: string; couleur?: string; onClick: () => void }) {
  return <button type="button" className={lu ? 'mis' : ''} style={couleur ? { color: couleur } : undefined} aria-label={lu ? `${nom} : ${lu}` : nom} onClick={onClick}><Ic n={ic} />{lu || nom}</button>;
}

export function ToursFaits({ x, si, ei, editor, carte }: { x: ExerciseEditing; si: number; ei: number; editor: Editeur; carte?: boolean }) {
  if (natureDe(x) !== 'amrap' || !x.groupId) return null;
  const n = x.toursRealises;
  return (
    <div className={carte ? 'card' : ''} style={{ display: 'flex', alignItems: 'center', gap: 12 }}><b style={{ marginRight: 'auto' }}>Tours faits</b>
      <button type="button" className="i r" aria-label="Un tour de moins" disabled={!n} onClick={() => editor.updateExercise(si, ei, 'toursRealises', n ? n - 1 : null)}><Ic n="moins" /></button>
      <span className="moy">{n ?? '–'}</span>
      <button type="button" className="i r" aria-label="Un tour de plus" onClick={() => editor.updateExercise(si, ei, 'toursRealises', (n ?? 0) + 1)}><Ic n="plus" /></button></div>
  );
}

/** Combien de séries ont eu lieu : le prévu tant qu'on n'y touche pas. Un AMRAP de groupe compte des tours. */
export function SeriesFaites({ x, si, ei, editor, carte }: { x: ExerciseEditing; si: number; ei: number; editor: Editeur; carte?: boolean }) {
  if (x.groupId && !lesSeriesSeSaisissent(natureDe(x))) return null;
  const n = series(x).length;
  const pas = (vers: number, nom: string, ic: string) => {
    const v = seriesFaitesAEcrire(x, vers);
    return <button type="button" className="i r" aria-label={nom} disabled={v === undefined} onClick={() => editor.updateExercise(si, ei, 'seriesFaites', v ?? null)}><Ic n={ic} /></button>;
  };
  return (
    <div className={carte ? 'card' : ''} style={{ display: 'flex', alignItems: 'center', gap: 12 }}><b style={{ marginRight: 'auto' }}>Séries faites{n !== tours(x) && <span className="mut" style={{ fontWeight: 400 }}> sur {tours(x)}</span>}</b>
      {pas(n - 1, 'Une série de moins', 'moins')}
      <span className="moy" aria-label="Séries faites">{n}</span>
      {pas(n + 1, 'Une série de plus', 'plus')}</div>
  );
}

/** Le repos d'une ligne, celui de son groupe s'il en a un : le prévu, le pris, et par où commencer à le noter. */
export function reposDeLaLigne(x: ExerciseEditing, s: SessionEditing) {
  const g = groupes(s).find(b => b.exercices.some(e => e.exercice === x));
  const voulu = g?.rest || x.rest;
  return { prevu: !g?.chrono && voulu ? mmss(voulu) : '', pris: reposPris(x), depart: (x.restActual ?? '').trim() || String(parseSeconds(voulu) || '') };
}
export const ecrireLeRepos = (editor: Editeur, si: number, ei: number, v: string) => editor.updateExercise(si, ei, 'restActual', enSecondes(v));

/** Le repos réellement pris, en rangée. */
export function CleDuRepos({ x, si, ei, s, editor }: { x: ExerciseEditing; si: number; ei: number; s: SessionEditing; editor: Editeur }) {
  const [ouvert, setOuvert] = useState(false);
  const { prevu, pris, depart } = reposDeLaLigne(x, s);
  return (
    <>
      <button type="button" className="rg" onClick={() => setOuvert(true)}><span className="g1">Repos pris</span><span>{pris || 'À noter'}</span><Ic n="pen" /></button>
      {ouvert && <Clavier titre="Repos pris" aide={prevu ? `Prévu ${prevu}` : undefined} unite="s" pas={15} valeur={depart} onFermer={() => setOuvert(false)} onValider={v => ecrireLeRepos(editor, si, ei, v)} />}
    </>
  );
}

import { useState, type ReactNode } from 'react';

import type { ExerciseEditing, SessionEditing, WeekEditing } from '@/api/types';
import { EnCours, FenetreTexte, Menu } from './briques';
import { addDays, AUJ, court, nomDuJour } from './dates';
import type { Editeur } from './entete';
import { depotSurLaSeance, GestesDeLaLigne, prise, useDepotSurLaLigne, type SurUneLigne } from './gestes-ligne';
import { Ic } from './icones';
import { estFaite, etat, finie, groupes, nomEx, precisions, reps, series, tonnes, volume, volumeFait, volumePrevu, type GroupeLu } from './seance';

export const nomSeance = (s: SessionEditing, i: number) => s.name || `Séance ${i + 1}`;
/** La date saisie ; à défaut celle du jour que la séance nomme (« Jeudi »), prise dans sa semaine.
 *  Une séance qui ne nomme pas un jour reste sans date : son rang ne dit pas quand elle se fait. */
export const dateDe = (s: SessionEditing, w: WeekEditing | null | undefined): string | null => {
  if (s.sessionDate) return s.sessionDate.slice(0, 10);
  const dit = (s.name ?? '').trim().toLowerCase();
  if (!dit || !w?.startDate) return null;
  for (let k = 0; k < 7; k++) {
    const d = addDays(w.startDate.slice(0, 10), k);
    if (w.endDate && d > w.endDate.slice(0, 10)) return null;
    if (nomDuJour(d) === dit) return d;
  }
  return null;
};
export const estLeJour = (s: SessionEditing, w: WeekEditing | null | undefined) => dateDe(s, w) === AUJ();
export function JourDe({ s, w }: { s: SessionEditing; w: WeekEditing | null | undefined }) {
  const d = dateDe(s, w);
  if (!d) return <span />;
  return d === AUJ() ? <span className="aj">Aujourd'hui, {court(d)}</span> : <span>{court(d)}</span>;
}
export const souleve = (l: ExerciseEditing[]) => {
  const p = l.reduce((a, x) => a + volumePrevu(x), 0);
  return l.some(estFaite) ? tonnes(l.reduce((a, x) => a + volumeFait(x), 0)) : p > 0 ? `${tonnes(p)} prévues` : '';
};

/** Les groupes d'une séance, une nature à la fois : les lignes du kiné se lisent à part. */
export const groupesDe = (s: SessionEditing, natures: string[]) =>
  groupes(s).filter(g => natures.includes(g.exercices[0].exercice.kind ?? 'training'));

export function TitreDeGroupe({ g }: { g: GroupeLu }) {
  return <div className="gt"><b>{g.chrono && <Ic n="chro" />}{g.nom}</b>{g.dit}</div>;
}

/** Les séances de la semaine, une par jour ; `tous` ajoute la semaine entière. */
export function BarreDesJours({ week, natures, si, onChoisir, tous }: {
  week: WeekEditing; natures: string[]; si: number | null; onChoisir: (i: number) => void; tous?: () => void;
}) {
  return (
    <div className="barj" role="group" aria-label="Jours">
      {(week.sessions ?? []).map((s, i) => {
        const l = s.exercises.filter(x => natures.includes(x.kind ?? 'training'));
        const f = l.filter(finie).length;
        return (
          <button key={s.id ?? i} type="button" aria-current={i === si ? 'true' : undefined} onClick={() => onChoisir(i)}>
            <b>{nomSeance(s, i)}</b><span className={estLeJour(s, week) ? 'aj' : ''}>{estLeJour(s, week) ? "Aujourd'hui" : l.length > 0 && f === l.length ? 'Fait' : `${f} sur ${l.length}`}</span>
          </button>
        );
      })}
      {tous && <button type="button" aria-current={si === null ? 'true' : undefined} onClick={tous}><b>Tous</b><span>La semaine entière</span></button>}
    </div>
  );
}

/** La semaine, une colonne par jour. Toucher un exercice ouvre sa fiche, sans quitter la vue ;
 *  avec `editor`, le coach le glisse, le duplique et le supprime sur place. */
export function Colonnes({ week, natures, editor, onOuvrir, onNote }: {
  week: WeekEditing; natures: string[]; editor?: Editeur; onOuvrir?: (si: number, x: ExerciseEditing) => void; onNote?: (si: number, ei: number, note: string) => void;
}) {
  const [fen, setFen] = useState<{ si: number; x: ExerciseEditing } | null>(null);
  return (
    <div className="cols">
      {(week.sessions ?? []).map((s, si) => {
        const G = groupesDe(s, natures);
        const l = G.flatMap(g => g.exercices.map(e => e.exercice));
        const rangs = G.flatMap(g => g.exercices.map(e => e.index));
        const kine = natures.includes('rehab') ? [] : s.exercises.filter(x => x.kind === 'rehab');
        const retour = l.find(x => (x.athleteFeedback ?? '').trim());
        const note = l.find(x => (x.coachNote ?? '').trim());
        return (
          <section key={s.id ?? si} className={`co4 ${estLeJour(s, week) ? 'au' : ''}`} {...(editor && depotSurLaSeance(editor, s, si, 'coach'))}>
            <header><h3>{nomSeance(s, si)}</h3><JourDe s={s} w={week} /><span>{l.filter(estFaite).length} sur {l.length} faits</span><b>{souleve(l)}</b></header>
            {kine.length > 0 && (
              <div className="grp kn"><div className="gt"><b><Ic n="coeur" />Kiné</b>{kine.length} exercice{kine.length > 1 ? 's' : ''}</div>
                {kine.map((x, k) => (
                  <div key={x.id ?? k} className="ci" style={{ cursor: 'default' }}><b>{nomEx(x.name)}</b>
                    <span className="af">{estFaite(x) ? <><Ic n="ok" />Fait</> : 'À faire'}</span><span className="q">{volume(x)}</span></div>
                ))}
              </div>
            )}
            {G.length === 0 && <p className="vide">Aucun exercice.</p>}
            {G.map(g => {
              const items: ReactNode = g.exercices.map(({ exercice, index }, k) => {
                const ligne = <Ligne key={exercice.id ?? k} x={exercice} lettre={g.id ? `${g.lettre}${k + 1}` : ''} onClick={onOuvrir && (() => onOuvrir(si, exercice))} />;
                return editor ? <LigneMobile key={exercice.id ?? k} x={exercice} s={s} si={si} ei={index} g={g} rangs={rangs} editor={editor}>{ligne}</LigneMobile> : ligne;
              });
              return g.id ? <div key={g.id} className={`grp ${g.chrono ? 'chr' : ''}`}><TitreDeGroupe g={g} />{items}</div> : items;
            })}
            {(retour || note || s.formOfTheDay || (onNote && l.length > 0)) && (
              <footer>
                {retour ? <><small>{onNote ? 'Son retour' : 'Ton retour'}, {nomEx(retour.name).toLowerCase()}</small><span>{retour.athleteFeedback}</span></>
                  : note ? <><small>{onNote ? 'Ta note' : 'Note du coach'}, {nomEx(note.name).toLowerCase()}</small><span>{note.coachNote}</span></> : null}
                <div><span>{s.formOfTheDay ? `Forme ${s.formOfTheDay}/5` : ''}</span>
                  {onNote && ((retour ?? note)
                    ? <button type="button" className="b" onClick={() => setFen({ si, x: (retour ?? note)! })}>{retour ? 'Répondre' : 'Modifier'}</button>
                    : l.length > 0 && <Menu align="end" entrees={[{ h: 'Une note sur' }, ...l.map(x => ({ t: nomEx(x.name), f: () => setFen({ si, x }) }))]}>
                        <button type="button" className="b">Ajouter une note</button></Menu>)}</div>
              </footer>
            )}
          </section>
        );
      })}
      {fen && onNote && <FenetreTexte titre="Ta note" aide={fen.x.athleteFeedback ? `« ${fen.x.athleteFeedback} »` : undefined} label={nomEx(fen.x.name)} long valeur={fen.x.coachNote ?? ''}
        onFermer={() => setFen(null)} onValider={v => onNote(fen.si, (week.sessions ?? [])[fen.si].exercises.findIndex(y => y.id === fen.x.id), v)} />}
    </div>
  );
}

/** Toute la tuile s'attrape ; sa poignée le dit. Les boutons restent hors de celui qui ouvre la fiche. */
function LigneMobile({ children, ...p }: SurUneLigne & { children: ReactNode }) {
  const { survol, ...depot } = useDepotSurLaLigne(p.editor, p.si, p.ei);
  return (
    <div className={`cil ${survol}`} data-ligne={p.ei} {...prise(p.si, p.ei)} {...depot}>
      <i className="prise" title="Glisser pour déplacer"><Ic n="prise" /></i>
      {children}
      <GestesDeLaLigne {...p} nom={nomEx(p.x.name) || 'Exercice à choisir'} sansLien />
    </div>
  );
}

function Ligne({ x, lettre, onClick }: { x: ExerciseEditing; lettre: string; onClick?: () => void }) {
  const e = etat(x);
  const faite = estFaite(x);
  const q = precisions(x).join(', ');
  const vise = (x.aimedRPE ?? '').replace('.', ',');
  const S = series(x);
  // Ce qui a été fait, quand toutes les séries se valent ; sinon le prévu, et le détail à l'ouverture.
  const charge = faite && S.every(s => s.kg === S[0].kg) ? S[0].kg : null;
  const lu = { ...x, ...(charge !== null && { weight: charge }), ...(faite && x.seriesFaites != null && { sets: String(x.seriesFaites) }) };
  return (
    <button type="button" className={`ci ${faite ? 'ok' : ''}`} onClick={onClick} disabled={!onClick} style={onClick ? undefined : { cursor: 'default' }}>
      <span>{lettre && <span className="lt">{lettre}</span>}<b>{nomEx(x.name) || 'Exercice à choisir'}</b></span>
      <span className="rp">{vise && `${faite ? 'Visé' : 'RPE visé'} ${vise}`}{e && <> <b className={e.ton}>{e.texte}</b></>}</span>
      <span className="q">{x.reps || x.weight ? volume(lu) : `${x.sets || '1'} × ${reps(x)}`}</span>
      <span className="af">{!faite ? 'À faire' : finie(x) ? <><Ic n="ok" />Fait</> : <EnCours x={x} />}</span>
      {q && <em>{q}</em>}
    </button>
  );
}

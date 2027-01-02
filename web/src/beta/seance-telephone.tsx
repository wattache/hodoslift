import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useDouleurs } from '@/api/hooks/use-douleurs';
import type { ExerciseEditing, SessionEditing } from '@/api/types';
import { GeneSurLaLigne, genesDeLaLigne } from '@/components/kine/signaler-sur-la-ligne';
import { ExerciseProgression } from '@/components/training/exercise-progression';
import { formatEcrit } from '@/components/training/format';
import { couleurDIntensite } from '@/lib/douleurs/intensite';
import { nombre } from '@/lib/objectif-depuis-ligne';
import { Champ, rendreLaFrappe, Seg, Zone } from './briques';
import { Touches } from './clavier';
import { AUJ, long } from './dates';
import { TableDesSeries } from './edition';
import type { Editeur } from './entete';
import { Feuille } from './feuille';
import { Ic } from './icones';
import { teinte } from './progression';
import { chargeDe, corrigerSerie, ecrireSerie, ecrit, enKilos, useSaisie } from './saisie';
import { demi, ditRPE, ECHELLE, finie, fr, kg, mmss, nomEx, reps, rpeDeLaLigne, series, type GroupeLu } from './seance';
import { ecrireLeRepos, reposDeLaLigne, SeriesFaites, TexteDeLaLigne, Touche, ToursFaits } from './seance-pieces';

/** Le clavier de chiffres, sauf où la case porte déjà des lettres ou un signe : « PDC », « 8+ ». */
const clavier = (v: string) => (/^[\d.,]*$/.test(v) ? 'decimal' as const : 'text' as const);

/* ── La ligne ── */

const Tempo = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 3h6l4 18H5z" /><path d="M12 15l6-9" /></svg>;

function Meta({ x, repos, plus }: { x: ExerciseEditing; repos?: string; plus?: string }) {
  const V = (x.variant ?? []).filter(Boolean);
  const format = formatEcrit(x);
  const signes = [x.assistance && `${x.assistance}${x.assistanceResiste ? ', résiste' : ''}`, x.mechano != null && `${x.mechano} s sous tension`, plus].filter(Boolean);
  if (!V.length && !format && !x.tempo && !repos && !signes.length) return null;
  return (
    <span className="ba-meta">
      {V.map(v => <span key={v} className="ba-va">{v}</span>)}
      {format && <span className="ba-va ba-fo">{format}</span>}
      {x.tempo && <span className="ba-mi"><Tempo />{x.tempo}</span>}
      {repos && <span className="ba-mi"><Ic n="chro" />{repos}</span>}
      {signes.map(t => <span key={String(t)} className="ba-mi">{t}</span>)}
    </span>
  );
}

/** La charge en colonne, le volume dessous ; sans charge, le volume prend sa place.
 *  Les tours que le groupe a déjà dits ne se répètent pas. */
function Prevu({ x, sansTours }: { x: ExerciseEditing; sansTours?: boolean }) {
  const k = kg(x.weight);
  const v = sansTours ? `${reps(x)}${x.repsUnit === 'sec' ? '' : ' reps'}` : `${(x.sets ?? '').trim() || '1'} × ${reps(x)}`;
  return <span className="se-c">{k && k !== '0' ? <><span className="se-k"><b>{k}</b>{enKilos(k) && ' kg'}</span><span className="se-v">{v}</span></> : <span className="se-s">{v}</span>}</span>;
}

function PastilleRPE({ x }: { x: ExerciseEditing }) {
  const S = series(x);
  const faites = S.filter(s => s.faite).length;
  const vise = (x.aimedRPE ?? '').replace('.', ',');
  if (faites < S.length) return <span className="se-r"><span className="se-p nu"><small>RPE</small> {vise || '–'}</span>{faites ? <span className="se-vi encours">{faites} sur {S.length}</span> : vise && <span className="se-vi">visé</span>}</span>;
  const rate = x.feltRPE === 'FAIL' || x.feltRPEBySet.includes('FAIL');
  const lu = rpeDeLaLigne(x);
  const e = lu === null || x.feltRPE === 'Sub5' ? 0 : lu - (nombre(x.aimedRPE) ?? lu);
  return (
    <span className="se-r"><span className={`se-p ${teinte(rate ? 'FAIL' : x.feltRPE)}`}>{rate ? 'Raté' : lu === null ? '–' : <><small>RPE</small> {x.feltRPE === 'Sub5' ? '< 5' : demi(lu)}</>}</span>
      {vise && !rate && <span className={`se-vi ${e > 0 ? 'plus' : ''}`}>visé {vise}{e > 0 && `, +${fr(Math.round(e * 2) / 2)}`}</span>}</span>
  );
}

/** Une ligne de la séance : où elle en est, ce qu'elle demande, ce qu'on y a noté. La toucher ouvre sa feuille. */
export function LigneDeSeance({ x, no, suivante, ouverte, repos, plus, sansTours, onOuvrir }: {
  x: ExerciseEditing; no: ReactNode; suivante: boolean; ouverte: boolean; repos?: string; plus?: string; sansTours?: boolean; onOuvrir: () => void;
}) {
  return (
    <button type="button" className={`se-l ${finie(x) ? 'ok' : ''} ${suivante ? 'suiv' : ''}`} aria-haspopup="dialog" aria-expanded={ouverte} aria-current={suivante || undefined} onClick={onOuvrir}>
      <span className="se-no">{finie(x) ? <Ic n="ok" /> : no}</span>
      <span className="se-n"><b>{nomEx(x.name)}</b><Meta x={x} repos={repos} plus={plus} /></span>
      <Prevu x={x} sansTours={sansTours} /><PastilleRPE x={x} />
    </button>
  );
}

/** Ce qui vaut pour tout le groupe se dit une fois, au-dessus de ses lignes. */
export function TitreDuGroupe({ g, tours }: { g: GroupeLu; tours: string }) {
  const court = g.nature === 'biset';
  return (
    <div className="se-g"><b>{g.chrono && <Ic n="chro" />}{g.nom}</b>
      {court ? <>{tours && <span>{tours} tour{tours === '1' ? '' : 's'}</span>}{mmss(g.rest) && <span className="ba-mi"><Ic n="chro" />{mmss(g.rest)}</span>}</> : <span>{g.dit}</span>}</div>
  );
}

/* ── La feuille ── */

type Vue = 'saisie' | 'histo' | 'note' | 'gene' | 'repos';
type Suivi = { suivre: (rang: number) => void; rester: (rang: number | null) => void; apresLEntier: (neuf: boolean) => void };

/** L'exercice touché, dans une feuille sous le pouce. L'historique, la note, la gêne et le repos
 *  s'y ouvrent aussi : une flèche ramène à la saisie, le même geste ferme tout. */
export function FeuilleDeSeance({ x, g, si, ei, s, editor, moi, athleteId, serie, suivante, onSuivant, onFermer, repos, ...suivi }: {
  x: ExerciseEditing; g: GroupeLu; si: number; ei: number; s: SessionEditing; editor: Editeur; moi: boolean; athleteId: string;
  serie: number | null;
  /** Celle d'après, qu'on note sans refermer ; aucune quand tout est fait. */
  suivante?: ExerciseEditing; onSuivant: () => void; onFermer: () => void;
  /** Le repos en cours : la feuille couvre celui de la page. */
  repos: ReactNode;
} & Suivi) {
  const { t } = useTranslation();
  const [ouverte, setOuverte] = useState<{ de?: string; vue: Vue }>({ vue: 'saisie' });
  // Passer à une autre ligne ramène à la saisie.
  const vue = ouverte.de === x.id ? ouverte.vue : 'saisie';
  // Un champ s'écrit quand on le quitte : changer de vue le quitte d'abord.
  const aller = (v: Vue) => { rendreLaFrappe(); setOuverte({ de: x.id, vue: v }); };
  const { data: douleurs = [] } = useDouleurs(athleteId);
  const { block } = editor.selection;
  const jour = s.sessionDate?.slice(0, 10) || AUJ();
  const nom = nomEx(x.name);
  const lu = reposDeLaLigne(x, s);
  const rangDansLeGroupe = g.exercices.findIndex(e => e.exercice === x) + 1;
  const vues: Record<Exclude<Vue, 'saisie'>, { titre: string; aide?: string; corps: ReactNode }> = {
    histo: { titre: nom, corps: <div className="repris"><ExerciseProgression session={s} exerciseIndex={ei} blockWeeks={block?.weeks ?? []} shareBlock={block ? block.name || `Bloc ${block.blockNumber}` : undefined} titre={t('session.surCeBloc')} /></div> },
    note: { titre: 'Note pour ton coach', aide: nom, corps: <>
      <Zone autoFocus label="Ta note" valeur={x.athleteFeedback ?? ''} onValider={v => editor.updateExercise(si, ei, 'athleteFeedback', v)} />
      <button type="button" className="b" onClick={() => aller('saisie')}>OK</button></> },
    gene: { titre: 'Signaler une gêne', aide: `${nom}, ${long(jour)}`, corps: <GeneSurLaLigne athleteId={athleteId} ligne={x} jour={jour} douleurs={douleurs} onFini={() => aller('saisie')} /> },
    repos: { titre: 'Repos pris', aide: lu.prevu ? `Prévu ${lu.prevu}` : undefined, corps: <div className="clav"><Touches titre="Repos pris" unite="s" pas={15} valeur={lu.depart} onFermer={() => aller('saisie')} onValider={v => ecrireLeRepos(editor, si, ei, v)} /></div> },
  };
  if (vue !== 'saisie') {
    const v = vues[vue];
    return <Feuille titre={v.titre} vue={vue} onFermer={onFermer} sous={v.aide && <span className="pt mut">{v.aide}</span>}
      avant={<button type="button" className="i" aria-label="Revenir à la saisie" onClick={() => aller('saisie')}><Ic n="chev" tourne={90} /></button>}><div className={`se-vue ${vue}`}>{v.corps}</div></Feuille>;
  }
  const notees = genesDeLaLigne(douleurs, x);
  const pire = notees.length ? Math.max(...notees.map(d => d.derniere?.intensite ?? 0)) : null;
  return (
    <Feuille titre={nom} vue={`${x.id}`} onFermer={onFermer} apres={<Prevu x={x} />} pied={repos || undefined}
      sous={<>{g.id && <span className={`se-de ${g.chrono ? 'chr' : ''}`}>{g.nom}, {g.lettre}{rangDansLeGroupe}</span>}<Meta x={x} /></>}>
      {moi ? (
        <SaisieAuTelephone key={x.id} {...{ x, si, ei, s, editor, athleteId, serie, ...suivi }} onRepos={() => aller('repos')} touches={entier => (
          <div className="touches">
            <Touche ic="courbe" nom="Historique" onClick={() => aller('histo')} />
            <Touche ic="pen" nom="Note" lu={x.athleteFeedback ? 'Note écrite' : ''} onClick={() => aller('note')} />
            {!entier && <Touche ic="chro" nom="Repos pris" lu={lu.pris} onClick={() => aller('repos')} />}
            <Touche ic="pansement" nom="Gêne" lu={pire === null ? '' : `${pire} sur 10`} couleur={pire === null ? undefined : couleurDIntensite(pire)} onClick={() => aller('gene')} />
          </div>)} />
      ) : <><TexteDeLaLigne x={x} athleteId={athleteId} /><TableDesSeries x={x} />{x.athleteFeedback && <p>{x.athleteFeedback}</p>}
        <div className="touches"><Touche ic="courbe" nom="Historique" onClick={() => aller('histo')} /></div></>}
      {moi && (suivante
        ? <button type="button" className={`se-suiv ${finie(x) ? 'pret' : ''}`} onClick={() => { rendreLaFrappe(); onSuivant(); }}>Suivant<span>{nomEx(suivante.name)}{kg(suivante.weight) && kg(suivante.weight) !== '0' && `, ${kg(suivante.weight)}${enKilos(kg(suivante.weight)) ? ' kg' : ''}`}</span></button>
        : finie(x) && <button type="button" className="se-suiv pret" onClick={() => { rendreLaFrappe(); onSuivant(); }}>Voir le bilan</button>)}
    </Feuille>
  );
}

/** Reps, charge et RPE dans une seule zone, pour tout l'exercice ou série par série. */
function SaisieAuTelephone({ x, si, ei, s, editor, athleteId, serie, suivre, rester, apresLEntier, onRepos, touches }: {
  x: ExerciseEditing; si: number; ei: number; s: SessionEditing; editor: Editeur; athleteId: string;
  serie: number | null; onRepos: () => void; touches: (entier: boolean) => ReactNode;
} & Suivi) {
  const { S, entier, choisir, aCopier } = useSaisie({ x, si, ei, editor, moi: true, rester });
  const premiere = S.findIndex(d => !d.faite);
  // Une série retirée ne reste pas ouverte.
  const rang = serie !== null ? Math.min(serie, S.length - 1) : premiere < 0 ? null : premiere;
  const sec = x.repsUnit === 'sec';
  const charge = (i: number) => chargeDe(S, i);
  const noter = (i: number, rpe: string) => {
    ecrireSerie(editor, si, ei, x, i, rpe);
    if (S[i].faite) rester(i); else suivre(i);
  };
  // Une case vidée sans rien d'écrit ne change pas de valeur : elle se remonte pour relire le prévu.
  const [vides, setVides] = useState(0);
  const corriger = (i: number, champ: 'reps' | 'weight', v: string) => {
    if (!v) setVides(n => n + 1);
    corrigerSerie(editor, si, ei, x, champ, i, v);
    rester(S[i].faite ? i : serie);
  };
  const copie = aCopier(rang ?? S.length - 1);

  // La série à noter se voit sans défiler.
  const ligne = useRef<HTMLDivElement>(null);
  useEffect(() => { ligne.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [rang]);

  const chargeEntiere = kg(x.weightDone || x.weight);
  const repsEntieres = (x.repsDone || x.reps || '').trim();
  const entiereFaite = x.feltRPE ? 'fait' : '';
  const nomReps = sec ? 'Secondes' : 'Répétitions';
  const visee = x.aimedRPE ? `RPE, visé ${x.aimedRPE.replace('.', ',')}` : 'RPE';
  const { prevu, pris } = reposDeLaLigne(x, s);
  return (
    <>
      <TexteDeLaLigne x={x} athleteId={athleteId}>{S.length > 1 && <Seg plein label="Noter" valeur={entier ? 'exercice' : 'serie'} choix={[['exercice', "Tout l'exercice"], ['serie', 'Par série']]} onChoisir={v => void choisir(v === 'exercice')} />}</TexteDeLaLigne>
      {entier ? (
        <div className="tser un">
          <div className="lg th1"><span>{sec ? 'Secondes' : 'Reps'}</span><span>kg</span><span>Repos</span><span>{visee}</span></div>
          <div ref={ligne} className="lg cour">
            <Champ className={`in ${entiereFaite}`} label={nomReps} inputMode={clavier(repsEntieres)} placeholder="–" valeur={repsEntieres} onValider={v => editor.updateExercise(si, ei, 'repsDone', ecrit(v))} />
            <Champ className={`in ${entiereFaite}`} label="Charge" inputMode={clavier(chargeEntiere)} placeholder="–" valeur={chargeEntiere} onValider={v => editor.updateExercise(si, ei, 'weightDone', ecrit(v))} />
            <button type="button" className={`case ${pris ? 'fait' : ''}`} aria-label={`Repos pris : ${pris || 'à noter'}`} onClick={onRepos}>{pris || prevu || '–'}</button>
            <ListeRPE rpe={x.feltRPE ?? ''} label="RPE" onChange={v => { editor.updateExerciseFeltRPE(si, ei, v); if (v) apresLEntier(!x.feltRPE); else rester(null); }} />
          </div>
        </div>
      ) : (
        <div className="tser">
          <div className="lg th1"><span>Série</span><span>{sec ? 'Secondes' : 'Reps'}</span><span>kg</span><span>{visee}</span></div>
          {S.map((d, i) => (
            <div key={i} ref={i === rang ? ligne : undefined} className={`lg ${i === rang ? 'cour' : ''}`}>
              <span className="n">{i + 1}</span>
              <Champ key={`reps${vides}`} className={`in ${d.faite || d.repsEcrites ? 'fait' : ''}`} label={`${nomReps}, série ${i + 1}`} inputMode={clavier(d.reps)} placeholder="–" valeur={d.reps} onValider={v => corriger(i, 'reps', v)} />
              <Champ key={`kg${vides}`} className={`in ${d.faite || d.kgEcrit ? 'fait' : ''}`} label={`Charge, série ${i + 1}`} inputMode={clavier(charge(i))} placeholder="–" valeur={charge(i)} onValider={v => corriger(i, 'weight', v)} />
              <ListeRPE rpe={d.rpe} label={`RPE, série ${i + 1}`} onChange={v => noter(i, v)} />
            </div>
          ))}
        </div>
      )}
      {copie && <button type="button" className="b p" onClick={copie.copier}><Ic n="cop" />{copie.nom}</button>}
      <SeriesFaites x={x} si={si} ei={ei} editor={editor} />
      <ToursFaits x={x} si={si} ei={ei} editor={editor} />
      {touches(entier)}
    </>
  );
}

/** Le RPE ressenti : la liste du téléphone, dans une case comme les autres. « – » l'efface. */
function ListeRPE({ rpe, label, onChange }: { rpe: string; label: string; onChange: (v: string) => void }) {
  return (
    <select className={`se-rpe ${rpe ? `fait ${teinte(rpe)}` : ''}`} aria-label={label} value={rpe} onChange={e => onChange(e.target.value)}>
      <option value="">–</option>
      {ECHELLE.map(([v]) => <option key={v} value={v}>{ditRPE(v)}</option>)}
      {rpe && !ECHELLE.some(([v]) => v === rpe) && <option value={rpe}>{ditRPE(rpe)}</option>}
    </select>
  );
}

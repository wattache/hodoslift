import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ExerciseEditing, SessionEditing } from '@/api/types';
import { SignalerSurLaLigne } from '@/components/kine/signaler-sur-la-ligne';
import { ExerciseProgression } from '@/components/training/exercise-progression';
import { couleurDIntensite } from '@/lib/douleurs/intensite';
import { Champ, Fenetre, Seg, useAvantDePartir } from './briques';
import { AUJ } from './dates';
import { TableDesSeries } from './edition';
import type { Editeur } from './entete';
import { Ic } from './icones';
import { avecKg, chargeDe, corrigerSerie, ecrireSerie, ecrit, useSaisie } from './saisie';
import { ditRPE, ecart, ECHELLE, kg, nomEx } from './seance';
import { CleDuRepos, TexteDeLaLigne, Touche, ToursFaits } from './seance-pieces';

/** Le clavier de chiffres, sauf où la case porte déjà des lettres ou un signe : « PDC », « 8+ ». */
const clavier = (v: string) => (/^[\d.,]*$/.test(v) ? 'decimal' as const : 'text' as const);

/** L'exercice ouvert dans la liste : reps, charge et RPE dans une seule zone, pour l'exercice ou par série. */
export function ExerciceSurPlace({ x, si, ei, s, editor, moi, athleteId, serie, setSerie, suivre, rester, apresLEntier }: {
  x: ExerciseEditing; si: number; ei: number; s: SessionEditing; editor: Editeur; moi: boolean; athleteId: string;
  serie: number | null; setSerie: (i: number) => void; suivre: (rang: number) => void; rester: (rang: number | null) => void; apresLEntier: (neuf: boolean) => void;
}) {
  const { t } = useTranslation();
  const { S, entier, choisir, aCopier } = useSaisie({ x, si, ei, editor, moi, rester });
  const [fen, setFen] = useState<'historique' | 'note' | number | null>(null);
  const fermer = () => setFen(null);
  const { block } = editor.selection;
  const premiere = S.findIndex(d => !d.faite);
  const rang = serie ?? (premiere < 0 ? null : premiere);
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

  // La série à noter se voit sans défiler, au-dessus du bandeau du repos.
  const ligne = useRef<HTMLDivElement>(null);
  useEffect(() => { ligne.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [rang]);

  if (!moi) return <div className="ici"><TexteDeLaLigne x={x} athleteId={athleteId} /><TableDesSeries x={x} />{x.athleteFeedback && <p>{x.athleteFeedback}</p>}</div>;

  const chargeEntiere = kg(x.weightDone || x.weight);
  const repsEntieres = (x.repsDone || x.reps || '').trim();
  const entiereFaite = x.feltRPE ? 'fait' : '';
  const nomReps = sec ? 'Secondes' : 'Répétitions';
  const visee = x.aimedRPE ? `RPE, visé ${x.aimedRPE.replace('.', ',')}` : 'RPE';
  return (
    <div className="ici">
      <TexteDeLaLigne x={x} athleteId={athleteId}>{S.length > 1 && <Seg label="Noter" valeur={entier ? 'exercice' : 'serie'} choix={[['exercice', "Tout l'exercice"], ['serie', 'Par série']]} onChoisir={v => void choisir(v === 'exercice')} />}</TexteDeLaLigne>
      {entier ? (
        <div className="tser un">
          <div className="lg th1"><span>{sec ? 'Secondes' : 'Reps'}</span><span>kg</span><span>Repos</span><span>{visee}</span></div>
          <div ref={ligne} className="lg cour">
            <Champ className={`in ${entiereFaite}`} label={nomReps} inputMode={clavier(repsEntieres)} placeholder="–" valeur={repsEntieres} onValider={v => editor.updateExercise(si, ei, 'repsDone', ecrit(v))} />
            <Champ className={`in ${entiereFaite}`} label="Charge" inputMode={clavier(chargeEntiere)} placeholder="–" valeur={chargeEntiere} onValider={v => editor.updateExercise(si, ei, 'weightDone', ecrit(v))} />
            <CleDuRepos forme="case" x={x} si={si} ei={ei} s={s} editor={editor} />
            <CaseRPE rpe={x.feltRPE ?? ''} vise={x.aimedRPE} label="RPE" onClick={() => setFen(-1)} />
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
              <CaseRPE rpe={d.rpe} vise={x.aimedRPE} label={`RPE, série ${i + 1}`} onClick={() => { setSerie(i); setFen(i); }} />
            </div>
          ))}
        </div>
      )}
      {copie && <button type="button" className="b p" onClick={copie.copier}><Ic n="cop" />{copie.nom}</button>}
      <ToursFaits x={x} si={si} ei={ei} editor={editor} />
      <div className="touches">
        <Touche ic="courbe" nom="Historique" onClick={() => setFen('historique')} />
        <Touche ic="pen" nom="Note" lu={x.athleteFeedback ? 'Note écrite' : ''} onClick={() => setFen('note')} />
        {!entier && <CleDuRepos forme="touche" x={x} si={si} ei={ei} s={s} editor={editor} />}
        <SignalerSurLaLigne athleteId={athleteId} ligne={x} jour={s.sessionDate?.slice(0, 10) || AUJ()} peutEcrire bouton={(ouvrir, notees) => {
          const pire = notees.length ? Math.max(...notees.map(d => d.derniere?.intensite ?? 0)) : null;
          return <Touche ic="pansement" nom="Gêne" lu={pire === null ? '' : `${pire} sur 10`} couleur={pire === null ? undefined : couleurDIntensite(pire)} onClick={ouvrir} />;
        }} />
      </div>
      {fen === -1 && <FenetreRPE titre={nomEx(x.name)} rpe={x.feltRPE ?? ''} vise={x.aimedRPE} onFermer={fermer} onChange={v => { editor.updateExerciseFeltRPE(si, ei, v); apresLEntier(!x.feltRPE); }} />}
      {typeof fen === 'number' && S[fen] && <FenetreRPE titre={`Série ${fen + 1}, ${[S[fen].reps, charge(fen) && charge(fen) !== '0' && avecKg(charge(fen))].filter(Boolean).join(' × ')}`} rpe={S[fen].rpe} vise={x.aimedRPE} onFermer={fermer} onChange={v => noter(fen, v)} />}
      {fen === 'note' && <FenetreNote valeur={x.athleteFeedback ?? ''} onFermer={fermer} onValider={v => editor.updateExercise(si, ei, 'athleteFeedback', v)} />}
      <Fenetre ouverte={fen === 'historique'} onFermer={fermer} titre={nomEx(x.name)} className="basse">
        <div className="repris" style={{ marginTop: 14 }}><ExerciseProgression session={s} exerciseIndex={ei} blockWeeks={block?.weeks ?? []} shareBlock={block ? block.name || `Bloc ${block.blockNumber}` : undefined} titre={t('session.surCeBloc')} /></div>
        <div className="f"><button type="button" className="b" onClick={fermer}>Fermer</button></div>
      </Fenetre>
    </div>
  );
}

function CaseRPE({ rpe, vise, label, onClick }: { rpe: string; vise: string | null | undefined; label: string; onClick: () => void }) {
  const lu = rpe ? ditRPE(rpe) : '–';
  return <button type="button" className={`crpe ${rpe ? `fait ${ecart(rpe, vise)}` : ''}`} aria-label={`${label} : ${rpe ? lu : 'à noter'}`} onClick={onClick}>{lu}</button>;
}

/** Un toucher enregistre et referme ; retoucher la note choisie l'efface. */
function FenetreRPE({ titre, rpe, vise, onFermer, onChange }: { titre: string; rpe: string; vise: string | null | undefined; onFermer: () => void; onChange: (v: string) => void }) {
  const cible = (vise ?? '').replace(',', '.');
  const connue = ECHELLE.some(([v]) => v === cible);
  return (
    <Fenetre ouverte onFermer={onFermer} titre={titre} aide={vise && !connue ? `RPE visé ${vise}` : undefined} className="basse">
      <div className="rpe cinq" role="group" aria-label="RPE">
        {ECHELLE.map(([v, dit]) => (
          <button key={v} type="button" title={dit} aria-label={ditRPE(v)} aria-pressed={rpe === v} className={v === cible ? 'vise' : v === 'FAIL' ? 'red' : ''}
                  onClick={() => { onFermer(); onChange(rpe === v ? '' : v); }}>{ditRPE(v)}{v === cible && <small>visé</small>}</button>
        ))}
      </div>
    </Fenetre>
  );
}

/** Fermer enregistre, de quelque façon qu'on ferme. */
function FenetreNote({ valeur, onFermer, onValider }: { valeur: string; onFermer: () => void; onValider: (v: string) => void }) {
  const [v, setV] = useState(valeur);
  const ecrire = () => { if (v.trim() !== valeur.trim()) onValider(v.trim()); };
  useAvantDePartir(v.trim() !== valeur.trim(), ecrire);
  const fermer = () => { ecrire(); onFermer(); };
  return (
    <Fenetre ouverte onFermer={fermer} titre="Note pour ton coach" className="basse">
      <textarea className="in" style={{ marginTop: 12 }} rows={4} autoFocus aria-label="Ta note" value={v} onChange={e => setV(e.target.value)} />
      <div className="f"><button type="button" className="b" onClick={fermer}>OK</button></div>
    </Fenetre>
  );
}

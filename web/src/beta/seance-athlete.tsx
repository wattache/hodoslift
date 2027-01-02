import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ExerciseEditing, SessionEditing, WeekEditing } from '@/api/types';
import { cleMouvement, parMouvementOuverts, useObjectifsTechniques } from '@/api/hooks/use-objectifs-techniques';
import { SignalerSurLaLigne } from '@/components/kine/signaler-sur-la-ligne';
import { ExerciseProgression } from '@/components/training/exercise-progression';
import { ShareSessionDialog } from '@/components/training/share-session-dialog';
import { videoDeLaLigne } from '@/lib/exercise';
import { chaineSansLacher, debutDansLEmom, tempsDuGroupe } from '@/lib/groupe';
import { seanceAOuvrir } from '@/lib/realise';
import { lireSeanceEnCours, noterSeanceEnCours } from '@/lib/seance-en-cours';
import { parseSeconds } from '@/lib/time';
import { EnCours, Seg, useLarge, Zone } from './briques';
import { Clavier } from './clavier';
import { BarreDesJours, Colonnes, JourDe, nomSeance, TitreDeGroupe } from './colonnes';
import { AUJ } from './dates';
import { TableDesSeries } from './edition';
import type { Editeur } from './entete';
import { Ic } from './icones';
import { BandeauDuRepos, CarteDuRepos, ReposDansLaFeuille, useRepos } from './repos';
import { avecKg, chargeDe, corrigerSerie, ecrireSerie, ecrit, enKilos, useSaisie } from './saisie';
import { ditRPE, ecart, ECHELLE, etat, finie, fr, groupes, horsPlan, kg, mmss, moyenne, nbSeries, nomEx, precisions, reposPris, rpeDeLaLigne, series, tonnes, tours, trouve, volume, volumeFait, type GroupeLu } from './seance';
import { CleDuRepos, SeriesFaites, ToursFaits } from './seance-pieces';
import { FeuilleDeSeance, LigneDeSeance, TitreDuGroupe } from './seance-telephone';
import './athlete.css';

const FORME = ['Pas dormi', 'Fatigué', 'Moyen', 'Bien', 'Au top'];
const NATURES = ['training', 'warmup', 'rehab'];
const faites = (x: ExerciseEditing) => series(x).filter(s => s.faite).length;
const departEmom = (g: GroupeLu, x: ExerciseEditing) => (g.nature === 'emom'
  ? debutDansLEmom(g.exercices.findIndex(e => e.exercice === x), tempsDuGroupe('emom', g.exercices.length, x.sets, x.clusterMode)) : '');
/** Ce que le groupe impose à la ligne : son repos, son départ, sa chaîne. */
function ditDuGroupe(s: SessionEditing, ei: number, g: GroupeLu): string {
  const x = s.exercises[ei];
  const chaine = chaineSansLacher(s.exercises, ei);
  const depart = departEmom(g, x);
  const repos = !g.chrono && (g.rest || x.rest) ? mmss(g.rest || x.rest) : '';
  return g.id ? [`${g.nom}, ${g.dit}`, depart && `départ ${depart}`, chaine && !chaine.fin && "sans lâcher jusqu'à l'exercice suivant"].filter(Boolean).join(', ')
    : repos && `Repos ${repos}`;
}

/** La séance du jour. Sur ordinateur, la liste à gauche et la série en cours à droite ; quand une seule
 *  colonne tient, la séance entière se lit d'abord, et l'exercice touché s'ouvre dans une feuille. */
export function SeanceAthlete({ editor, week, athleteId, athlete, contexte, moi, demandee }: {
  editor: Editeur; week: WeekEditing; athleteId: string; athlete: string; contexte: string;
  /** Seul l'athlète écrit ce qu'il a fait. */
  moi: boolean; demandee: string | null;
}) {
  const S = week.sessions ?? [];
  const [choisie, setChoisie] = useState<string | null>(demandee);
  const [exId, setExId] = useState<string | null>(null);
  const [serie, setSerie] = useState<number | null>(null);
  const [historique, setHistorique] = useState(false);
  const surPlace = !useLarge(1180);
  const [feuille, setFeuille] = useState(false);
  const [tous, setTous] = useState(false);
  const { repos, poser, lancer } = useRepos();
  // Ce qui s'ouvre d'abord se décide une fois par semaine : noter la dernière série ne change pas de séance.
  const [dabord] = useState(() => seanceAOuvrir(S, AUJ(), lireSeanceEnCours(week.id))?.id ?? null);
  const si = Math.max(0, S.findIndex(s => s.id === (S.some(x => x.id === choisie) ? choisie : dabord)));
  const s = S[si];
  const lignes = s?.exercises ?? [];
  // Le kiné d'abord, à l'écran comme dans l'enchaînement.
  const ordre = [...lignes].sort((a, b) => Number(b.kind === 'rehab') - Number(a.kind === 'rehab'));
  const x = ordre.find(y => y.id === exId) ?? ordre.find(y => !finie(y)) ?? ordre[0];
  const ei = x ? lignes.indexOf(x) : -1;

  const entrer = (id: string | null | undefined) => { setExId(id ?? null); setSerie(null); setTous(false); setFeuille(true); };

  if (!s) return <div className="card vide"><h2>Pas de séance cette semaine</h2></div>;

  const G = groupes(s);
  const f = lignes.filter(finie).length;
  const tout = lignes.length > 0 && f === lignes.length;
  const groupe = x && G.find(g => g.exercices.some(e => e.exercice === x));
  /** Rester sur ce qu'on vient de noter : sans exercice choisi, l'écran sauterait au suivant. */
  const rester = (rang: number | null) => {
    noterSeanceEnCours(week.id, s.id ?? '');
    setExId(x?.id ?? null); setSerie(rang);
  };
  /** La suite d'une série : l'autre exercice du groupe, puis le repos et la série d'après. La dernière attend qu'on parte. */
  const suivre = (rang: number) => {
    if (!x || !groupe) return;
    const membres = groupe.exercices.map(e => e.exercice);
    const place = membres.indexOf(x);
    const suivant = groupe.id && place < membres.length - 1;
    if (!suivant && !groupe.chrono) lancer(parseSeconds(groupe.rest || x.rest));
    if (!suivant && series(x).every((d, i) => i === rang || d.faite)) { rester(rang); return; }
    rester(null);
    if (groupe.id) setExId(membres[suivant ? place + 1 : 0].id ?? null);
  };
  /** Noté d'un coup, l'exercice est fini : le repos part, sauf au milieu d'un groupe. */
  const apresLEntier = (neuf: boolean) => {
    rester(null);
    if (neuf && x && groupe && !groupe.chrono && groupe.exercices.at(-1)?.exercice === x) lancer(parseSeconds(groupe.rest || x.rest));
  };
  const suivante = ordre.find((y, i) => i > ordre.indexOf(x!) && !finie(y)) ?? ordre.find(y => y !== x && !finie(y));
  /** L'exercice d'après, ou le bilan quand il n'en reste pas. */
  const exerciceSuivant = () => {
    setSerie(null); setHistorique(false);
    setExId(suivante?.id ?? null);
    if (!suivante) setFeuille(false);
    if (!surPlace) window.scrollTo({ top: 0 });
  };

  const element = (y: ExerciseEditing, no: string | number, emom = false) => {
    const e = etat(y);
    return (
      <button key={y.id ?? no} type="button" className={`ex ${finie(y) ? 'ok' : ''} ${emom ? 'emo' : ''}`} aria-current={y === x ? 'true' : undefined} onClick={() => entrer(y.id)}>
        <span className="no">{finie(y) && typeof no === 'number' ? <Ic n="ok" /> : no}</span>
        <span><b>{nomEx(y.name)}</b><span className="mut">{volume(y)}{y.aimedRPE && `, RPE ${y.aimedRPE.replace('.', ',')}`}</span></span>
        <span style={{ display: 'grid', gap: 5, justifyItems: 'end' }}>{e && <b className={e.ton}>{e.texte}</b>}<EnCours x={y} /></span>
      </button>
    );
  };
  const aFaire = moi ? ordre.find(y => !finie(y)) : undefined;
  const tuile = (y: ExerciseEditing, no: string | number, plus: { repos?: string; plus?: string; sansTours?: boolean }) =>
    <LigneDeSeance key={y.id ?? no} x={y} no={no} suivante={y === aFaire} ouverte={feuille && y === x} onOuvrir={() => entrer(y.id)} {...plus} />;
  let numero = 0;
  const parNature = (kine: boolean) => G.filter(g => (g.exercices[0].exercice.kind === 'rehab') === kine);
  const liste = (L: GroupeLu[]) => L.map(g => (g.id
    ? <div key={g.id} className={`grp ${g.chrono ? 'chr' : ''}`}><TitreDeGroupe g={g} />{g.exercices.map(({ exercice: y, index }, k) => {
      const chaine = chaineSansLacher(lignes, index);
      const depart = departEmom(g, y);
      return <Fragment key={y.id ?? k}>{chaine?.debut && <p className="sl">Sans lâcher, {chaine.mouvements} mouvements</p>}{element(y, depart || `${g.lettre}${k + 1}`, !!depart)}</Fragment>;
    })}</div>
    : g.exercices.map(e => element(e.exercice, ++numero))));
  /** Au téléphone, les mêmes lignes en tuiles : ce que le groupe a en commun se dit dans son titre. */
  const tuiles = (L: GroupeLu[]) => L.map(g => {
    if (!g.id) return g.exercices.map(({ exercice: y }) => tuile(y, ++numero, { repos: mmss(y.rest) }));
    const tours = g.exercices.map(e => (e.exercice.sets ?? '').trim() || '1');
    const memes = tours.every(n => n === tours[0]);
    return (
      <div key={g.id} className={`se-grp ${g.chrono ? 'chr' : ''}`}><TitreDuGroupe g={g} tours={memes ? tours[0] : ''} />{g.exercices.map(({ exercice: y, index }, k) => {
        const chaine = chaineSansLacher(lignes, index);
        const depart = departEmom(g, y);
        return <Fragment key={y.id ?? k}>{chaine?.debut && <p className="sl">Sans lâcher, {chaine.mouvements} mouvements</p>}
          {tuile(y, g.nature === 'emom' ? k + 1 : `${g.lettre}${k + 1}`, { plus: depart && `départ ${depart}`, sansTours: memes })}</Fragment>;
      })}</div>);
  });
  const kine = parNature(true);

  const jours = <BarreDesJours week={week} natures={NATURES} si={tous ? null : si} onChoisir={i => { setChoisie(S[i].id ?? null); setExId(null); setSerie(null); setFeuille(false); setTous(false); }}
    tous={() => setTous(true)} />;
  if (tous) return <>{jours}<Colonnes week={week} natures={NATURES} onOuvrir={(i, y) => { setChoisie(S[i].id ?? null); entrer(y.id); }} /></>;

  return (
    <>
      {jours}
      <div className={`sg ${surPlace ? 'une' : ''}`}>
        <div className="col">
          {(moi || s.formOfTheDay) && (
            <div className="card fo5" style={{ padding: '14px 18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}><b>{moi ? 'Comment tu te sens ?' : 'Forme du jour'}</b><span className="ter">{FORME[(s.formOfTheDay ?? 0) - 1] ?? ''}</span></div>
              <div className="seg pl">{FORME.map((t, i) => (
                <button key={t} type="button" title={t} disabled={!moi} aria-pressed={s.formOfTheDay === i + 1} onClick={() => editor.updateSessionForm(si, s.formOfTheDay === i + 1 ? null : i + 1)}>{i + 1}</button>
              ))}</div>
            </div>
          )}
          <div className="card tab liste">
            <header><div style={{ marginRight: 'auto' }}><h3>{nomSeance(s, si)}</h3><span className="pt"><JourDe s={s} w={week} /></span></div><span className={tout ? 'se-fin' : 'mut'}>{f} sur {lignes.length} faits</span><ShareSessionDialog session={s} athleteName={athlete} contextLabel={contexte} /></header>
            {lignes.length === 0 && <p className="vide">Rien de prévu dans cette séance.</p>}
            {surPlace ? <>
              {lignes.length > 0 && <div className="se-av" role="progressbar" aria-label="Exercices faits" aria-valuenow={f} aria-valuemin={0} aria-valuemax={lignes.length}><i style={{ width: `${(100 * f) / lignes.length}%` }} /></div>}
              {kine.length > 0 && <div className="se-grp kn"><div className="se-g"><b><Ic n="coeur" />Kiné</b></div>{tuiles(kine)}</div>}
              {tuiles(parNature(false))}
            </> : <>
              {kine.length > 0 && <div className="grp kn"><div className="gt"><b><Ic n="coeur" />Kiné</b></div>{liste(kine)}</div>}
              {liste(parNature(false))}
            </>}
          </div>
          {surPlace && tout && <Bilan s={s} />}
        </div>
        {!surPlace && <div className="saisie">
          {repos && moi && <CarteDuRepos repos={repos} poser={poser} />}
          {tout && !exId ? <Bilan s={s} /> : x && (
            <Exercice key={x.id} x={x} si={si} ei={ei} s={s} g={groupe!} editor={editor} moi={moi} athleteId={athleteId} serie={serie} setSerie={setSerie}
                      suivre={suivre} rester={rester} exerciceSuivant={exerciceSuivant} dernier={!lignes.some(y => y !== x && !finie(y))} historique={historique} setHistorique={setHistorique} />
          )}
        </div>}
      </div>
      {surPlace && feuille && x && groupe && <FeuilleDeSeance x={x} g={groupe} {...{ si, ei, s, editor, moi, athleteId, serie, suivre, rester, apresLEntier, suivante }}
        onSuivant={exerciceSuivant} onFermer={() => setFeuille(false)} repos={repos && moi && <ReposDansLaFeuille repos={repos} poser={poser} />} />}
      {surPlace && !feuille && repos && moi && <><div style={{ height: 76 }} /><BandeauDuRepos repos={repos} poser={poser} /></>}
    </>
  );
}

function Exercice({ x, si, ei, s, g, editor, moi, athleteId, serie, setSerie, suivre, rester, exerciceSuivant, dernier, historique, setHistorique }: {
  x: ExerciseEditing; si: number; ei: number; s: SessionEditing; g: GroupeLu; editor: Editeur; moi: boolean; athleteId: string;
  serie: number | null; setSerie: (i: number) => void; suivre: (rang: number) => void; rester: (rang: number | null) => void; exerciceSuivant: () => void; dernier: boolean; historique: boolean; setHistorique: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const { S, entier, choisir, aCopier } = useSaisie({ x, si, ei, editor, moi, rester });
  const { data: techniques = [] } = useObjectifsTechniques(athleteId);
  const points = parMouvementOuverts(techniques).get(cleMouvement(x.name)) ?? [];
  const premiere = S.findIndex(d => !d.faite);
  // Une série retirée ne reste pas ouverte.
  const rang = Math.min(serie ?? (premiere < 0 ? S.length : premiere), S.length - 1);
  const { block, weekIndex } = editor.selection;
  const avant = trouve(block?.weeks[weekIndex - 1], s, si, x);
  const chargeAvant = avant && kg(avant.weightDone || avant.weight);
  const video = videoDeLaLigne(x);
  const q = [...precisions(x, false), x.mechano != null && `${x.mechano} s sous tension par série`].filter(Boolean).join(', ');
  const duGroupe = ditDuGroupe(s, ei, g);
  const copie = aCopier(rang);
  const choix = S.length > 1 && (
    <div style={{ marginBottom: 14 }}><Seg plein label="Noter" valeur={entier ? 'exercice' : 'serie'} choix={[['exercice', "Tout l'exercice"], ['serie', 'Série par série']]} onChoisir={v => void choisir(v === 'exercice')} /></div>
  );
  const tete = (
    <>
      <h3 style={{ fontSize: 25, marginBottom: 2 }}>{nomEx(x.name)}</h3>
      {(q || video) && <p className="mut" style={{ marginBottom: 10 }}>{q}{video && <>{q && ', '}<a style={{ color: 'var(--blue)' }} href={video} target="_blank" rel="noreferrer">voir la vidéo</a></>}</p>}
      {duGroupe && <p className="mut" style={{ marginBottom: 10 }}>{duGroupe}</p>}
    </>
  );
  return (
    <>
      {/* La clé porte la valeur enregistrée : arrivée après coup, elle se voit au lieu d'être ignorée. */}
      {moi ? (entier ? <SaisieEntiere key={`${x.feltRPE}|${x.weightDone}|${x.repsDone}`} x={x} si={si} ei={ei} editor={editor} tete={<>{tete}{choix}</>} rester={rester} />
        : <Saisie key={`${rang}|${S[rang].rpe}|${S[rang].kg}|${S[rang].reps}`} x={x} si={si} ei={ei} g={g} editor={editor} rang={rang} tete={<>{tete}{choix}</>} suivre={suivre} rester={rester} />)
        : <div className="card">{tete}<TableDesSeries x={x} />{x.athleteFeedback && <p style={{ marginTop: 12 }}>{x.athleteFeedback}</p>}</div>}
      {moi && finie(x) && <button type="button" className="va" onClick={exerciceSuivant}>{dernier ? 'Voir le bilan' : 'Exercice suivant'}</button>}
      {copie && <button type="button" className="b" onClick={copie.copier}><Ic n="cop" />{copie.nom}</button>}
      {g.nature === 'amrap' && !moi && <div className="card" style={{ display: 'flex' }}><b style={{ marginRight: 'auto' }}>Tours faits</b><span className="moy">{x.toursRealises ?? '–'}</span></div>}
      {moi && <SeriesFaites carte x={x} si={si} ei={ei} editor={editor} />}
      {moi && <ToursFaits carte x={x} si={si} ei={ei} editor={editor} />}
      {points.length > 0 && <div className="card" style={{ padding: '14px 20px' }}><span className="ter pt">{points.length > 1 ? 'Points techniques' : 'Point technique'}</span>
        {points.map(p => <p key={p.id} style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{p.texte}</p>)}</div>}
      {x.coachNote && <div className="card" style={{ padding: '14px 20px' }}><span className="ter pt">{x.kind === 'rehab' ? 'De ton kiné' : 'De ton coach'}</span><p>{x.coachNote}</p></div>}
      {moi && <div className="card"><div className="lab"><b style={{ color: 'var(--fg)', fontSize: 15.5 }}>Ta note</b>
        <Zone label="Ta note" placeholder="Ton coach la lira sur cet exercice" valeur={x.athleteFeedback ?? ''} onValider={v => editor.updateExercise(si, ei, 'athleteFeedback', v)} /></div></div>}
      <div className="card tab">
        <div className="pd repris"><SignalerSurLaLigne athleteId={athleteId} ligne={x} jour={s.sessionDate?.slice(0, 10) || AUJ()} peutEcrire={moi} /></div>
        {moi ? <CleDuRepos x={x} si={si} ei={ei} s={s} editor={editor} />
          : <div className="rg"><span className="g1">Repos pris</span><span>{reposPris(x) || '–'}</span></div>}
        <button type="button" className="rg" aria-expanded={historique} onClick={() => setHistorique(!historique)}><span className="g1">Historique</span><span>{chargeAvant ? `${avecKg(chargeAvant)} la semaine dernière` : ''}</span><Ic n="chev" /></button>
        {historique && <div className="pd repris"><ExerciseProgression session={s} exerciseIndex={ei} blockWeeks={block?.weeks ?? []} shareBlock={block ? block.name || `Bloc ${block.blockNumber}` : undefined} titre={t('session.surCeBloc')} /></div>}
        {moi && !entier && (
          <div className="pd" style={{ borderTop: '1px solid var(--line)' }}><b>Tes séries</b>
            <div className="sers" style={{ marginTop: 4 }}>{S.map((d, i) => (
              <button key={i} type="button" aria-pressed={rang === i} onClick={() => setSerie(i)}>
                <small>Série {i + 1}</small>
                {d.faite ? <><span>{d.kg && d.kg !== '0' ? `${avecKg(d.kg)} × ` : ''}{d.reps}</span><b className={ecart(d.rpe, x.aimedRPE)}>{d.rpe === 'FAIL' ? 'Raté' : `RPE ${ditRPE(d.rpe)}`}</b></>
                  : <><span className="ter">{rang === i ? 'En cours' : 'À faire'}</span><span /></>}
              </button>
            ))}</div></div>
        )}
      </div>
    </>
  );
}

/** Toucher un ressenti l'enregistre ; retoucher le même l'efface. */
function Ressenti({ x, rpe, aide, onChange }: { x: ExerciseEditing; rpe: string; aide?: string; onChange: (v: string) => void }) {
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>C'était dur comment ?</b><span className="mut">{x.aimedRPE && `Visé ${x.aimedRPE.replace('.', ',')}`}</span></div>
      <div className="rpe" style={{ gridTemplateColumns: 'repeat(7,1fr)' }}>{ECHELLE.map(([v]) => <button key={v} type="button" aria-pressed={rpe === v} onClick={() => onChange(rpe === v ? '' : v)}>{ditRPE(v)}</button>)}</div>
      <p className="ter pt" style={{ minHeight: 19 }}>{ECHELLE.find(([v]) => v === rpe)?.[1] ?? aide ?? 'Touche pour enregistrer'}</p>
    </div>
  );
}

/** Un seul RPE, une charge et des répétitions pour tout l'exercice : il n'a pas de détail par série. */
function SaisieEntiere({ x, si, ei, editor, tete, rester }: {
  x: ExerciseEditing; si: number; ei: number; editor: Editeur; tete: React.ReactNode; rester: (rang: number | null) => void;
}) {
  const [touche, setTouche] = useState<'kg' | 'r' | null>(null);
  const charge = kg(x.weightDone || x.weight);
  const r = (x.repsDone || x.reps || '').trim();
  const sec = x.repsUnit === 'sec';
  return (
    <>
      <div className="card">{tete}
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{nbSeries(x)} série{nbSeries(x) > 1 ? 's' : ''}</b><span className="mut">Prévu {volume(x)}</span></div>
        <div className="gb"><span className="kg">{charge || '–'}</span>{enKilos(charge) && <span className="un" style={{ fontSize: 19 }}>kg</span>}<span className="rp">{nbSeries(x)} × {r || '–'}{sec && ' s'}</span></div>
        <div className="dx"><button type="button" className="b" onClick={() => setTouche('kg')}>Modifier la charge</button><button type="button" className="b" onClick={() => setTouche('r')}>Modifier les {sec ? 'secondes' : 'reps'}</button></div>
      </div>
      <Ressenti x={x} rpe={x.feltRPE ?? ''} onChange={v => { editor.updateExerciseFeltRPE(si, ei, v); rester(null); }} />
      {touche === 'kg' && <Clavier titre="Charge" texte unite="kg" valeur={charge} pas={2.5} onFermer={() => setTouche(null)} onValider={v => { editor.updateExercise(si, ei, 'weightDone', ecrit(v)); rester(null); }} />}
      {touche === 'r' && <Clavier titre={sec ? 'Secondes' : 'Répétitions'} texte aide={`Prévu ${x.reps ?? '–'}`} unite={sec ? 's' : 'reps'} valeur={r} pas={sec ? 5 : 1} onFermer={() => setTouche(null)} onValider={v => { editor.updateExercise(si, ei, 'repsDone', ecrit(v)); rester(null); }} />}
    </>
  );
}

/** Une série : ce qui était prévu est déjà rempli, toucher le ressenti l'enregistre et passe à la suite. */
function Saisie({ x, si, ei, g, editor, rang, tete, suivre, rester }: {
  x: ExerciseEditing; si: number; ei: number; g: GroupeLu; editor: Editeur; rang: number; tete: React.ReactNode;
  suivre: (rang: number) => void; rester: (rang: number | null) => void;
}) {
  const S = series(x);
  const lue = S[rang];
  const charge = chargeDe(S, rang);
  const r = lue.reps;
  const [touche, setTouche] = useState<'kg' | 'r' | null>(null);
  const sec = x.repsUnit === 'sec';
  const prevu = kg(x.weight);
  const derniereDuGroupe = !g.id || g.exercices.at(-1)?.exercice === x;
  const reposLu = g.chrono || !derniereDuGroupe || !(g.rest || x.rest) ? '' : mmss(g.rest || x.rest);
  const corriger = (champ: 'weight' | 'reps', v: string) => { corrigerSerie(editor, si, ei, x, champ, rang, v); rester(rang); };
  const noter = (rpe: string) => {
    ecrireSerie(editor, si, ei, x, rang, rpe);
    if (lue.faite) rester(rang); else suivre(rang);
  };
  return (
    <>
      <div className="card">{tete}
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>Série {rang + 1} sur {S.length}</b><span className="mut">Prévu {prevu ? `${avecKg(prevu)} × ` : ''}{x.reps}{sec && ' s'}</span></div>
        <div className="gb"><span className="kg">{charge || '–'}</span>{enKilos(charge) && <span className="un" style={{ fontSize: 19 }}>kg</span>}<span className="rp">× {r || '–'}{sec && ' s'}</span></div>
        <div className="s4" style={{ margin: '0 0 14px' }}>{S.map((d, i) => <i key={i} className={i === rang ? 'n' : d.faite ? 'd' : ''} />)}</div>
        <div className="dx"><button type="button" className="b" onClick={() => setTouche('kg')}>Modifier la charge</button><button type="button" className="b" onClick={() => setTouche('r')}>Modifier les {sec ? 'secondes' : 'reps'}</button></div>
      </div>
      <Ressenti x={x} rpe={lue.rpe} aide={!lue.faite && reposLu ? `Touche pour enregistrer et lancer le repos, ${reposLu}` : undefined} onChange={noter} />
      {touche === 'kg' && <Clavier titre="Charge" texte aide={prevu ? `Prévu ${avecKg(prevu)}` : undefined} unite="kg" valeur={charge} pas={2.5} onFermer={() => setTouche(null)} onValider={v => corriger('weight', v)} />}
      {touche === 'r' && <Clavier titre={sec ? 'Secondes' : 'Répétitions'} texte aide={`Prévu ${x.reps ?? '–'}`} unite={sec ? 's' : 'reps'} valeur={r} pas={sec ? 5 : 1} onFermer={() => setTouche(null)} onValider={v => corriger('reps', v)} />}
    </>
  );
}

function Bilan({ s }: { s: SessionEditing }) {
  const l = s.exercises;
  const m = moyenne(l.map(rpeDeLaLigne));
  const dit = (r: string, k: string) => `${r || '–'}${k && k !== '0' ? ` × ${avecKg(k)}` : ''}`;
  const ecarts = l.filter(x => (x.seriesFaites != null && finie(x)) || series(x).some(d => d.faite && (horsPlan(d.kg, x.weight) || horsPlan(d.reps, x.reps) || d.rpe === 'FAIL')));
  return (
    <>
      <div className="card"><div className="ch"><h3 style={{ fontSize: 25 }}>Séance faite</h3></div>
        <div className="stt"><div><small>Soulevé</small><b className="moy">{tonnes(l.reduce((a, x) => a + volumeFait(x), 0))}</b></div>
          <div><small>RPE moyen</small><b className="moy">{m === null ? '–' : fr(Math.round(m * 10) / 10)}</b></div>
          <div><small>Séries</small><b className="moy">{l.reduce((a, x) => a + faites(x), 0)}</b></div></div></div>
      <div className="card"><div className="ch" style={{ margin: 0 }}><h3>Écarts au plan</h3></div>
        {ecarts.length ? ecarts.map((x, i) => (
          <div key={x.id ?? i} className="li"><b className="g1">{nomEx(x.name)}</b><span className="mut">Prévu {dit((x.reps ?? '').trim(), kg(x.weight))}</span>
            <b>Fait {x.seriesFaites != null && `${x.seriesFaites} série${x.seriesFaites > 1 ? 's' : ''} sur ${tours(x)}, `}{[...new Set(series(x).filter(d => d.faite).map(d => (d.rpe === 'FAIL' ? 'raté' : dit(d.reps, d.kg))))].join(', ')}</b></div>
        )) : <p className="mut">Aucun, tu as suivi le plan.</p>}
        <p className="ter pt" style={{ marginTop: 10 }}>Touche un exercice pour corriger une série</p></div>
    </>
  );
}

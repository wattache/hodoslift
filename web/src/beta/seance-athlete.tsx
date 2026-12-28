import { Fragment, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ExerciseEditing, SessionEditing, WeekEditing } from '@/api/types';
import { cleMouvement, parMouvementOuverts, useObjectifsTechniques } from '@/api/hooks/use-objectifs-techniques';
import { SignalerSurLaLigne } from '@/components/kine/signaler-sur-la-ligne';
import { ExerciseProgression } from '@/components/training/exercise-progression';
import { ShareSessionDialog } from '@/components/training/share-session-dialog';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { videoDeLaLigne } from '@/lib/exercise';
import { chaineSansLacher, debutDansLEmom, natureDe, tempsDuGroupe } from '@/lib/groupe';
import { seriesDeLaLigne } from '@/lib/par-serie';
import { seanceAOuvrir } from '@/lib/realise';
import { lireSeanceEnCours, noterSeanceEnCours } from '@/lib/seance-en-cours';
import { parseSeconds } from '@/lib/time';
import { Pips, Zone } from './briques';
import { Clavier } from './clavier';
import { BarreDesJours, Colonnes, JourDe, nomSeance, TitreDeGroupe } from './colonnes';
import { poserLeTitre } from './coque';
import { AUJ } from './dates';
import { TableDesSeries } from './edition';
import type { Editeur } from './entete';
import { Ic } from './icones';
import { CarteDuRepos, useRepos } from './repos';
import { ditRPE, ecart, etat, finie, fr, groupes, horsPlan, kg, mmss, moyenne, nomEx, point, precisions, repos as enSecondes, rpeDeLaLigne, series, tonnes, tours, trouve, volume, volumeFait, type GroupeLu } from './seance';
import './athlete.css';

const FORME = ['Pas dormi', 'Fatigué', 'Moyen', 'Bien', 'Au top'];
const RESSENTI: [string, string][] = [
  ['Sub5', 'Échauffement, ou presque'], ['5', 'Très facile'], ['5.5', 'Très facile'], ['6', 'Facile'], ['6.5', 'Trois ou quatre reps en réserve'], ['7', 'Trois reps en réserve'], ['7.5', 'Deux ou trois reps en réserve'],
  ['8', 'Deux reps en réserve'], ['8.5', 'Une ou deux reps en réserve'], ['9', 'Une rep en réserve'], ['9.5', 'Peut-être une rep en réserve'], ['10', 'Plus rien en réserve'], ['FAIL', 'Série pas terminée'],
];
const NATURES = ['training', 'warmup', 'rehab'];
const CLE_SAISIE = 'hodos-beta-saisie';
/** Un RPE pour tout l'exercice, ou un par série : le dernier choix fait sur cet appareil ;
 *  à défaut, l'exercice entier sur ordinateur et la série au téléphone. */
const enEntier = () => {
  const choisi = localStorage.getItem(CLE_SAISIE);
  return choisi ? choisi === 'exercice' : window.matchMedia('(min-width: 761px)').matches;
};
const detaille = (x: ExerciseEditing) => [x.feltRPEBySet, x.repsDoneBySet, x.weightDoneBySet].some(d => d.some(v => (v ?? '').trim()));
const faites = (x: ExerciseEditing) => series(x).filter(s => s.faite).length;
/** Seul un nombre passe de la virgule au point : « PDC » et « 8+2 » s'écrivent tels quels. */
const ecrit = (v: string) => (/^\d+,\d+$/.test(v.trim()) ? point(v) : v.trim());
/** « 82,5 kg », mais « PDC » : l'unité ne suit qu'un nombre. */
const enKilos = (c: string) => !c || /\d$/.test(c);
const avecKg = (c: string) => (enKilos(c) ? `${c} kg` : c);
const departEmom = (g: GroupeLu, x: ExerciseEditing) => (g.nature === 'emom'
  ? debutDansLEmom(g.exercices.findIndex(e => e.exercice === x), tempsDuGroupe('emom', g.exercices.length, x.sets, x.clusterMode)) : '');
const reposPris = (x: ExerciseEditing) => { const v = (x.restActual ?? '').trim(); return v && (mmss(v) || v); };

/** La séance du jour : la liste à gauche, la série en cours à droite ; un écran après l'autre au téléphone. */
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
  // Au téléphone, l'exercice ouvert remplace la liste.
  const [ecran, setEcran] = useState(false);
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

  const entrer = (id: string | null | undefined) => {
    setExId(id ?? null); setSerie(null); setEcran(true); setTous(false);
    window.scrollTo({ top: 0 });
  };
  const nomCourant = x ? nomEx(x.name) : '';
  useEffect(() => {
    poserLeTitre(ecran ? { nom: nomCourant, retour: () => setEcran(false) } : null);
    return () => poserLeTitre(null);
  }, [ecran, nomCourant]);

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
  /** L'exercice d'après, ou le bilan quand il n'en reste pas. */
  const exerciceSuivant = () => {
    setSerie(null); setHistorique(false);
    setExId((ordre.find((y, i) => i > ordre.indexOf(x!) && !finie(y)) ?? ordre.find(y => y !== x && !finie(y)))?.id ?? null);
    window.scrollTo({ top: 0 });
  };

  const element = (y: ExerciseEditing, no: string | number, emom = false) => {
    const e = etat(y);
    return (
      <button key={y.id ?? no} type="button" className={`ex ${finie(y) ? 'ok' : ''} ${emom ? 'emo' : ''}`} aria-current={y === x ? 'true' : undefined} onClick={() => entrer(y.id)}>
        <span className="no">{finie(y) && typeof no === 'number' ? <Ic n="ok" /> : no}</span>
        <span><b>{nomEx(y.name)}</b><span className="mut">{volume(y)}{y.aimedRPE && `, RPE ${y.aimedRPE.replace('.', ',')}`}</span></span>
        <span style={{ display: 'grid', gap: 5, justifyItems: 'end' }}>{e && <span className={`pt ${e.ton}`}>{e.texte}</span>}<Pips x={y} /></span>
      </button>
    );
  };
  let numero = 0;
  const parNature = (kine: boolean) => G.filter(g => (g.exercices[0].exercice.kind === 'rehab') === kine);
  const liste = (L: GroupeLu[]) => L.map(g => (g.id
    ? <div key={g.id} className={`grp ${g.chrono ? 'chr' : ''}`}><TitreDeGroupe g={g} />{g.exercices.map(({ exercice: y, index }, k) => {
      const chaine = chaineSansLacher(lignes, index);
      const depart = departEmom(g, y);
      return <Fragment key={y.id ?? k}>{chaine?.debut && <p className="sl">Sans lâcher, {chaine.mouvements} mouvements</p>}{element(y, depart || `${g.lettre}${k + 1}`, !!depart)}</Fragment>;
    })}</div>
    : g.exercices.map(e => element(e.exercice, ++numero))));
  const kine = parNature(true);

  const jours = <BarreDesJours week={week} natures={NATURES} si={tous ? null : si} onChoisir={i => { setChoisie(S[i].id ?? null); setExId(null); setSerie(null); setTous(false); }}
    tous={() => { setTous(true); setEcran(false); }} />;
  if (tous) return <>{jours}<Colonnes week={week} natures={NATURES} onOuvrir={(i, y) => { setChoisie(S[i].id ?? null); entrer(y.id); }} /></>;

  return (
    <>
      {jours}
      <div className="sg">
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
            <header><div style={{ marginRight: 'auto' }}><h3>{nomSeance(s, si)}</h3><span className="pt"><JourDe s={s} w={week} /></span></div><span className="mut">{f} sur {lignes.length} faits</span><ShareSessionDialog session={s} athleteName={athlete} contextLabel={contexte} /></header>
            {lignes.length === 0 && <p className="vide">Rien de prévu dans cette séance.</p>}
            {kine.length > 0 && <div className="grp kn"><div className="gt"><b><Ic n="coeur" />Kiné</b></div>{liste(kine)}</div>}
            {liste(parNature(false))}
          </div>
          {lignes.length > 0 && <button type="button" className="va tel1 liste" onClick={() => entrer(tout ? null : x?.id)}>{tout ? 'Voir le bilan' : f ? 'Continuer la séance' : moi ? 'Commencer la séance' : 'Ouvrir la séance'}</button>}
        </div>
        <div className="saisie">
          {repos && moi && <CarteDuRepos repos={repos} poser={poser} />}
          {tout && !exId ? <Bilan s={s} /> : x && (
            <Exercice key={x.id} x={x} si={si} ei={ei} s={s} g={groupe!} editor={editor} moi={moi} athleteId={athleteId} serie={serie} setSerie={setSerie}
                      suivre={suivre} rester={rester} exerciceSuivant={exerciceSuivant} dernier={!lignes.some(y => y !== x && !finie(y))} historique={historique} setHistorique={setHistorique} />
          )}
        </div>
      </div>
    </>
  );
}

function Exercice({ x, si, ei, s, g, editor, moi, athleteId, serie, setSerie, suivre, rester, exerciceSuivant, dernier, historique, setHistorique }: {
  x: ExerciseEditing; si: number; ei: number; s: SessionEditing; g: GroupeLu; editor: Editeur; moi: boolean; athleteId: string;
  serie: number | null; setSerie: (i: number) => void; suivre: (rang: number) => void; rester: (rang: number | null) => void; exerciceSuivant: () => void; dernier: boolean; historique: boolean; setHistorique: (v: boolean) => void;
}) {
  const S = series(x);
  const { t } = useTranslation();
  const confirmer = useConfirm();
  const { data: techniques = [] } = useObjectifsTechniques(athleteId);
  const points = parMouvementOuverts(techniques).get(cleMouvement(x.name)) ?? [];
  // Une ligne détaillée se lit série par série : le RPE unique n'y revient qu'une fois le détail effacé.
  const [voulu, setVoulu] = useState(() => S.length > 1 && !detaille(x) && enEntier());
  const entier = voulu && !detaille(x);
  const [noteLeRepos, setNoteLeRepos] = useState(false);
  const premiere = S.findIndex(d => !d.faite);
  const rang = serie ?? (premiere < 0 ? S.length - 1 : premiere);
  const { block, weekIndex } = editor.selection;
  const avant = trouve(block?.weeks[weekIndex - 1], s, si, x);
  const chargeAvant = avant && kg(avant.weightDone || avant.weight);
  const video = videoDeLaLigne(x);
  const q = [...precisions(x, false), x.mechano != null && `${x.mechano} s sous tension par série`].filter(Boolean).join(', ');
  const reposPrevu = !g.chrono && (g.rest || x.rest) ? mmss(g.rest || x.rest) : '';
  const chaine = chaineSansLacher(s.exercises, ei);
  const depart = departEmom(g, x);
  const duGroupe = g.id ? [`${g.nom}, ${g.dit}`, depart && `départ ${depart}`, chaine && !chaine.fin && "sans lâcher jusqu'à l'exercice suivant"].filter(Boolean).join(', ')
    : reposPrevu && `Repos ${reposPrevu}`;
  const choisir = async (v: boolean) => {
    if (v && detaille(x)) {
      if (!await confirmer({ title: t('session.effacerLesSeries'), description: t('session.effacerLesSeries_detail'), confirmLabel: t('session.effacer') })) return;
      editor.effacerLeDetailParSerie(si, ei);
      rester(null);
    }
    setVoulu(v); localStorage.setItem(CLE_SAISIE, v ? 'exercice' : 'serie');
  };
  // La série qu'on vient de noter, tant que la suivante attend : elle vaut souvent pour les autres.
  const source = S[rang].faite ? rang : rang - 1;
  const copiable = moi && !entier && !!S[source]?.faite && S.slice(source + 1).some(d => !d.faite);
  /** Une série déjà notée est un fait : la copie ne remplit que les cases vides. */
  const copier = () => {
    const champs = [
      [seriesDeLaLigne(x.feltRPEBySet, x.feltRPE), (n: number, v: string) => editor.updateExerciseSetRPE(si, ei, n, v)],
      [seriesDeLaLigne(x.repsDoneBySet, x.repsDone), (n: number, v: string) => editor.updateExerciseSetValue(si, ei, n, 'reps', v)],
      [seriesDeLaLigne(x.weightDoneBySet, x.weightDone), (n: number, v: string) => editor.updateExerciseSetValue(si, ei, n, 'weight', v)],
    ] as const;
    for (const [L, poser] of champs) {
      const v = (L[source] ?? '').trim();
      if (v) for (let i = source + 1; i < S.length; i++) if (!(L[i] ?? '').trim()) poser(i + 1, v);
    }
    rester(S.length - 1);
  };
  const choix = S.length > 1 && (
    <div className="seg pl" role="group" aria-label="Noter" style={{ marginBottom: 14 }}>
      {([[true, "Tout l'exercice"], [false, 'Série par série']] as const).map(([v, nom]) => (
        <button key={nom} type="button" aria-pressed={entier === v} onClick={() => { if (v !== entier) void choisir(v); }}>{nom}</button>
      ))}
    </div>
  );
  const tete = (
    <>
      <h3 className="gros1" style={{ fontSize: 25, marginBottom: 2 }}>{nomEx(x.name)}</h3>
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
      {copiable && <button type="button" className="b" onClick={copier}><Ic n="cop" />{t('session.copierSurLesSuivantes', { n: source + 1 })}</button>}
      {natureDe(x) === 'amrap' && g.id && !moi && <div className="card" style={{ display: 'flex' }}><b style={{ marginRight: 'auto' }}>Tours faits</b><span className="moy">{x.toursRealises ?? '–'}</span></div>}
      {natureDe(x) === 'amrap' && g.id && moi && (
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}><b style={{ marginRight: 'auto' }}>Tours faits</b>
          <button type="button" className="i r" aria-label="Un tour de moins" disabled={!x.toursRealises} onClick={() => editor.updateExercise(si, ei, 'toursRealises', x.toursRealises ? x.toursRealises - 1 : null)}><Ic n="moins" /></button>
          <span className="moy">{x.toursRealises ?? '–'}</span>
          <button type="button" className="i r" aria-label="Un tour de plus" onClick={() => editor.updateExercise(si, ei, 'toursRealises', (x.toursRealises ?? 0) + 1)}><Ic n="plus" /></button></div>
      )}
      {points.length > 0 && <div className="card" style={{ padding: '14px 20px' }}><span className="ter pt">{points.length > 1 ? 'Points techniques' : 'Point technique'}</span>
        {points.map(p => <p key={p.id} style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{p.texte}</p>)}</div>}
      {x.coachNote && <div className="card" style={{ padding: '14px 20px' }}><span className="ter pt">{x.kind === 'rehab' ? 'De ton kiné' : 'De ton coach'}</span><p>{x.coachNote}</p></div>}
      {moi && <div className="card"><div className="lab"><b style={{ color: 'var(--fg)', fontSize: 15.5 }}>Ta note</b>
        <Zone label="Ta note" placeholder="Ton coach la lira sur cet exercice" valeur={x.athleteFeedback ?? ''} onValider={v => editor.updateExercise(si, ei, 'athleteFeedback', v)} /></div></div>}
      <div className="card tab">
        <div className="pd repris"><SignalerSurLaLigne athleteId={athleteId} ligne={x} jour={s.sessionDate?.slice(0, 10) ?? AUJ()} peutEcrire={moi} /></div>
        {moi ? <button type="button" className="rg" onClick={() => setNoteLeRepos(true)}><span className="g1">Repos pris</span><span>{reposPris(x) || 'À noter'}</span><Ic n="pen" /></button>
          : <div className="rg"><span className="g1">Repos pris</span><span>{reposPris(x) || '–'}</span></div>}
        <button type="button" className="rg" aria-expanded={historique} onClick={() => setHistorique(!historique)}><span className="g1">Historique</span><span>{chargeAvant ? `${avecKg(chargeAvant)} la semaine dernière` : ''}</span><Ic n="chev" /></button>
        {historique && <div className="pd repris"><ExerciseProgression session={s} exerciseIndex={ei} blockWeeks={block?.weeks ?? []} shareBlock={block ? block.name || `Bloc ${block.blockNumber}` : undefined} titre={t('session.surCeBloc')} /></div>}
        {moi && !entier && (
          <div className="pd" style={{ borderTop: '1px solid var(--line)' }}><b>Tes séries</b>
            <div className="sers" style={{ marginTop: 4 }}>{S.map((d, i) => (
              <button key={i} type="button" aria-pressed={rang === i} onClick={() => setSerie(i)}>
                <small>Série {i + 1}</small>
                {d.faite ? <><span>{d.kg && d.kg !== '0' ? `${avecKg(d.kg)} × ` : ''}{d.reps}</span><b className={ecart(d.rpe, x.aimedRPE)}>{d.rpe ? (d.rpe === 'FAIL' ? 'Raté' : `RPE ${ditRPE(d.rpe)}`) : <span className="hot">Sans RPE</span>}</b></>
                  : <><span className="ter">{rang === i ? 'En cours' : 'À faire'}</span><span /></>}
              </button>
            ))}</div></div>
        )}
      </div>
      {noteLeRepos && <Clavier titre="Repos pris" aide={reposPrevu ? `Prévu ${reposPrevu}` : undefined} unite="s" pas={15} valeur={(x.restActual ?? '').trim() || String(parseSeconds(g.rest || x.rest) || '')}
        onFermer={() => setNoteLeRepos(false)} onValider={v => { editor.updateExercise(si, ei, 'restActual', enSecondes(v)); rester(serie); }} />}
    </>
  );
}

/** Toucher un ressenti l'enregistre ; retoucher le même l'efface. */
function Ressenti({ x, rpe, aide, onChange }: { x: ExerciseEditing; rpe: string; aide?: string; onChange: (v: string) => void }) {
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>C'était dur comment ?</b><span className="mut">{x.aimedRPE && `Visé ${x.aimedRPE.replace('.', ',')}`}</span></div>
      <div className="rpe" style={{ gridTemplateColumns: 'repeat(7,1fr)' }}>{RESSENTI.map(([v]) => <button key={v} type="button" aria-pressed={rpe === v} onClick={() => onChange(rpe === v ? '' : v)}>{ditRPE(v)}</button>)}</div>
      <p className="ter pt" style={{ minHeight: 19 }}>{RESSENTI.find(([v]) => v === rpe)?.[1] ?? aide ?? 'Touche pour enregistrer'}</p>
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
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{tours(x)} séries</b><span className="mut">Prévu {volume(x)}</span></div>
        <div className="gb"><span className="kg">{charge || '–'}</span>{enKilos(charge) && <span className="un" style={{ fontSize: 19 }}>kg</span>}<span className="rp">{tours(x)} × {r || '–'}{sec && ' s'}</span></div>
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
  // Une charge écrite dit que la série a eu lieu : avant le ressenti, elle attend donc ici.
  const [charge, setCharge] = useState(lue.faite || rang === 0 ? lue.kg : S[rang - 1].kg);
  const [r, setR] = useState(lue.reps);
  const [touche, setTouche] = useState<'kg' | 'r' | null>(null);
  const sec = x.repsUnit === 'sec';
  const prevu = kg(x.weight);
  const derniereDuGroupe = !g.id || g.exercices.at(-1)?.exercice === x;
  const reposLu = g.chrono || !derniereDuGroupe || !(g.rest || x.rest) ? '' : mmss(g.rest || x.rest);
  const poser = (champ: 'weight' | 'reps', v: string) => editor.updateExerciseSetValue(si, ei, rang + 1, champ, ecrit(v));
  const noter = (rpe: string) => {
    if (rpe !== lue.rpe) editor.updateExerciseSetRPE(si, ei, rang + 1, rpe);
    if (lue.faite) { rester(rang); return; }
    if (charge !== lue.kg) poser('weight', charge);
    // Sans ressenti, ce sont les répétitions qui disent que la série a eu lieu.
    if (r !== lue.reps || !rpe) poser('reps', r);
    suivre(rang);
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
      {!lue.faite && <button type="button" className="b g" onClick={() => noter('')}>Série faite, sans RPE</button>}
      {touche === 'kg' && <Clavier titre="Charge" texte aide={prevu ? `Prévu ${avecKg(prevu)}` : undefined} unite="kg" valeur={charge} pas={2.5} onFermer={() => setTouche(null)} onValider={v => { setCharge(v); if (lue.faite) { poser('weight', v); rester(rang); } }} />}
      {touche === 'r' && <Clavier titre={sec ? 'Secondes' : 'Répétitions'} texte aide={`Prévu ${x.reps ?? '–'}`} unite={sec ? 's' : 'reps'} valeur={r} pas={sec ? 5 : 1} onFermer={() => setTouche(null)} onValider={v => { setR(v); if (lue.faite) { poser('reps', v); rester(rang); } }} />}
    </>
  );
}

function Bilan({ s }: { s: SessionEditing }) {
  const l = s.exercises;
  const m = moyenne(l.map(rpeDeLaLigne));
  const dit = (r: string, k: string) => `${r || '–'}${k && k !== '0' ? ` × ${avecKg(k)}` : ''}`;
  const ecarts = l.filter(x => series(x).some(d => d.faite && (horsPlan(d.kg, x.weight) || horsPlan(d.reps, x.reps) || d.rpe === 'FAIL')));
  return (
    <>
      <div className="card"><div className="ch"><h3 style={{ fontSize: 25 }}>Séance faite</h3></div>
        <div className="stt"><div><small>Soulevé</small><b className="moy">{tonnes(l.reduce((a, x) => a + volumeFait(x), 0))}</b></div>
          <div><small>RPE moyen</small><b className="moy">{m === null ? '–' : fr(Math.round(m * 10) / 10)}</b></div>
          <div><small>Séries</small><b className="moy">{l.reduce((a, x) => a + faites(x), 0)}</b></div></div></div>
      <div className="card"><div className="ch" style={{ margin: 0 }}><h3>Écarts au plan</h3></div>
        {ecarts.length ? ecarts.map((x, i) => (
          <div key={x.id ?? i} className="li"><b className="g1">{nomEx(x.name)}</b><span className="mut">Prévu {dit((x.reps ?? '').trim(), kg(x.weight))}</span>
            <b>Fait {[...new Set(series(x).filter(d => d.faite).map(d => (d.rpe === 'FAIL' ? 'raté' : dit(d.reps, d.kg))))].join(', ')}</b></div>
        )) : <p className="mut">Aucun, tu as suivi le plan.</p>}
        <p className="ter pt" style={{ marginTop: 10 }}>Touche un exercice pour corriger une série</p></div>
    </>
  );
}

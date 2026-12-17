import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDouleurs } from '@/api/hooks/use-douleurs';
import { cleMouvement } from '@/api/hooks/use-objectifs-techniques';
import type { BlockEditing, ExerciseEditing, ObjectifTechnique, SessionEditing, WeekEditing } from '@/api/types';
import { ShareSessionDialog } from '@/components/training/share-session-dialog';
import { todayIso } from '@/lib/dates';
import { estChronometre, grouperExercices, libelleGroupe, tempsDuGroupe, type Groupe } from '@/lib/groupe';
import type { EtatEnregistrement } from '@/lib/patchs-en-attente';
import { seanceAOuvrir } from '@/lib/realise';
import { rpeToNumber } from '@/lib/rpe';
import { chargeSaisie } from '@/lib/weight';
import { lireSeanceEnCours, noterSeanceEnCours } from '@/lib/seance-en-cours';
import { parseSeconds } from '@/lib/time';
import { afficherVariantes } from '@/lib/variantes';
import { formatDecompte } from '@/lib/minuteur';
import { isFreeRest } from '@/components/training/rest';

import {
  Alerte, ChevronBas, ChevronDroite, ChevronGauche, ChevronHaut, Cible, Coche, Croix, Horloge, Lecture, NuageBarre,
  PlusDeGestes,
} from './icones';
import {
  bilanDeLaSeance, compteDeLaSeance, compteDeLaSemaine, couleurRPE, decalagePour, deltaLu, derniereFois, enMinutes,
  estNotee, etatDuBloc, fenetreRPE, formatDeLaLigne, historiqueDuVolet, ligneRepliee, minuteurDeLaLigne, nombre,
  premiereANoter, prescriptionEnGros, rpeDeLaSemaine, semaineAOuvrir, serieEnCours, seriesDeLaLigne, touchesDeCharge,
  touchesDeReps, type SemaineDuVolet,
} from './lecture';
import { RepsParSerie } from './historique';
import { useMinuteur, type MinuteurDeLEcran } from './use-minuteur';
import { Volet } from './volet';
import { VoletGene, VoletGestes, VoletHistorique, VoletMot, VoletRepos, VoletValeur } from './volets';
import './seance-athlete.css';

/** L'ÉCRAN DE SÉANCE DE L'ATHLÈTE, AU TÉLÉPHONE (maquettes du 15 et du 16/12).
 *
 *  À la salle, entre deux séries : quoi mettre sur la barre, puis une trace en
 *  un geste. Le premier exercice pas encore noté est ouvert ; un RPE suffit pour
 *  dire « fait » ; tout le reste — la gêne, un mot, le repos pris, l'historique
 *  — passe derrière un second geste, dans un volet.
 *
 *  ⚠️ IL N'ÉCRIT QUE CE QUE L'ATHLÈTE ÉCRIT DÉJÀ : le RPE (global ou par
 *  série), les reps et la charge faites, le repos pris, un mot, les tours d'un
 *  AMRAP, la forme du jour. La prescription se lit, elle ne se change pas. */

export type ChampDeLAthlete = 'repsDone' | 'weightDone' | 'restActual' | 'athleteFeedback' | 'toursRealises';

export interface EcrituresDeLAthlete {
  rpe: (si: number, ei: number, valeur: string) => void;
  rpeSerie: (si: number, ei: number, serie: number, valeur: string | null) => void;
  valeurSerie: (si: number, ei: number, serie: number, champ: 'reps' | 'weight', valeur: string | null) => void;
  effacerSeries: (si: number, ei: number) => void;
  champ: (si: number, ei: number, champ: ChampDeLAthlete, valeur: string | number | null) => void;
  forme: (si: number, valeur: number | null) => void;
  reessayer: (si: number, ei: number) => void;
}

export type ModeDeLEcran = 'athlete' | 'coach' | 'kine';

export interface SeanceAthleteProps {
  week: WeekEditing;
  weekNumber: number;
  macroNom: string;
  block: BlockEditing;
  blocs: BlockEditing[];
  blocLibelle: (b: BlockEditing) => string;
  sessionInitiale?: string | null;
  athleteId: string;
  athleteName: string;
  objectifsParMouvement: ReadonlyMap<string, ObjectifTechnique[]>;
  etatEnregistrement: EtatEnregistrement;
  horsLigne: boolean;
  etatDeLaLigne: (id: string | undefined) => 'echec' | 'en-attente' | null;
  ecrire: EcrituresDeLAthlete;
  onChoisirSemaine: (blockId: string, weekId: string) => void;
  modes: { actuel: ModeDeLEcran; possibles: ModeDeLEcran[]; choisir: (m: ModeDeLEcran) => void } | null;
  shareContext: string;
}

type VoletOuvert =
  | { genre: 'gene' | 'mot' | 'repos' | 'historique' | 'gestes'; ei: number }
  | { genre: 'valeur'; ei: number; champ: 'reps' | 'weight'; serie: number | null }
  | { genre: 'semaine' }
  | null;

/** L'écran prend toute la hauteur : l'en-tête de l'app s'efface tant qu'il est là. */
function useEcranPlein() {
  useEffect(() => {
    document.documentElement.dataset.ecranSeance = '';
    return () => { delete document.documentElement.dataset.ecranSeance; };
  }, []);
}

export function SeanceAthlete(props: SeanceAthleteProps) {
  const { week, sessionInitiale, ecrire } = props;
  const { t } = useTranslation();
  useEcranPlein();
  const minuteur = useMinuteur();
  const seances = week.sessions ?? [];

  // ⚠️ LA SÉANCE OUVERTE SE DÉCIDE À L'ARRIVÉE, PUIS NE BOUGE PLUS — la règle de
  // `WeekView` : noter un RPE donne une trace, et la recalculer ferait sauter
  // l'écran à la séance suivante sous le doigt.
  const [choisie, setChoisie] = useState<{ semaine: string | undefined; seance: string | null }>(() => ({
    semaine: week.id,
    seance: (sessionInitiale && seances.some(s => s.id === sessionInitiale) ? sessionInitiale : null)
      ?? seanceAOuvrir(seances, todayIso(), lireSeanceEnCours(week.id))?.id ?? null,
  }));
  if (choisie.semaine !== week.id) {
    setChoisie({ semaine: week.id, seance: seanceAOuvrir(seances, todayIso(), lireSeanceEnCours(week.id))?.id ?? null });
  }
  const si = Math.max(0, seances.findIndex(s => s.id === choisie.seance));
  const session = seances[si];

  const [volet, setVolet] = useState<VoletOuvert>(null);
  const fermerVolet = () => setVolet(null);

  if (!session) {
    return (
      <div className="sa ecran">
        <Haut {...props} session={null} onSemaine={() => setVolet({ genre: 'semaine' })} />
        <p className="vide-liste">{t('seanceAthlete.aucuneSeance')}</p>
        <VoletSemaine {...props} ouvert={volet?.genre === 'semaine'} onFermer={fermerVolet} />
      </div>
    );
  }

  const choisir = (id: string) => {
    setChoisie({ semaine: week.id, seance: id });
    noterSeanceEnCours(week.id, id);
  };

  return (
    <div className="sa ecran" data-seance-athlete>
      <Haut {...props} session={session} onSemaine={() => setVolet({ genre: 'semaine' })} />
      <Onglets seances={seances} ici={si} onChoisir={choisir} forme={session.formOfTheDay}
               onForme={v => ecrire.forme(si, v)} key={session.id} />
      <ListeDeLaSeance {...props} session={session} si={si} minuteur={minuteur}
                       onVolet={setVolet} key={`${week.id}:${session.id}`} />
      {minuteur.minuteur && <div className="place-du-minuteur" aria-hidden />}
      {minuteur.minuteur && minuteur.lecture && <BarreDuMinuteur m={minuteur} />}

      <VoletSemaine {...props} ouvert={volet?.genre === 'semaine'} onFermer={fermerVolet} />
      {volet && volet.genre !== 'semaine' && session.exercises[volet.ei] && (
        <VoletDeLaLigne {...props} session={session} si={si} volet={volet} minuteur={minuteur} onFermer={fermerVolet}
                        onVolet={setVolet} />
      )}
    </div>
  );
}

/* ── Le haut ──────────────────────────────────────────────────────────────── */

function Statut({ etat, horsLigne }: { etat: EtatEnregistrement; horsLigne: boolean }) {
  const { t } = useTranslation();
  if (etat === 'echec') return <span className="statut echec" aria-live="polite"><Alerte />{t('seanceAthlete.statutEchec')}</span>;
  if (etat === 'en-attente' || (horsLigne && etat !== 'repos'))
    return <span className="statut attente" aria-live="polite"><NuageBarre />{t('seanceAthlete.statutAttente')}</span>;
  if (etat === 'en-cours') return <span className="statut ok" aria-live="polite">{t('seanceAthlete.statutEnCours')}</span>;
  if (etat === 'enregistre') return <span className="statut ok" aria-live="polite"><Coche />{t('seanceAthlete.statutEnregistre')}</span>;
  return null;
}

function Haut({ session, macroNom, block, blocLibelle, weekNumber, etatEnregistrement, horsLigne, onSemaine }:
  SeanceAthleteProps & { session: SessionEditing | null; onSemaine: () => void }) {
  const { t } = useTranslation();
  const c = session ? compteDeLaSeance(session) : null;
  const ou = [macroNom, blocLibelle(block), t('periodization.semaineN', { n: weekNumber })].filter(Boolean).join(' · ');
  return (
    <div className="haut">
      <div className="l1">
        <h2>{session?.name || '—'}</h2>
        <Statut etat={etatEnregistrement} horsLigne={horsLigne} />
        {c && <span className="compte" aria-label={t('seanceAthlete.compteAria', { notees: c.notees, total: c.total })}>
          <b>{c.notees}</b>/{c.total}</span>}
      </div>
      <button type="button" className="ou" onClick={onSemaine} aria-haspopup="dialog">{ou} <ChevronBas /></button>
    </div>
  );
}

function Onglets({ seances, ici, onChoisir, forme, onForme }: {
  seances: SessionEditing[]; ici: number; onChoisir: (id: string) => void;
  forme: number | null; onForme: (v: number | null) => void;
}) {
  const { t } = useTranslation();
  const [changerLaForme, setChangerLaForme] = useState(false);
  const formeNotee = forme !== null && forme !== undefined;
  return (
    <>
      <div className="seances" role="tablist" aria-label={t('seanceAthlete.seancesDeLaSemaine')}>
        {seances.map((s, i) => {
          const c = compteDeLaSeance(s);
          return (
            <button key={s.id ?? i} type="button" role="tab" aria-selected={i === ici}
                    className={i === ici ? 'ici' : undefined} onClick={() => s.id && onChoisir(s.id)}>
              {s.name || t('seanceAthlete.seanceN', { n: i + 1 })}
              {i !== ici && <small>{c.notees}/{c.total}</small>}
            </button>
          );
        })}
        {formeNotee && !changerLaForme && (
          <button type="button" className="forme" onClick={() => setChangerLaForme(true)}
                  aria-label={t('seanceAthlete.changerLaForme', { n: forme })}>
            {t('seanceAthlete.forme')}<b>{forme}/5</b>
          </button>
        )}
      </div>
      {(!formeNotee || changerLaForme) && (
        <div className="formeq" role="radiogroup" aria-label={t('seanceAthlete.formeDuJour')}>
          <span className="q">{t('seanceAthlete.formeDuJour')}</span>
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} type="button" role="radio" aria-checked={forme === n}
                    className={`touche${forme === n ? ' choisie' : ''}`}
                    onClick={() => { onForme(forme === n ? null : n); setChangerLaForme(false); }}>{n}</button>
          ))}
        </div>
      )}
    </>
  );
}

/* ── La liste ─────────────────────────────────────────────────────────────── */

interface ContexteDeLigne {
  dansUnChrono: boolean;
  /** Le repos du groupe, qui se prend en fin de tour : il remplace celui de la ligne. */
  reposDuGroupe: string | null;
  dans: boolean;
  minute: string | null;
}

function contexteDe(g: Groupe, rang: number, t: (k: string, o?: Record<string, unknown>) => string): ContexteDeLigne {
  if (!g.id) return { dansUnChrono: false, reposDuGroupe: null, dans: false, minute: null };
  const chrono = estChronometre(g.nature);
  const temps = tempsDuGroupe(g.nature, g.exercices.length, g.sets, g.exercices[0]?.exercice.clusterMode ?? null);
  const minute = g.nature === 'emom'
    ? (!temps || temps.intervalle === 60 ? t('seanceAthlete.minuteN', { n: rang + 1 }) : `${enMinutes(rang * temps.intervalle) || '0\''}`)
    : null;
  return { dansUnChrono: chrono, reposDuGroupe: chrono ? null : (g.rest ?? ''), dans: true, minute };
}

function ListeDeLaSeance(props: SeanceAthleteProps & {
  session: SessionEditing; si: number; minuteur: MinuteurDeLEcran; onVolet: (v: VoletOuvert) => void;
}) {
  const { session, si, ecrire, athleteId, athleteName, shareContext } = props;
  const { t } = useTranslation();
  const { data: douleurs = [] } = useDouleurs(athleteId);
  const genesNotees = useMemo(() => new Set(douleurs.flatMap(d => d.derniere?.exercices.map(e => e.exerciseId) ?? [])), [douleurs]);
  const [ouverte, setOuverte] = useState<number | null>(() => premiereANoter(session));
  const avance = useRef<number | null>(null);
  useEffect(() => () => { if (avance.current) window.clearTimeout(avance.current); }, []);

  /** Noter une ligne la replie et ouvre la suivante à noter — après un temps,
   *  pour que la touche dorée se voie. */
  const apresLaNote = (ei: number) => {
    if (avance.current) window.clearTimeout(avance.current);
    avance.current = window.setTimeout(() => {
      setOuverte(o => {
        if (o !== ei) return o;
        const suivante = session.exercises.findIndex((e, i) => i > ei && e.kind !== 'warmup' && !estNotee(e));
        return suivante >= 0 ? suivante : null;
      });
    }, 380);
  };

  const groupes = grouperExercices(session);
  const compte = compteDeLaSeance(session);
  const fini = compte.total > 0 && compte.notees === compte.total;

  if (session.exercises.length === 0) return <p className="vide-liste">{t('seanceAthlete.seanceVide')}</p>;

  const ligne = (g: Groupe, ex: ExerciseEditing, ei: number, rang: number) => (
    <Ligne key={ex.id ?? ei} {...props} ex={ex} ei={ei} ctx={contexteDe(g, rang, t)}
           ouverte={ouverte === ei} onOuvrir={() => setOuverte(ei)} onFermer={() => setOuverte(null)}
           gene={!!ex.id && genesNotees.has(ex.id)} apresLaNote={() => apresLaNote(ei)} />
  );

  return (
    <div className="liste">
      {groupes.map((g, gi) => {
        if (!g.id) return ligne(g, g.exercices[0].exercice, g.exercices[0].index, 0);
        const membres = g.exercices.map(({ exercice, index }, rang) => ligne(g, exercice, index, rang));
        const entete = <EnTeteDeGroupe key={`g${gi}`} g={g} minuteur={props.minuteur} />;
        if (g.nature !== 'amrap') return [entete, ...membres];
        // L'AMRAP se commande en bloc : sa durée, puis les tours bouclés.
        const dernier = g.exercices[g.exercices.length - 1];
        const tours = dernier.exercice.toursRealises;
        return (
          <div className="ouvert" style={{ paddingBottom: 0 }} key={`a${gi}`}>
            <EnTeteDeGroupe g={g} minuteur={props.minuteur} premier />
            <div className="tours">
              <span className="lab">{t('seanceAthlete.toursBoucles')}</span>
              <button type="button" className="touche" aria-label={t('seanceAthlete.tourEnMoins')} disabled={!tours}
                      onClick={() => ecrire.champ(si, dernier.index, 'toursRealises', tours ? tours - 1 : null)}>−</button>
              <span className="n" aria-live="polite">{tours ?? 0}</span>
              <button type="button" className="touche" aria-label={t('seanceAthlete.tourEnPlus')}
                      onClick={() => ecrire.champ(si, dernier.index, 'toursRealises', (tours ?? 0) + 1)}>+</button>
            </div>
            {membres}
          </div>
        );
      })}

      {fini && <Fin session={session} athleteName={athleteName} shareContext={shareContext} />}
    </div>
  );
}

function EnTeteDeGroupe({ g, minuteur, premier = false }: { g: Groupe; minuteur: MinuteurDeLEcran; premier?: boolean }) {
  const { t } = useTranslation();
  const n = g.exercices.length;
  const chrono = estChronometre(g.nature);
  const premiere = g.exercices[0]?.exercice;
  const temps = tempsDuGroupe(g.nature, n, g.sets, premiere?.clusterMode ?? null);
  const tours = (g.sets ?? '').trim();
  const repos = (g.rest ?? '').trim();
  const reposLu = repos && !isFreeRest(repos) ? enMinutes(parseSeconds(repos)) || repos : '';
  const libelle = libelleGroupe(n, g.nature);
  let detail: React.ReactNode;
  if (g.nature === 'amrap') {
    detail = (
      <>
        {temps && (
          <button type="button" className="temps" onClick={() => minuteur.lancerAmrap(premiere?.id ?? null, temps.intervalle)}
                  aria-label={t('seanceAthlete.lancerAmrap')}>
            <small className="temps">{enMinutes(temps.intervalle)}</small>
          </button>
        )}
        <small>{t('seanceAthlete.pasDeRepos')}</small>
      </>
    );
  } else if (g.nature === 'emom') {
    const morceaux = [tours && t('seanceAthlete.toursN', { count: Number(tours) || 0, n: tours }),
                      temps && t('seanceAthlete.parMouv', { duree: enMinutes(temps.intervalle) }),
                      temps?.total && t('seanceAthlete.totalDuree', { duree: enMinutes(temps.total) })].filter(Boolean).join(' · ');
    detail = temps
      ? <button type="button" onClick={() => minuteur.lancerEmom(premiere?.id ?? null, temps.intervalle, n * (Number(tours) || 1))}
                aria-label={t('seanceAthlete.lancerEmom')}><small>{morceaux}</small></button>
      : <small>{morceaux}</small>;
  } else if (g.nature === 'dropset') {
    detail = <small>{t('seanceAthlete.dropsetDetail')}</small>;
  } else {
    detail = <small>{[tours && t('seanceAthlete.toursN', { count: Number(tours) || 0, n: tours }),
                      reposLu && t('seanceAthlete.reposEnFinDeTour', { duree: reposLu })].filter(Boolean).join(' · ')}</small>;
  }
  return (
    <div className={`groupe${chrono ? ' bleu' : ''}`} style={premier ? { paddingTop: 12 } : undefined}>
      {libelle.charAt(0) + libelle.slice(1).toLowerCase()} {detail}
    </div>
  );
}

/* ── Une ligne ───────────────────────────────────────────────────────────── */

function NomDeLaLigne({ ex, objectifs }: { ex: ExerciseEditing; objectifs: ReadonlyMap<string, ObjectifTechnique[]> }) {
  const { t } = useTranslation();
  const variante = afficherVariantes(ex.variant);
  const nObjectifs = objectifs.get(cleMouvement(ex.name))?.length ?? 0;
  return (
    <div className="nom">
      {ex.name || '—'} <small>{variante}</small>
      {nObjectifs > 0 && (
        <span className="cible" aria-label={t('seanceAthlete.objectifsOuverts', { count: nObjectifs })}><Cible />{nObjectifs}</span>
      )}
    </div>
  );
}

function PrescriptionRepliee({ ex, ctx }: { ex: ExerciseEditing; ctx: ContexteDeLigne }) {
  const { t } = useTranslation();
  const r = ligneRepliee(ex, { dansUnChrono: ctx.dansUnChrono, reposDuGroupe: ctx.dans });
  return (
    <div className="presc">
      {r.format && <span className={`fmt${r.format.bleu ? '' : ' or'}`}>{r.format.texte}</span>}
      {r.format && ' '}
      {r.volume}
      {r.charge && <> · <b>{r.charge}</b></>}
      {r.prevu && <> <span className="muet">{t('seanceAthlete.prevuValeur', { valeur: r.prevu })}</span></>}
      {r.repos && <> · {t('seanceAthlete.reposDuree', { duree: r.repos })}</>}
    </div>
  );
}

function EtatDeLaLigne({ ex, etat }: { ex: ExerciseEditing; etat: 'echec' | 'en-attente' | null }) {
  const { t } = useTranslation();
  if (!estNotee(ex)) return <span className="etat" />;
  const rpe = (ex.feltRPE ?? '').trim() || ex.feltRPEBySet.filter(v => v.trim()).at(-1) || '';
  if (etat === 'echec') return <span className="etat echec" title={t('seanceAthlete.statutEchec')}><Alerte />{rpe}</span>;
  if (etat === 'en-attente') return <span className="etat attente" title={t('seanceAthlete.statutAttente')}><NuageBarre />{rpe}</span>;
  return <span className={`etat fait ${couleurRPE(rpe) ?? ''}`} aria-label={t('seanceAthlete.rpeNote', { rpe })}>{rpe}</span>;
}

/** Une case de série qu'on TAPE : vide, elle montre le prévu en gris, et rien
 *  n'est écrit ; seul ce que l'athlète saisit devient un réalisé. */
function CaseDeSerie({ valeur, prevu, label, onEcrire }: {
  valeur: string; prevu: string; label: string; onEcrire: (v: string | null) => void;
}) {
  const [saisie, setSaisie] = useState(valeur);
  useEffect(() => { setSaisie(valeur); }, [valeur]);
  const valider = () => {
    const v = saisie.trim().replace(',', '.');
    if (v !== valeur) onEcrire(v || null);
  };
  return (
    <input className={`case${valeur && valeur !== prevu ? ' ecart' : ''}`} inputMode="decimal" enterKeyHint="done"
           value={saisie} placeholder={prevu || '—'} aria-label={label}
           onChange={e => setSaisie(e.target.value)} onBlur={valider}
           onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}

function ErreurDeLaLigne({ onReessayer }: { onReessayer: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="erreur-ligne" role="alert">
      <Alerte />{t('seanceAthlete.pasEnregistre')}
      <button type="button" className="lien" onClick={onReessayer}>{t('seanceAthlete.reessayer')}</button>
    </div>
  );
}

function Ligne(props: SeanceAthleteProps & {
  session: SessionEditing; si: number; minuteur: MinuteurDeLEcran; onVolet: (v: VoletOuvert) => void;
  ex: ExerciseEditing; ei: number; ctx: ContexteDeLigne; ouverte: boolean; gene: boolean;
  onOuvrir: () => void; onFermer: () => void; apresLaNote: () => void;
}) {
  const { ex, ei, si, ctx, ouverte, objectifsParMouvement, etatDeLaLigne, ecrire } = props;
  const { t } = useTranslation();
  const etat = etatDeLaLigne(ex.id);
  const classes = `ex${ctx.dans ? ' dans' : ''}${estNotee(ex) ? ' faite' : ''}`;
  const tete = (
    <>
      <span className="rang">{ei + 1}</span>
      <div>
        {ctx.minute && <div className="min">{ctx.minute}</div>}
        <NomDeLaLigne ex={ex} objectifs={objectifsParMouvement} />
        {!ouverte && <PrescriptionRepliee ex={ex} ctx={ctx} />}
      </div>
    </>
  );

  if (!ouverte) {
    const bouton = (
      <button type="button" className={classes} onClick={props.onOuvrir} aria-expanded={false} data-ligne={ex.id}>
        {tete}<EtatDeLaLigne ex={ex} etat={etat} />
      </button>
    );
    if (etat !== 'echec') return bouton;
    return (
      <div className="ouvert" style={{ paddingBottom: 0 }}>
        {bouton}
        <ErreurDeLaLigne onReessayer={() => ecrire.reessayer(si, ei)} />
      </div>
    );
  }

  return (
    <div className="ouvert" data-ligne-ouverte={ex.id}>
      <button type="button" className={classes} onClick={props.onFermer} aria-expanded data-ligne={ex.id}>
        {tete}
        {etat ? <EtatDeLaLigne ex={ex} etat={etat} /> : <span className="etat" aria-label={t('seanceAthlete.replier')}><ChevronHaut /></span>}
      </button>
      {etat === 'echec' && <ErreurDeLaLigne onReessayer={() => ecrire.reessayer(si, ei)} />}
      <LigneOuverte {...props} />
    </div>
  );
}

function LigneOuverte(props: SeanceAthleteProps & {
  session: SessionEditing; si: number; minuteur: MinuteurDeLEcran; onVolet: (v: VoletOuvert) => void;
  ex: ExerciseEditing; ei: number; ctx: ContexteDeLigne; gene: boolean; apresLaNote: () => void;
}) {
  const { ex, ei, si, ctx, ecrire, minuteur, onVolet, gene } = props;
  const { t } = useTranslation();
  const detail = ex.feltRPEBySet.length > 0 || ex.repsDoneBySet.length > 0 || ex.weightDoneBySet.length > 0;
  const [parSerie, setParSerie] = useState(detail);
  const enSeries = parSerie || detail;
  const series = seriesDeLaLigne(ex);
  const [serieChoisie, setSerieChoisie] = useState<number | null>(null);
  const active = serieChoisie ?? serieEnCours(series);
  const valeurDuClavier = enSeries ? series[active]?.rpe ?? '' : (ex.feltRPE ?? '').trim();
  const [decalage, setDecalage] = useState(() => decalagePour(ex.aimedRPE, valeurDuClavier));
  const fenetre = fenetreRPE(ex.aimedRPE, decalage);
  const vise = (ex.aimedRPE ?? '').trim();
  const gros = prescriptionEnGros(ex);
  const reposDuGroupe = ctx.dans ? (props.session.exercises[ei]?.groupId ? grouperExercices(props.session)
    .find(g => g.exercices.some(e => e.index === ei))?.rest ?? null : null) : null;
  const aLancer = minuteurDeLaLigne(ex, ctx.dansUnChrono ? null : reposDuGroupe);
  const format = formatDeLaLigne(ex);
  const elastique = (ex.assistance ?? '').trim();

  const choisirRPE = (v: string) => {
    if (enSeries) {
      const actuelle = series[active]?.rpe ?? '';
      ecrire.rpeSerie(si, ei, active + 1, actuelle === v ? null : v);
      setSerieChoisie(null);
      return;
    }
    const actuelle = (ex.feltRPE ?? '').trim();
    ecrire.rpe(si, ei, actuelle === v ? '' : v);
    if (actuelle !== v) props.apresLaNote();
  };

  const prevu: React.ReactNode[] = [];
  if (gros.prevu.charge || gros.prevu.reps) {
    prevu.push(t('seanceAthlete.prevuValeur', { valeur: [gros.prevu.reps && t('seanceAthlete.nReps', { reps: gros.prevu.reps }), gros.prevu.charge].filter(Boolean).join(' · ') }));
  }
  if (elastique) {
    prevu.push(<>{t(ex.assistanceResiste ? 'seanceAthlete.contreElastique' : 'seanceAthlete.avecElastique')} <span className="or">{elastique}</span></>);
  }
  if (format && (aLancer?.genre === 'emom' || aLancer?.genre === 'amrap' || !format.bleu)) {
    const suite = aLancer?.genre === 'emom'
      ? ` · ${aLancer.intervalle === 60 ? t('seanceAthlete.toutesLesMinutes') : t('seanceAthlete.toutesLes', { duree: enMinutes(aLancer.intervalle) })}`
      : '';
    prevu.push(<span className={`fmt${format.bleu ? '' : ' or'}`}>{format.texte}{suite}</span>);
  }
  const note = (ex.coachNote ?? '').trim();
  const derniere = useMemo(
    () => derniereFois(historiqueDuVolet(props.session, ei, props.block.weeks ?? [], props.week.weekNumber)),
    [props.session, ei, props.block.weeks, props.week.weekNumber]);

  const valeur = (champ: 'reps' | 'weight', serie: number | null) => onVolet({ genre: 'valeur', ei, champ, serie });

  return (
    <>
      <div className="auj" style={enSeries ? { paddingBottom: 0 } : undefined}>
        {enSeries ? (
          <div className="prevu" style={{ marginTop: 0 }}>
            {t('seanceAthlete.prevuValeur', { valeur: [
              [ex.sets, ex.reps].filter(v => (v ?? '').trim()).join(' × '),
              gros.charge && !gros.charge.ecart ? t('seanceAthlete.aCharge', { kg: gros.charge.valeur }) : (ex.weight ?? '').trim() ? t('seanceAthlete.aCharge', { kg: ex.weight }) : '',
            ].filter(Boolean).join(' ') })}
          </div>
        ) : (
          <div className="gros">
            {gros.series && <span className="val">{gros.series}</span>}
            {gros.series && gros.reps.valeur && <span className="x">×</span>}
            {gros.reps.valeur && (
              <button type="button" className={`val${gros.reps.ecart ? ' ecart' : ''}`} onClick={() => valeur('reps', null)}
                      aria-label={t('seanceAthlete.corrigerLesReps', { valeur: gros.reps.valeur })}>{gros.reps.valeur}</button>
            )}
            {gros.reps.secondes && <span className="u">s</span>}
            {gros.charge && (
              <>
                <span className="x">{t('seanceAthlete.a')}</span>
                <button type="button" className="val kg" onClick={() => valeur('weight', null)}
                        aria-label={t('seanceAthlete.corrigerLaCharge', { valeur: gros.charge.valeur })}>{gros.charge.valeur}</button>
                <span className="u">kg</span>
              </>
            )}
          </div>
        )}
        {!enSeries && prevu.map((p, i) => <div key={i} className="prevu">{p}</div>)}
        {note && <div className="prevu">« {note} »</div>}
        <div className="sousl">
          {aLancer?.genre === 'repos' && (
            <button type="button" className="repos" onClick={() => minuteur.lancerRepos(ex.id ?? null, aLancer.duree)}>
              <Horloge />{t('seanceAthlete.reposDuree', { duree: enMinutes(aLancer.duree) })}
            </button>
          )}
          {aLancer?.genre === 'emom' && (
            <button type="button" className="lancer" onClick={() => minuteur.lancerEmom(ex.id ?? null, aLancer.intervalle, aLancer.tours)}>
              <Lecture />{t('seanceAthlete.lancerEmom')}
            </button>
          )}
          {aLancer?.genre === 'amrap' && (
            <button type="button" className="lancer" onClick={() => minuteur.lancerAmrap(ex.id ?? null, aLancer.duree)}>
              <Lecture />{t('seanceAthlete.lancerAmrap')}
            </button>
          )}
          <button type="button" className="histo" onClick={() => onVolet({ genre: 'historique', ei })}>
            {t('seanceAthlete.historique')}<ChevronDroite />
          </button>
          <button type="button" className="gestes" onClick={() => onVolet({ genre: 'gestes', ei })}
                  aria-label={t('seanceAthlete.autresGestes')} aria-haspopup="dialog">
            <PlusDeGestes />
            {gene ? <i aria-label={t('seanceAthlete.geneNotee')} />
              : (ex.athleteFeedback ?? '').trim() && <i className="point-or" aria-label={t('seanceAthlete.motLaisse')} />}
          </button>
          {(ex.tempo ?? '').trim() && <span>{t('seanceAthlete.tempo', { tempo: ex.tempo!.trim() })}</span>}
          {(ex.video || ex.link) && (
            <a className="histo" href={(ex.video || ex.link)!} target="_blank" rel="noreferrer">{t('seanceAthlete.video')}<ChevronDroite /></a>
          )}
        </div>
      </div>

      {derniere && <LaDerniereFois s={derniere} onOuvrir={() => onVolet({ genre: 'historique', ei })} />}

      <div className="rpe" style={enSeries ? { paddingTop: 8 } : undefined}>
        <div className="tete">
          <span className="lab">{enSeries ? t('seanceAthlete.serieParSerieTitre') : t('seanceAthlete.tonRPE')}</span>
          {vise && <span className="vise">{t('seanceAthlete.vise', { rpe: vise })}</span>}
          <button type="button" className="lien" onClick={() => {
            if (enSeries) { if (detail) ecrire.effacerSeries(si, ei); setParSerie(false); }
            else setParSerie(true);
          }}>{enSeries ? t('seanceAthlete.unSeulRPE') : t('seanceAthlete.serieParSerie')}</button>
        </div>
        {!enSeries && <Clavier fenetre={fenetre} vise={vise} valeur={valeurDuClavier} onDecaler={d => setDecalage(x => x + d)} onChoisir={choisirRPE} />}
      </div>

      {enSeries && (
        <div className="series">
          <div className="s en-tete"><span className="n" /><span>{t('seanceAthlete.reps')}</span><span>{t('seanceAthlete.charge')}</span><span>RPE</span></div>
          {series.map((s, i) => (
            <div className="s" key={i}>
              <span className="n">{i + 1}</span>
              <CaseDeSerie valeur={(ex.repsDoneBySet[i] ?? '').trim()} prevu={(ex.reps ?? '').trim()}
                           label={t('seanceAthlete.repsSerieN', { n: i + 1 })}
                           onEcrire={v => ecrire.valeurSerie(si, ei, i + 1, 'reps', v)} />
              <CaseDeSerie valeur={(ex.weightDoneBySet[i] ?? '').trim()} prevu={chargeSaisie(ex.weight) ? nombre(chargeSaisie(ex.weight)!) : ''}
                           label={t('seanceAthlete.chargeSerieN', { n: i + 1 })}
                           onEcrire={v => ecrire.valeurSerie(si, ei, i + 1, 'weight', v)} />
              <button type="button" onClick={() => setSerieChoisie(i)} aria-pressed={i === active}
                      aria-label={t('seanceAthlete.rpeDeLaSerie', { n: i + 1 })}
                      className={s.rpe ? `r ${couleurRPE(s.rpe) ?? ''}${i === active ? ' ici' : ''}` : i === active ? 'att' : 'att'}>
                {s.rpe || (i === active ? t('seanceAthlete.aNoter') : '')}
              </button>
            </div>
          ))}
          <div className="active">
            <Clavier fenetre={fenetre} vise={vise} valeur={valeurDuClavier} onDecaler={d => setDecalage(x => x + d)} onChoisir={choisirRPE} />
          </div>
        </div>
      )}

    </>
  );
}

/** CE QUI A ÉTÉ FAIT LA DERNIÈRE FOIS, au moment de le refaire : reps, charge,
 *  repos, RPE et le mot. Un toucher ouvre l'historique entier. */
function LaDerniereFois({ s, onOuvrir }: { s: SemaineDuVolet; onOuvrir: () => void }) {
  const { t } = useTranslation();
  const reps = s.repsParSerie ? <RepsParSerie reps={s.repsParSerie} /> : s.notee ? s.volume : null;
  const rpe = rpeDeLaSemaine(s);
  const morceaux: React.ReactNode[] = [];
  if (reps || s.chargeLue) {
    morceaux.push(<>{reps}{reps && s.chargeLue && ' '}{s.chargeLue && (reps ? t('seanceAthlete.aCharge', { kg: s.chargeLue }) : `${s.chargeLue} kg`)}</>);
  }
  if (s.repos) morceaux.push(t('seanceAthlete.reposDuree', { duree: s.repos }));
  if (rpe) morceaux.push(`RPE ${rpe}`);
  return (
    <button type="button" className="rappel" onClick={onOuvrir} data-semaine={s.label}>
      <span className="t"><b>{s.label}</b>{t('seanceAthlete.laDerniereFois')}<ChevronDroite /></span>
      {morceaux.length > 0 && (
        <span className="d">{morceaux.map((m, i) => <Fragment key={i}>{i > 0 && ' · '}{m}</Fragment>)}</span>
      )}
      {s.mot && <span className="m">«&nbsp;{s.mot}&nbsp;»</span>}
    </button>
  );
}

function Clavier({ fenetre, vise, valeur, onDecaler, onChoisir }: {
  fenetre: ReturnType<typeof fenetreRPE>; vise: string; valeur: string;
  onDecaler: (d: number) => void; onChoisir: (v: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="clavier" role="radiogroup" aria-label={t('seanceAthlete.tonRPE')}>
      <button type="button" className="touche bord" disabled={!fenetre.avant} onClick={() => onDecaler(-1)}
              aria-label={t('seanceAthlete.rpePlusBas')}><ChevronGauche /></button>
      {fenetre.touches.map(v => (
        <button key={v} type="button" role="radio" aria-checked={valeur === v}
                className={`touche${v === vise ? ' visee' : ''}${valeur === v ? ' choisie' : ''}`}
                onClick={() => onChoisir(v)}>{v === 'FAIL' ? '✕' : v === 'Sub5' ? '<5' : v}</button>
      ))}
      <button type="button" className="touche bord" disabled={!fenetre.apres} onClick={() => onDecaler(1)}
              aria-label={t('seanceAthlete.rpePlusHaut')}><ChevronDroite /></button>
    </div>
  );
}

/* ── La fin ───────────────────────────────────────────────────────────────── */

function Fin({ session, athleteName, shareContext }: { session: SessionEditing; athleteName: string; shareContext: string }) {
  const { t } = useTranslation();
  const b = bilanDeLaSeance(session);
  return (
    <div className="fin">
      <h3>{t('seanceAthlete.seanceFaite')}</h3>
      <div className="bilan">
        {b.rpeMoyen !== null && (
          <>
            <span className="k">{t('seanceAthlete.rpeMoyen')}</span>
            <span className="val">{nombre(Math.round(b.rpeMoyen * 10) / 10)}
              {b.viseMoyen !== null && <span className="muet"> · {t('seanceAthlete.vise', { rpe: nombre(Math.round(b.viseMoyen * 10) / 10) })}</span>}</span>
          </>
        )}
        {b.ecarts.length > 0 && (
          <>
            <span className="k">{t('seanceAthlete.ecartsAuPrevu')}</span>
            <span className="val">{b.ecarts.map(e => `${e.nom} ${deltaLu(e.delta)}`).join(' · ')}</span>
          </>
        )}
      </div>
      <div className="actions">
        <ShareSessionDialog session={session} athleteName={athleteName} contextLabel={shareContext}
                            className="bouton principal">{t('seanceAthlete.partager')}</ShareSessionDialog>
      </div>
    </div>
  );
}

/* ── Le minuteur ─────────────────────────────────────────────────────────── */

function BarreDuMinuteur({ m }: { m: MinuteurDeLEcran }) {
  const { t } = useTranslation();
  const mn = m.minuteur!;
  const l = m.lecture!;
  const enPause = mn.enMarcheDepuis === null;
  const lab = mn.genre === 'repos' ? t('seanceAthlete.minuteurRepos') : mn.genre === 'emom' ? 'EMOM' : 'AMRAP';
  const sur = mn.genre === 'emom'
    ? t('seanceAthlete.tourXsurN', { x: l.tour, n: mn.tours })
    : t('seanceAthlete.surDuree', { duree: enMinutes(mn.intervalleMs / 1000) });
  return (
    <div className="sa repos-barre" role="timer" aria-live="off" style={{ '--fait': `${Math.round(l.fait * 100)}%` } as React.CSSProperties}>
      <span className="lab">{lab}</span>
      <span className={`t${l.resteMs < 0 ? ' depasse' : ''}`}>{formatDecompte(l.resteMs)}</span>
      <span className="sur">{sur}</span>
      {mn.genre === 'repos'
        ? <button type="button" className="b" onClick={m.plus30}>{t('seanceAthlete.plus30')}</button>
        : <button type="button" className="b" onClick={m.basculerPause}>{enPause ? t('seanceAthlete.reprendre') : t('seanceAthlete.pause')}</button>}
      <button type="button" className="b" onClick={m.fermer} aria-label={t('seanceAthlete.arreterLeMinuteur')}><Croix /></button>
    </div>
  );
}

/* ── Les volets d'une ligne ───────────────────────────────────────────────── */

function VoletDeLaLigne(props: SeanceAthleteProps & {
  session: SessionEditing; si: number; volet: Exclude<VoletOuvert, null | { genre: 'semaine' }>;
  minuteur: MinuteurDeLEcran; onFermer: () => void; onVolet: (v: VoletOuvert) => void;
}) {
  const { session, si, volet, ecrire, onFermer } = props;
  const { t } = useTranslation();
  const ex = session.exercises[volet.ei];
  const { data: douleurs = [] } = useDouleurs(props.athleteId);
  const gene = !!ex?.id && douleurs.some(d => d.derniere?.exercices.some(e => e.exerciseId === ex.id));
  const ei = volet.ei;
  if (volet.genre === 'gestes') {
    return <VoletGestes ouvert onFermer={onFermer} ligne={ex} gene={gene}
                        onChoisir={v => props.onVolet(v === 'reps' || v === 'weight'
                          ? { genre: 'valeur', ei, champ: v, serie: null } : { genre: v, ei })} />;
  }
  if (volet.genre === 'gene') {
    return <VoletGene ouvert onFermer={onFermer} athleteId={props.athleteId} ligne={ex} jour={session.sessionDate ?? todayIso()} />;
  }
  if (volet.genre === 'mot') {
    return <VoletMot ouvert onFermer={onFermer} ligne={ex} onEnregistrer={m => ecrire.champ(si, ei, 'athleteFeedback', m || null)} />;
  }
  if (volet.genre === 'repos') {
    const g = grouperExercices(session).find(x => x.exercices.some(e => e.index === ei));
    const prescrit = parseSeconds(g?.id && !estChronometre(g.nature) ? g.rest : ex.rest);
    return <VoletRepos ouvert onFermer={onFermer} ligne={ex} prescrit={prescrit} mesure={props.minuteur.mesure(ex.id)}
                       onEnregistrer={s => ecrire.champ(si, ei, 'restActual', s ? String(s) : null)} />;
  }
  if (volet.genre === 'historique') {
    return <VoletHistorique ouvert onFermer={onFermer} session={session} exerciseIndex={ei}
                            blockWeeks={props.block.weeks ?? []} semaineCourante={props.week.weekNumber} />;
  }
  if (volet.genre !== 'valeur') return null;
  // Corriger un chiffre : la ligne entière, ou une série.
  const reps = volet.champ === 'reps';
  const serie = volet.serie;
  const prescrit = reps ? (ex.reps ?? '') : (ex.weight ?? '');
  const actuel = serie
    ? (reps ? ex.repsDoneBySet[serie - 1] : ex.weightDoneBySet[serie - 1]) || prescrit
    : (reps ? ex.repsDone : ex.weightDone) || prescrit;
  const touches = reps ? touchesDeReps(ex.reps) : touchesDeCharge(ex.weight);
  return (
    <VoletValeur ouvert onFermer={onFermer}
                 titre={serie ? t(reps ? 'seanceAthlete.repsSerieN' : 'seanceAthlete.chargeSerieN', { n: serie }) : t(reps ? 'seanceAthlete.reps' : 'seanceAthlete.charge')}
                 petit={ex.name ?? undefined} touches={touches} valeur={(actuel ?? '').trim()} unite={reps ? undefined : 'kg'}
                 onEnregistrer={v => {
                   // Le prescrit ressaisi n'est pas un écart : la case redevient vide.
                   const ecrit = v === prescrit.trim() ? null : v;
                   if (serie) ecrire.valeurSerie(si, ei, serie, volet.champ, ecrit);
                   else ecrire.champ(si, ei, reps ? 'repsDone' : 'weightDone', ecrit);
                 }} />
  );
}

/* ── Le volet de semaine ──────────────────────────────────────────────────── */

/** « lun 15 → dim 21 déc » : le jour de la semaine, puis le quantième, le mois
 *  au bout seulement — dans cet ordre quelle que soit la langue. */
function datesDeLaSemaine(debut: string | null, fin: string | null, langue: string): string {
  if (!debut) return '';
  const lire = (iso: string, mois: boolean) => {
    const parts = new Intl.DateTimeFormat(langue, {
      weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
    }).formatToParts(new Date(`${iso}T00:00:00Z`));
    const part = (type: string) => (parts.find(p => p.type === type)?.value ?? '').replace(/\./g, '');
    return [part('weekday'), part('day'), mois ? part('month') : ''].filter(Boolean).join(' ');
  };
  if (!fin) return lire(debut, true);
  const memeMois = debut.slice(0, 7) === fin.slice(0, 7);
  return `${lire(debut, !memeMois)} → ${lire(fin, true)}`;
}

function VoletSemaine({ ouvert, onFermer, macroNom, block, blocs, blocLibelle, week, modes, onChoisirSemaine }:
  SeanceAthleteProps & { ouvert: boolean; onFermer: () => void }) {
  const { t, i18n } = useTranslation();
  const aujourdhui = todayIso();
  const semaines = [...(block.weeks ?? [])].filter(w => !w.hidden).reverse();
  const rang = blocs.findIndex(b => b.id === block.id);
  const autres = blocs.filter(b => b.id !== block.id);
  const choisir = (blockId: string | undefined, weekId: string | undefined) => {
    if (!blockId || !weekId) return;
    onChoisirSemaine(blockId, weekId);
    onFermer();
  };
  return (
    <Volet ouvert={ouvert} onFermer={onFermer} haute titre={macroNom || blocLibelle(block)}>
      {modes && modes.possibles.length > 1 && (
        <div className="seg" role="radiogroup" aria-label={t('seanceAthlete.mode')}>
          {modes.possibles.map(m => (
            <button key={m} type="button" role="radio" aria-checked={modes.actuel === m}
                    className={modes.actuel === m ? 'ici' : undefined}
                    onClick={() => { modes.choisir(m); onFermer(); }}>{t(`role.${m}`)}</button>
          ))}
        </div>
      )}
      <div className="defile">
        <div className="q">{t('seanceAthlete.blocNsurM', { bloc: blocLibelle(block), n: rang + 1, m: blocs.length })}</div>
        <div className="semaines">
          {semaines.map(w => {
            const c = compteDeLaSemaine(w);
            const aVenir = !!w.startDate && w.startDate > aujourdhui && c.notees === 0;
            const courante = !!w.startDate && w.startDate <= aujourdhui && aujourdhui <= (w.endDate ?? '9999');
            const dates = datesDeLaSemaine(w.startDate, w.endDate, i18n.language);
            return (
              <button key={w.id ?? w.weekNumber} type="button" className={`w${w.id === week.id ? ' ici' : ''}`}
                      aria-current={w.id === week.id ? 'true' : undefined} onClick={() => choisir(block.id, w.id)}>
                <div>
                  <div className="t">{w.name || t('periodization.semaineN', { n: w.weekNumber })}</div>
                  {(dates || courante) && <div className="d">{[dates, courante && t('seanceAthlete.cetteSemaine')].filter(Boolean).join(' · ')}</div>}
                </div>
                <div className="p">{aVenir ? t('seanceAthlete.aVenir') : `${c.notees}/${c.total}`}</div>
              </button>
            );
          })}
        </div>
        {autres.length > 0 && (
          <>
            <div className="q">{t('seanceAthlete.autresBlocs')}</div>
            <div className="choix">
              {autres.map(b => {
                const place = blocs.indexOf(b) < rang ? 'avant' : 'apres';
                const etat = etatDuBloc(b, aujourdhui, place);
                const cible = semaineAOuvrir(b, aujourdhui, place);
                return (
                  <button key={b.id} type="button" className="c" disabled={!cible?.id} onClick={() => choisir(b.id, cible?.id)}>
                    {blocLibelle(b)}
                    <small>{t(etat === 'termine' ? 'seanceAthlete.termine' : etat === 'a-venir' ? 'seanceAthlete.aVenir' : 'seanceAthlete.enCours')}</small>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Volet>
  );
}

/* ── Le chargement ───────────────────────────────────────────────────────── */

/** Le haut tout de suite, les lignes en gris à leur hauteur : rien ne saute
 *  quand elles arrivent. */
export function SeanceAthleteEnChargement() {
  const { t } = useTranslation();
  useEcranPlein();
  const largeurs = [[150, 120], [90, 140], [170, 100], [110, 70], [130, 150], [160, 60]];
  return (
    <div className="sa ecran" aria-busy="true" aria-label={t('seanceAthlete.chargement')}>
      <div className="haut">
        <div className="l1"><div className="os" style={{ width: 150, height: 28 }} /><span className="compte"><b>·</b>/·</span></div>
        <div className="ou"><div className="os" style={{ width: 230, height: 12 }} /></div>
      </div>
      <div className="seances"><div className="os" style={{ width: 230, height: 36, borderRadius: 999 }} /></div>
      <div className="liste squel">
        {largeurs.map(([a, b], i) => (
          <div className="ex" key={i}>
            <span className="rang">{i + 1}</span>
            <div><div className="os" style={{ width: a, height: 18 }} /><div className="os" style={{ width: b, height: 12, marginTop: 7 }} /></div>
            <span />
          </div>
        ))}
      </div>
    </div>
  );
}

export { rpeToNumber };

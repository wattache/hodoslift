import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';

import './edition.css';
import type { BlockEditing, ExerciseEditing, ObjectifTechnique, SessionEditing, WeekEditing } from '@/api/types';
import { cleMouvement, parMouvementOuverts, useObjectifsTechniques } from '@/api/hooks/use-objectifs-techniques';
import { buildExerciseProgressionPoints } from '@/components/training/exercise-progression-data';
import { ShareExerciseDialog } from '@/components/training/share-exercise-dialog';
import { ShareSessionDialog } from '@/components/training/share-session-dialog';
import { useConfirm } from '@/components/ui/confirm-dialog';
import type { CoachLib } from '@/lib/coach-lib';
import { videoDeLaLigne } from '@/lib/exercise';
import { chaineSansLacher, debutDansLEmom, leReposSeSaisit, lesSeriesSeSaisissent, natureDe, NATURES_DE_GROUPE, libelleGroupe, tempsDuGroupe, type NatureDeGroupe } from '@/lib/groupe';
import { partDuVisiteur } from '@/lib/natures';
import { naviguerAuClavier } from '@/lib/navigation-clavier';
import { ciblesDeRecopie, type ChampRecopiable } from '@/lib/recopie';
import { useEnLigne } from '@/lib/reseau';
import { RPE_OPTIONS, rpeToNumber } from '@/lib/rpe';
import { appliquerLePas, ecrituresDePrescription, type ChampDePrescription } from '@/lib/saisie-coach';
import { seanceAOuvrir } from '@/lib/realise';
import { useLocalStorageState } from '@/lib/storage';
import { afficherVariantes } from '@/lib/variantes';
import { chargeSaisie } from '@/lib/weight';
import { Champ, EnCours, Fenetre, FenetreTexte, Menu, Zone } from './briques';
import { BarreDesJours, estLeJour, groupesDe, JourDe, nomSeance, souleve } from './colonnes';
import { NATURES, useRegard } from './contexte';
import { AUJ, court } from './dates';
import type { Editeur } from './entete';
import { Ic } from './icones';
import { Precisions } from './precisions';
import {
  demi, ditRPE, ecart, ecartMoyen, estFaite, etat, fr, kg, mmss, moyenne, nomEx, point, precisions, reps, repos, rpeDeLaLigne, series, tours, trouve, volume, type GroupeLu,
} from './seance';

type Domaine = keyof typeof NATURES;
const UNITES = { kg: 'kg', reps: 'répétitions', rpe: 'de RPE', sets: 'série' } as const;
/** Un exercice, désigné depuis un autre écran. */
export interface Repere { si: number; id: string }
interface Commun {
  editor: Editeur; lib: CoachLib; athlete: string; sel: string | null; setSel: (id: string | null) => void;
  /** Qui écrit : le coach ses lignes, le kiné les siennes. Celles de l'autre se lisent. */
  domaine: Domaine; techniques: ReadonlyMap<string, ObjectifTechnique[]>;
}
const cle = (x: ExerciseEditing, si: number, ei: number) => x.id ?? `${si}-${ei}`;

/** Où se pose une ligne qui arrive dans une séance : après la dernière de son auteur, celles du kiné restant en tête. */
const finDe = (s: SessionEditing, domaine: Domaine) => {
  const part = partDuVisiteur(s.exercises, new Set(NATURES[domaine]));
  return part.rangVrai(part.miennes.length);
};

/** Le bloc du coach tel que le kiné le lit : ses semaines à lui, à leur numéro.
 *  Pour la lecture seulement : l'éditeur écrit dans la semaine choisie, pas dans cet objet. */
const blocDuKine = (block: BlockEditing, week: WeekEditing): BlockEditing => ({
  ...block,
  weeks: block.weeks.filter(w => w.id === week.id || (!w.hidden && w.kineNumber != null && w.kineBlock === week.kineBlock))
    .map(w => ({ ...w, weekNumber: w.kineNumber ?? w.weekNumber })),
});

/** La semaine en écriture : la semaine d'avant, le prévu, le fait, la semaine d'après. */
export function Edition({ depart, domaine = 'coach', cote, editor: ecrit, ...q }: Pick<Commun, 'editor' | 'lib' | 'athlete'> & {
  contexte: string; depart: Repere | null; domaine?: Domaine;
  /** Ce qui se lit à côté de la table, sous le réglage de la ligne. */
  cote?: ReactNode;
}) {
  const kine = domaine === 'kine';
  const natures = NATURES[domaine];
  const { week } = ecrit.selection;
  const duCoach = ecrit.selection.block;
  const block = useMemo(() => (kine && duCoach && week ? blocDuKine(duCoach, week) : duCoach), [kine, duCoach, week]);
  const weekIndex = kine ? block?.weeks.findIndex(w => w.id === week?.id) ?? -1 : ecrit.selection.weekIndex;
  const editor: Editeur = { ...ecrit, selection: { ...ecrit.selection, block, weekIndex } };
  const { data: points } = useObjectifsTechniques(useRegard().selectedId);
  const techniques = useMemo(() => parMouvementOuverts(points ?? []), [points]);
  const [sel, setSel] = useState<string | null>(depart?.id ?? null);
  const p = { ...q, editor, domaine, techniques, sel, setSel };
  const [tous, setTous] = useLocalStorageState(kine ? 'hodos-beta-tous-les-jours-kine' : 'hodos-beta-tous-les-jours', kine, v => typeof v === 'boolean');
  const n = week?.sessions?.length ?? 0;
  const [jour, setJour] = useState<string | null>(() => {
    const S = week?.sessions ?? [];
    return (S.find(s => depart && s.exercises.some(x => x.id === depart.id)) ?? S.find(s => estLeJour(s, week)) ?? seanceAOuvrir(S, AUJ()))?.id ?? null;
  });
  // Une séance qu'on vient d'ajouter s'ouvre : cachée derrière un autre jour, elle semblerait perdue.
  const avant = useRef(n);
  useEffect(() => {
    if (n > avant.current) setJour(week?.sessions?.[n - 1]?.id ?? null);
    avant.current = n;
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ouvertes, setOuvertes] = useState<ReadonlySet<string>>(new Set());
  if (!block || !week) return null;
  const S = week.sessions ?? [];
  const vu = tous ? null : Math.max(0, S.findIndex(s => s.id === jour));
  const av = block.weeks[weekIndex - 1];
  const ap = block.weeks[weekIndex + 1];
  const toutes = S.flatMap((s, si) => s.exercises.flatMap((x, ei) => (natures.includes(x.kind ?? 'training') ? [cle(x, si, ei)] : [])));
  const basculer = (id: string) => setOuvertes(o => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const volet = <Volet {...p} block={block} />;
  return (
    <>
    <BarreDesJours week={week} natures={natures} si={vu} onChoisir={i => { setTous(false); setJour(S[i].id ?? null); setSel(null); }} tous={() => setTous(true)} />
    <div className="ed">
      {/* Une fenêtre ouverte depuis une ligne fait remonter ses touches jusqu'ici : ses flèches restent à elle. */}
      <div className="wk" onKeyDown={e => { if (e.currentTarget.contains(e.target as Node)) naviguerAuClavier(e); }}>
        <div className="stick">
          <div className="w wh">
            <span className="g av1" style={{ gridColumn: '3/6', textAlign: 'center' }}>{av ? `Semaine ${av.weekNumber}` : ''}</span>
            <span className="g pl" style={{ gridColumn: '6/11', paddingLeft: 14, zIndex: 1 }}>Prévu</span>
            <span className="g fa" style={{ gridColumn: '11/14', paddingLeft: 18 }}><Ic n="ok" />Fait</span>
            <span className="g sv" style={{ gridColumn: '14/16', textAlign: 'center' }}>{ap ? `Semaine ${ap.weekNumber}` : ''}</span><i className="pf" />
          </div>
          <div className="w wh"><span /><span className="l">Exercice</span><span>{av && 'kg'}</span><span>{av && 'Séries'}</span><span>{av && 'RPE'}</span>
            <span>Séries</span><span>Reps</span><span>kg</span><span>Repos</span><span>RPE</span><span>kg</span><span>RPE</span><span className="l" style={{ paddingLeft: 8 }}>Séries</span>
            <span>{ap && 'kg'}</span><span>{ap && 'Séries'}</span>
            <button type="button" className="tog" aria-label="Tout ouvrir ou refermer" title="Tout ouvrir ou refermer" onClick={() => setOuvertes(o => (o.size ? new Set() : new Set(toutes)))}><Ic n="chev" /></button>
            <i className="pf" style={{ borderRadius: 0 }} />
          </div>
        </div>
        {S.map((s, si) => (vu === null || vu === si) && <Seance key={s.id ?? si} {...p} s={s} si={si} ouvertes={ouvertes} basculer={basculer} />)}
        {kine ? S.length === 0 && <p className="vide">Aucune séance : le coach les pose, tu y ajoutes tes exercices.</p>
          : <button type="button" className="b" onClick={() => editor.addSession('Nouvelle séance')}><Ic n="plus" />Séance</button>}
      </div>
      {cote ? <div className="col cote">{sel && volet}{cote}</div> : volet}
    </div>
    </>
  );
}

/** Ce que l'autre a posé dans la séance : on le lit, on n'y écrit pas. */
function LignesLues({ s, natures, titre }: { s: SessionEditing; natures: string[]; titre: ReactNode }) {
  const [ouvert, setOuvert] = useState(true);
  const G = groupesDe(s, natures);
  const n = G.reduce((a, g) => a + g.exercices.length, 0);
  if (!n) return null;
  return (
    <div className="kin lu">
      <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(x => !x)}><b>{titre}</b>{n} exercice{n > 1 ? 's' : ''}, lecture seule<Ic n="chev" /></button>
      {ouvert && (
        <ul>{G.flatMap(g => g.exercices.map(({ exercice: x }, k) => {
          const e = etat(x);
          const fait = chargeFaite(x);
          return (
            <li key={x.id ?? `${g.exercices[0].index}-${k}`}>
              <span>{g.id && <span className="ter">{g.lettre}{k + 1} </span>}{nomEx(x.name)}<small>{precisions(x, false).join(', ')}</small></span>
              <span>{volume(x)}</span>
              <span className="mut">{x.aimedRPE && `RPE visé ${ditRPE(x.aimedRPE)}`}</span>
              <span className="re">{e ? <><EnCours x={x} /> {/\d$/.test(fait) && `${fait} kg, `}<span className={e.ton}>{e.texte}</span></> : <span className="mut">À faire</span>}</span>
            </li>
          );
        }))}</ul>
      )}
    </div>
  );
}

/** La charge soulevée, ou ses deux bouts quand les séries diffèrent. */
function chargeFaite(x: ExerciseEditing): string {
  if (!estFaite(x)) return '';
  const charges = [...new Set(series(x).filter(y => y.faite).map(y => y.kg).filter(Boolean))];
  return charges.length > 1 ? `${charges[0]} à ${charges.at(-1)}` : charges[0] || 'Fait';
}

interface Recopie {
  /** La poignée d'une case, à tirer vers le bas. */
  poignee: (champ: ChampRecopiable, ei: number) => ReactNode;
  /** La classe d'une case que la recopie en cours va écrire. */
  cible: (champ: ChampRecopiable, ei: number) => string;
}

/** Recopier une colonne vers le bas : la case tirée écrit sa valeur dans les lignes traversées. */
function useRecopie(s: SessionEditing, si: number, editor: Editeur): Recopie {
  type Tire = { champ: ChampRecopiable; depuis: number; jusqua: number } | null;
  const [tire, setTire] = useState<Tire>(null);
  const enCours = useRef<Tire>(null);
  const poser = (v: Tire) => { enCours.current = v; setTire(v); };
  const cibles = tire ? ciblesDeRecopie(s.exercises, tire.champ, tire.depuis, tire.jusqua) : [];
  const debuter = (e: PointerEvent<HTMLElement>, champ: ChampRecopiable, ei: number) => {
    if (e.button !== 0) return;
    // Une case n'écrit qu'à la sortie : la frappe en cours part d'abord, sinon c'est la valeur d'avant qui se recopie.
    (document.activeElement as HTMLElement | null)?.blur();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    poser({ champ, depuis: ei, jusqua: ei });
  };
  const suivre = (e: PointerEvent<HTMLElement>) => {
    const r = enCours.current;
    const sous = r && document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-ligne]');
    if (!r || !sous || Number(sous.dataset.seance) !== si) return;
    const jusqua = Math.max(r.depuis, Number(sous.dataset.ligne));
    if (jusqua !== r.jusqua) poser({ ...r, jusqua });
  };
  const terminer = () => {
    const r = enCours.current;
    poser(null);
    const valeur = r ? s.exercises[r.depuis]?.[r.champ] ?? '' : '';
    if (!r || !valeur) return;
    for (const j of ciblesDeRecopie(s.exercises, r.champ, r.depuis, r.jusqua)) {
      // Réécrire la même valeur effacerait quand même le réalisé de la ligne.
      if ((s.exercises[j][r.champ] ?? '') === valeur) continue;
      for (const [f, w] of ecrituresDePrescription(r.champ, valeur)) editor.updateExercise(si, j, f as 'sets', w);
    }
  };
  return {
    cible: (champ, ei) => (tire?.champ === champ && cibles.includes(ei) ? 'cib' : ''),
    poignee: (champ, ei) => (
      <span aria-hidden title="Tirer pour recopier vers le bas" className={`dot ${tire?.champ === champ && tire.depuis === ei ? 'on' : ''}`}
            onPointerDown={e => debuter(e, champ, ei)} onPointerMove={suivre} onPointerUp={terminer} onPointerCancel={() => poser(null)} />
    ),
  };
}

const GLISSE = 'text/hl-ligne';

function Seance({ s, si, contexte, ouvertes, basculer, ...p }: Commun & {
  s: SessionEditing; si: number; contexte: string; ouvertes: ReadonlySet<string>; basculer: (id: string) => void;
}) {
  const { editor, domaine } = p;
  const kine = domaine === 'kine';
  const confirmer = useConfirm();
  const [pliee, setPliee] = useState(false);
  const [nomme, setNomme] = useState(false);
  const recopie = useRecopie(s, si, editor);
  const G = groupesDe(s, NATURES[domaine]);
  const l = G.flatMap(g => g.exercices);
  const lignes = l.map(e => e.exercice);
  const partagee = lignes.length < s.exercises.length;
  const aPartager = useMemo(() => {
    const { miennes, autres } = partDuVisiteur(s.exercises, new Set(NATURES[domaine]));
    return autres.length ? { ...s, exercises: miennes } : s;
  }, [s, domaine]);
  const sans = lignes.filter(x => etat(x)?.texte === 'Sans RPE').length;
  const m = moyenne(lignes.map(rpeDeLaLigne));
  const v = moyenne(lignes.filter(estFaite).map(x => rpeToNumber(point(x.aimedRPE ?? ''))));
  const n = (editor.selection.week?.sessions ?? []).length;
  const rangs = l.map(e => e.index);
  let numero = 0;
  const ligne = (x: ExerciseEditing, ei: number, etiquette: string | number, g: GroupeLu) => (
    <Ligne key={cle(x, si, ei)} {...p} s={s} si={si} ei={ei} x={x} g={g} etiquette={etiquette} rangs={rangs}
           recopie={recopie} ouverte={ouvertes.has(cle(x, si, ei))} basculer={() => basculer(cle(x, si, ei))} />
  );
  const ajouter = () => editor.addExercise(si, kine ? 'rehab' : 'training');
  return (
    <section className={`day ${estLeJour(s, editor.selection.week) ? 'au' : ''}`}
             onDragOver={ev => { if (ev.dataTransfer.types.includes(GLISSE)) ev.preventDefault(); }}
             onDrop={ev => {
               // Lâchée hors des lignes, celle d'une autre séance se range en fin de séance.
               const [dsi, dei] = ev.dataTransfer.getData(GLISSE).split(',').map(Number);
               if (Number.isNaN(dei) || dei === undefined || dsi === si) return;
               ev.preventDefault();
               editor.moveExerciseToSession(dsi, dei, si, finDe(s, domaine));
             }}>
      <div className="dh"><h3>{nomSeance(s, si)}</h3><JourDe s={s} w={editor.selection.week} /><span>{lignes.filter(estFaite).length} sur {lignes.length}</span>
        <div className="s">
          {sans > 0 && <span className="hot">{sans} sans RPE</span>}
          {s.formOfTheDay && <span className="fo">Forme {s.formOfTheDay}/5</span>}
          {!kine && <span className="to">{souleve(lignes)}</span>}
          {m !== null && <b className={ecartMoyen(m, v)}>RPE {fr(Math.round(m * 10) / 10)}</b>}
        </div>
        <div className="acts">
          <ShareSessionDialog session={aPartager} athleteName={p.athlete} contextLabel={contexte} />
          <button type="button" className="i" aria-label="Ajouter un exercice" title="Ajouter un exercice" onClick={ajouter}><Ic n="plus" /></button>
          {/* Le nom, la place et l'existence d'une séance sont au coach. */}
          {!kine && <Menu align="end" entrees={[
            { t: 'Renommer', ic: 'pen', f: () => setNomme(true) },
            { t: 'Avancer', ic: 'haut', off: si === 0, f: () => editor.moveSession(si, si - 1) },
            { t: 'Reculer', ic: 'chev', off: si >= n - 1, f: () => editor.moveSession(si, si + 1) },
            // Ce geste écrit toutes les lignes : brokkr le refuse dès que la séance en porte une du kiné.
            !partagee && { t: 'Toute la séance en échauffement', ic: 'feu', f: () => editor.setSessionKind(si, 'warmup') },
            !partagee && { t: 'Toute la séance en entraînement', ic: 'halt', f: () => editor.setSessionKind(si, 'training') },
            { t: 'Supprimer la séance', ic: 'bin', x: true, f: async () => {
              if (await confirmer({ title: `Supprimer ${nomSeance(s, si)} ?`, description: `${s.exercises.length} exercice${s.exercises.length > 1 ? 's' : ''} partira avec.`, confirmLabel: 'Supprimer', tone: 'destructive' })) editor.removeSession(si);
            } },
          ]}><button type="button" className="i" aria-label="Actions de la séance"><Ic n="dots" /></button></Menu>}
          <button type="button" className="i" aria-expanded={!pliee} aria-label="Replier la séance" onClick={() => setPliee(x => !x)}><Ic n="chev" /></button>
        </div>
      </div>
      {!pliee && (
        <>
          {!kine && <LignesLues s={s} natures={NATURES.kine} titre={<><Ic n="coeur" />Kiné</>} />}
          {G.length === 0 && <p className="vide">{kine ? "Aucun exercice à toi dans cette séance." : 'Aucun exercice dans cette séance.'}</p>}
          {G.map(g => g.id
            ? (
              <div key={g.id} className={`grp ${g.chrono ? 'chr' : ''}`}>
                <TeteDeGroupe g={g} s={s} si={si} editor={editor} />
                {g.exercices.map(({ exercice, index }, k) => (
                  <Fragment key={exercice.id ?? k}>
                    {ligne(exercice, index, g.nature === 'emom'
                      ? debutDansLEmom(k, tempsDuGroupe('emom', g.exercices.length, exercice.sets, exercice.clusterMode)) : `${g.lettre}${k + 1}`, g)}
                    {k < g.exercices.length - 1 && g.nature !== 'dropset' && (
                      <div className="lien"><button type="button" aria-pressed={!!exercice.unbroken} onClick={() => editor.updateExercise(si, index, 'unbroken', !exercice.unbroken)}>Sans lâcher</button></div>
                    )}
                  </Fragment>
                ))}
              </div>
            )
            : g.exercices.map(({ exercice, index }) => ligne(exercice, index, ++numero, g)))}
          <button type="button" className="addl" onClick={ajouter}><Ic n="plus" />Ajouter un exercice</button>
          {kine && <LignesLues s={s} natures={NATURES.coach} titre="Séance du coach" />}
        </>
      )}
      {nomme && <FenetreTexte titre="Renommer la séance" label="Nom" valeur={s.name} onFermer={() => setNomme(false)} onValider={v2 => { if (v2) editor.renameSession(si, v2); }} />}
    </section>
  );
}

/** Ce qui vaut pour tout le groupe se règle ici, une fois : brokkr le tient égal sur ses lignes. */
function TeteDeGroupe({ g, s, si, editor }: { g: GroupeLu; s: SessionEditing; si: number; editor: Editeur }) {
  const { exercice: x, index } = g.exercices[0];
  const n = g.exercices.length;
  const nature = natureDe(x);
  const chaine = nature === 'dropset' ? undefined : g.exercices.map(e => chaineSansLacher(s.exercises, e.index)).find(c => c?.debut);
  const ecrire = (champ: ChampDePrescription, v: string) => { for (const [f, w] of ecrituresDePrescription(champ, v)) editor.updateExercise(si, index, f as 'sets', w); };
  return (
    <div className="gh">{g.chrono && <Ic n="chro" />}
      <select aria-label="Nature du groupe" value={nature} onChange={e => editor.updateExercise(si, index, 'groupKind', e.target.value as NatureDeGroupe)}>
        {NATURES_DE_GROUPE.map(k => <option key={k} value={k}>{libelleGroupe(n, k)}</option>)}
      </select>
      {lesSeriesSeSaisissent(nature) && <><div className="c"><Champ label="Tours" inputMode="numeric" valeur={x.sets ?? ''} onValider={v => ecrire('sets', v)} /></div>tour{x.sets === '1' ? '' : 's'}</>}
      {g.chrono && <>{nature === 'emom' ? ', un départ toutes les' : 'le plus de tours en'}<div className="c"><Champ label="Secondes" inputMode="numeric" valeur={x.clusterMode ?? ''} onValider={v => editor.updateExercise(si, index, 'clusterMode', repos(v))} /></div>s</>}
      {leReposSeSaisit(nature) && <>, repos<div className="c" style={{ width: 58 }}><Champ label="Repos du groupe" valeur={mmss(x.rest)} placeholder="–" onValider={v => ecrire('rest', repos(v))} /></div>après {n === 2 ? 'les deux' : 'le dernier'}</>}
      {chaine && <span className="sl">{chaine.mouvements} mouvements sans lâcher</span>}
      <button type="button" className="b g p" onClick={() => g.exercices.forEach(e => editor.updateExercise(si, e.index, 'groupId', ''))}>Délier</button>
    </div>
  );
}

/** Les points techniques ouverts sur ce mouvement : leur nombre sur la ligne, leur texte au toucher. */
function PointsDuMouvement({ l, nom }: { l: readonly ObjectifTechnique[]; nom: string }) {
  const n = `${l.length} point${l.length > 1 ? 's' : ''} technique${l.length > 1 ? 's' : ''}`;
  return (
    <Popover.Root>
      <Popover.Trigger asChild><button type="button" className="ac" aria-label={`${n}, ${nom}`}>{n}</button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="pop pts" align="start" sideOffset={6} collisionPadding={12} aria-label={`Points techniques, ${nom}`}>
          <h5>À travailler</h5>
          {l.map(o => <p key={o.id}>{o.texte}<small>Depuis le {court(o.creeLe)}</small></p>)}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Ligne({ editor, lib, sel, setSel, athlete, domaine, techniques, recopie, s, si, ei, x, g, etiquette, rangs, ouverte, basculer }: Commun & {
  recopie: Recopie;
  s: SessionEditing; si: number; ei: number; x: ExerciseEditing; g: GroupeLu; etiquette: string | number; rangs: number[]; ouverte: boolean; basculer: () => void;
}) {
  const [fen, setFen] = useState(false);
  const [survol, setSurvol] = useState(false);
  const { block, weekIndex } = editor.selection;
  const av = trouve(block?.weeks[weekIndex - 1], s, si, x);
  const ap = trouve(block?.weeks[weekIndex + 1], s, si, x);
  const id = cle(x, si, ei);
  const ecrire = (champ: ChampDePrescription, v: string) => { for (const [f, w] of ecrituresDePrescription(champ, v)) editor.updateExercise(si, ei, f as 'sets', w); };
  const place = rangs.indexOf(ei);
  const kine = domaine === 'kine';
  const nom = nomEx(x.name);
  // Un dropset n'a qu'un mouvement : ses points se lisent sur sa première ligne.
  const points = g.nature === 'dropset' && g.exercices[0].index !== ei ? [] : techniques.get(cleMouvement(x.name)) ?? [];
  const note = kine ? (x.coachNote ?? '').trim() : '';
  const { cible, poignee } = recopie;
  const e = etat(x);
  const S = series(x);
  const rav = av ? rpeDeLaLigne(av) : null;
  const video = videoDeLaLigne(x);
  const viser = () => setSel(id);
  return (
    <>
      <div data-rangee data-seance={si} data-ligne={ei} className={`w ln ${sel === id ? 'sel' : ''} ${survol ? 'over' : ''}`} onFocus={viser} onClick={viser}
           onDragOver={ev => { if (ev.dataTransfer.types.includes(GLISSE)) { ev.preventDefault(); setSurvol(true); } }} onDragLeave={() => setSurvol(false)}
           onDrop={ev => {
             setSurvol(false);
             const [dsi, dei] = ev.dataTransfer.getData(GLISSE).split(',').map(Number);
             if (Number.isNaN(dei) || dei === undefined) return;
             ev.preventDefault();
             ev.stopPropagation();
             if (dsi === si) { if (dei !== ei) editor.moveExercise(si, dei, ei); } else editor.moveExerciseToSession(dsi, dei, si, ei);
           }}>
        <div className="num" draggable title="Glisser pour déplacer" onDragStart={ev => { ev.dataTransfer.setData(GLISSE, `${si},${ei}`); ev.dataTransfer.effectAllowed = 'move'; }}>
          <span className={g.nature === 'emom' && g.id ? 'min' : ''}>{etiquette}</span>
          <div><button type="button" disabled={place <= 0} aria-label="Monter" onClick={() => editor.moveExercise(si, ei, rangs[place - 1])}><Ic n="haut" /></button>
            <button type="button" disabled={place >= rangs.length - 1} aria-label="Descendre" onClick={() => editor.moveExercise(si, ei, rangs[place + 1])}><Ic n="chev" /></button></div>
        </div>
        <div className="l nm"><button type="button" onClick={() => setFen(true)}>{nomEx(x.name) || <span className="mut">Choisir un exercice</span>}</button>
          <div className="chips">{precisions(x, !kine).map((q, i) => <button key={i} type="button" onClick={() => setFen(true)}>{q}</button>)}
            {points.length > 0 && <PointsDuMouvement l={points} nom={nom} />}
            {note && <button type="button" className="not" title={note} onClick={basculer}>{note}</button>}
            {video && <a className="k pt" href={video} target="_blank" rel="noreferrer">Vidéo</a>}
            <button type="button" className="add" onClick={() => setFen(true)}>+ précision</button></div></div>
        <span className="ter coupe" title={av ? kg(av.weightDone || av.weight) : undefined}>{av ? kg(av.weightDone || av.weight) || '–' : ''}</span><span className="ter pt">{av ? `${tours(av)} × ${reps(av)}` : ''}</span><span className="ter">{rav !== null ? demi(rav) : ''}</span>
        {g.id ? <span className={`mut ${cible('sets', ei)}`} title="Réglé pour tout le groupe">{g.sets || '–'}</span>
          : <div className={`c ${cible('sets', ei)}`}><Champ colonne="sets" label={`Séries, ${nom}`} inputMode="numeric" placeholder=" " valeur={x.sets ?? ''} onValider={v => ecrire('sets', v)} />{poignee('sets', ei)}</div>}
        <div className={`c ${cible('reps', ei)}`}><Champ colonne="reps" label={`Répétitions, ${nom}`} placeholder=" " valeur={x.reps ?? ''} onValider={v => ecrire('reps', v)} />
          <button type="button" className={`u ${x.repsUnit === 'sec' ? 'on' : ''}`} title="Passer de répétitions à secondes" onClick={() => editor.updateExercise(si, ei, 'repsUnit', x.repsUnit === 'sec' ? 'count' : 'sec')}>{x.repsUnit === 'sec' ? 's' : 'rep'}</button>{poignee('reps', ei)}</div>
        <div className={`c kg ${cible('weight', ei)}`}><Champ colonne="kg" label={`Charge, ${nom}`} inputMode="decimal" placeholder=" " valeur={kg(x.weight)} onValider={v => ecrire('weight', point(v))} />
          <button type="button" className="lk" aria-pressed={!!x.weightLocked} aria-label="Verrou de charge" title={x.weightLocked ? 'Charge verrouillée : la semaine suivante la garde' : 'Verrouiller la charge'} onClick={() => editor.updateExercise(si, ei, 'weightLocked', !x.weightLocked)}><Ic n="lock" /></button>{poignee('weight', ei)}</div>
        {g.id ? <span className={`ter ${cible('rest', ei)}`}>–</span> : <div className={`c ${cible('rest', ei)}`}><Champ colonne="repos" label={`Repos, ${nom}`} placeholder=" " valeur={mmss(x.rest) || (x.rest ?? '')} onValider={v => ecrire('rest', repos(v))} />{poignee('rest', ei)}</div>}
        <div className={`c ${cible('aimedRPE', ei)}`}><select aria-label={`RPE visé, ${nom}`} className={x.aimedRPE === 'FAIL' ? 'ech' : ''} value={x.aimedRPE ?? ''} onChange={ev => ecrire('aimedRPE', ev.target.value)}>
          {[...new Set([...RPE_OPTIONS, x.aimedRPE ?? ''])].map(r => <option key={r} value={r}>{r === 'FAIL' ? 'Échec' : ditRPE(r) || '–'}</option>)}</select>{x.aimedRPE && poignee('aimedRPE', ei)}</div>
        <span className="fait">{chargeFaite(x)}</span>
        <span className={e?.ton ?? 'ter'}>{e ? (e.texte === 'Sans RPE' ? '?' : e.texte.replace('RPE ', '')) : ''}</span><span className="mut pt">{e ? `${S.filter(d => d.faite).length} sur ${S.length}` : ''}</span>
        <span className="ter">{ap ? kg(ap.weight) || '–' : ''}</span><span className="ter pt">{ap ? `${tours(ap)} × ${reps(ap)}` : ''}</span>
        <button type="button" className={`tog ${x.coachNote || x.athleteFeedback ? 'n' : ''}`} aria-expanded={ouverte} aria-label={`Détail de ${nomEx(x.name)}`} onClick={basculer}><Ic n="chev" /></button><i className="pf" />
      </div>
      {ouverte && <Detail x={x} s={s} si={si} ei={ei} g={g} rangs={rangs} editor={editor} athlete={athlete} domaine={domaine} setSel={setSel} />}
      {fen && <Precisions x={x} si={si} ei={ei} editor={editor} lib={lib} kine={kine} chrono={g.chrono} onFermer={() => setFen(false)} />}
    </>
  );
}

export function TableDesSeries({ x }: { x: ExerciseEditing }) {
  const f = (r: string, k: string) => `${r || '–'}${x.repsUnit === 'sec' ? ' s' : ''}${k && k !== '0' ? ` × ${k} kg` : ''}`;
  return (
    <table className="st"><thead><tr><th>Série</th><th>Prévu</th><th>Fait</th><th>RPE</th></tr></thead><tbody>
      {series(x).map((d, i) => {
        const e = ecart(d.rpe, x.aimedRPE);
        return (
          <tr key={i}><td>{i + 1}</td><td className="mut">{f(x.reps ?? '', kg(x.weight))}</td>
            {d.faite || d.kgEcrit || d.repsEcrites ? <><td className="f">{f(d.reps, d.kg)}</td><td className={`f ${e}`}>{d.rpe ? ditRPE(d.rpe) : <span className="hot">?</span>}{e === 'hot' && <span className="pt hot"> au-dessus</span>}</td></>
              : <><td className="ter">À faire</td><td className="ter">–</td></>}</tr>
        );
      })}
    </tbody></table>
  );
}

/** L'exercice d'une semaine du bloc à l'autre : ses répétitions, sa charge, son ressenti, et ce que l'athlète en disait. */
function Progression({ editor, s, ei }: { editor: Editeur; s: SessionEditing; ei: number }) {
  const { block, weekIndex } = editor.selection;
  const points = useMemo(() => buildExerciseProgressionPoints(s, ei, block?.weeks ?? []), [s, ei, block?.weeks]);
  const P = points.map((p, i) => ({ p, i })).filter(({ p }) => p.sets || p.reps || p.kgEffective !== null || p.rpeRaw);
  if (!block || P.length < 2) return null;
  const x = s.exercises[ei];
  const avecRepos = P.some(({ p }) => p.restActual.trim());
  const retours = P.filter(({ p, i }) => i !== weekIndex && p.feedback.trim()).reverse();
  return (
    <div className="prog">
      <h4>Semaine par semaine
        <ShareExerciseDialog session={s} points={points} name={x.name ?? ''} contextLabel={block.name || `Bloc ${block.blockNumber}`}
          detail={[afficherVariantes(x.variant), x.format, x.tempo, x.assistance].map(v => (v ?? '').trim()).filter(Boolean).join(' · ')} /></h4>
      <table className="st"><thead><tr><th>Semaine</th><th>Séries × reps</th><th>Charge</th><th>RPE</th>{avecRepos && <th>Repos pris</th>}</tr></thead><tbody>
        {P.map(({ p, i }) => {
          const fait = !!(p.rpeRaw || p.repsDone.trim() || p.kgDone !== null);
          return (
            <tr key={i} className={i === weekIndex ? 'ici' : ''}><td>{p.label}</td>
              <td className={fait ? 'f' : 'mut'}>{p.sets || '1'} × {p.repsDone.trim() || p.reps || '–'}{p.repsUnit === 'sec' && ' s'}</td>
              <td className={fait ? 'f' : 'mut'}>{p.kgEffective !== null ? `${fr(p.kgEffective)} kg` : p.assistance || '–'}</td>
              <td className={p.rpeRaw ? `f ${ecart(p.rpeRaw, p.aimedRpeRaw)}` : 'mut'}>{p.rpeRaw ? (p.rpe === null || /^(FAIL|Sub5)$/.test(p.rpeRaw) ? ditRPE(p.rpeRaw) : demi(p.rpe)) : ''}
                {p.aimedRpeRaw && <span className="ter pt">{p.rpeRaw && ' '}visé {p.aimedRpeRaw === 'FAIL' ? 'échec' : ditRPE(p.aimedRpeRaw)}</span>}</td>
              {avecRepos && <td className="mut">{mmss(p.restActual) || p.restActual || '–'}</td>}</tr>
          );
        })}
      </tbody></table>
      {retours.length > 0 && <><h4>Ses retours</h4>{retours.map(({ p, i }) => <p key={i} className="ret"><b>{p.label}</b> {p.feedback}</p>)}</>}
    </div>
  );
}

const ReposPris = ({ x }: { x: ExerciseEditing }) => ((x.restActual ?? '').trim()
  ? <p className="mut">Repos pris : {mmss(x.restActual) || x.restActual}{mmss(x.rest) && mmss(x.rest) !== 'libre' && `, prévu ${mmss(x.rest)}`}</p> : null);

function Detail({ x, s, si, ei, g, rangs, editor, athlete, domaine, setSel }: Pick<Commun, 'domaine' | 'setSel'> & {
  x: ExerciseEditing; s: SessionEditing; si: number; ei: number; g: GroupeLu; rangs: number[]; editor: Editeur; athlete: string;
}) {
  const confirmer = useConfirm();
  const enLigne = useEnLigne();
  const suivant = rangs[rangs.indexOf(ei) + 1];
  const y = suivant === undefined ? undefined : s.exercises[suivant];
  const lier = () => {
    if (!y) return;
    const gid = x.groupId?.trim() || `biset-${s.id}-${ei}-${suivant}`;
    if (!g.id) { editor.updateExercise(si, ei, 'groupId', gid); editor.updateExercise(si, suivant, 'groupId', gid); editor.updateExercise(si, ei, 'groupKind', 'biset'); return; }
    editor.updateExercise(si, suivant, 'groupId', gid);
    editor.updateExercise(si, suivant, 'groupKind', natureDe(x));
  };
  const seances = editor.selection.week?.sessions ?? [];
  return (
    <div className="more">
      <div className="mg"><div><TableDesSeries x={x} /><ReposPris x={x} /></div>
        <div><h4>Retour de {athlete.split(' ')[0]}</h4><p className="ret">{x.athleteFeedback || 'Aucun retour'}</p>
          <h4>Ta note</h4><Zone label={domaine === 'kine' ? 'Note du kiné' : 'Note du coach'} placeholder="Consigne, réponse…" valeur={x.coachNote ?? ''} onValider={v => editor.updateExercise(si, ei, 'coachNote', v)} />
          <h4 style={{ marginTop: 12 }}>Lien vidéo</h4><Champ className="in" label="Lien vidéo" placeholder="https://" valeur={x.link ?? ''} onValider={v => editor.updateExercise(si, ei, 'link', v)} /></div></div>
      <Progression editor={editor} s={s} ei={ei} />
      <div className="ma">
        <button type="button" className="b p" disabled={!y || !!y.groupId?.trim()} onClick={lier}><Ic n="link" />{g.id ? 'Ajouter la suivante au groupe' : 'Lier à la suivante'}</button>
        <Menu entrees={[{ h: 'Déplacer vers' }, ...seances.flatMap((d, i) => (i === si ? [] : [{ t: nomSeance(d, i), f: () => editor.moveExerciseToSession(si, ei, i, finDe(d, domaine)) }]))]}>
          <button type="button" className="b p" disabled={seances.length < 2}>Déplacer vers…</button></Menu>
        <button type="button" className="b p" disabled={!enLigne} title={enLigne ? undefined : 'Disponible au retour du réseau'}
                onClick={async () => { const copie = await editor.duplicateExercise(si, ei); if (copie) setSel(copie); }}><Ic n="cop" />Dupliquer</button>
        <button type="button" className="b p x" onClick={async () => {
          if (!estFaite(x) || await confirmer({ title: `Supprimer ${nomEx(x.name)} ?`, description: 'Son résultat part avec.', confirmLabel: 'Supprimer', tone: 'destructive' })) editor.removeExercise(si, ei);
        }}><Ic n="bin" />Supprimer</button>
      </div>
    </div>
  );
}

interface Ligne { si: number; ei: number; x: ExerciseEditing; s: SessionEditing }

/** Un exercice de la semaine, lu sans quitter les colonnes : ses séries, le retour, la note du coach, la charge du bloc. */
export function FicheExercice({ editor, athlete, si, id, onFermer, onModifier }: Repere & { editor: Editeur; athlete: string; onFermer: () => void; onModifier: () => void }) {
  const s = editor.selection.week?.sessions?.[si];
  const ei = s?.exercises.findIndex(y => y.id === id) ?? -1;
  if (!s || ei < 0) return null;
  const x = s.exercises[ei];
  return (
    <Fenetre ouverte onFermer={onFermer} titre={nomEx(x.name) || 'Exercice à choisir'} aide={[nomSeance(s, si), ...precisions(x)].join(', ')} className="fiche">
      <div><TableDesSeries x={x} /><ReposPris x={x} /></div>
      {x.athleteFeedback && <div><h4>Retour de {athlete.split(' ')[0]}</h4><p className="ret">{x.athleteFeedback}</p></div>}
      <Courbe editor={editor} s={s} si={si} x={x} titre="Charge" w={340} />
      <Progression editor={editor} s={s} ei={ei} />
      <div><h4>Ta note</h4><Zone label="Note du coach" placeholder="Consigne, réponse…" valeur={x.coachNote ?? ''} onValider={v => editor.updateExercise(si, ei, 'coachNote', v)} /></div>
      <div className="f"><button type="button" className="b" onClick={onModifier}>Modifier dans la liste</button><button type="button" className="b o" autoFocus onClick={onFermer}>Fermer</button></div>
    </Fenetre>
  );
}

function Volet({ editor, sel, block }: Pick<Commun, 'editor' | 'sel'> & { block: BlockEditing }) {
  const { week, weekIndex } = editor.selection;
  const S = week?.sessions ?? [];
  let trouvee: Ligne | null = null;
  S.forEach((s, si) => s.exercises.forEach((x, ei) => { if (sel && cle(x, si, ei) === sel) trouvee = { s, si, ei, x }; }));
  if (!trouvee) return <aside className="volet"><p className="mut">Touche une ligne pour la régler ici.</p></aside>;
  const { s, si, ei, x } = trouvee as Ligne;
  const ecrire = (v: string) => { for (const [f, w] of ecrituresDePrescription('weight', v)) editor.updateExercise(si, ei, f as 'weight', w); };
  const avant = block.weeks.slice(0, weekIndex).reverse()
    .map(w => [w.name || `Semaine ${w.weekNumber}`, trouve(w, s, si, x)] as const)
    .concat(S.flatMap((d, i) => (i === si ? [] : d.exercises.filter(y => y.name === x.name).map(y => [nomSeance(d, i), y] as const))))
    .filter((z): z is readonly [string, ExerciseEditing] => !!z[1] && estFaite(z[1])).slice(0, 4);
  return (
    <aside className="volet">
      <div><span className="pill m"><i />Modifie {nomSeance(s, si).toLowerCase()}</span><h2>{nomEx(x.name) || 'Nouvel exercice'}</h2>
        <p className="mut">{volume(x, false)}, {series(x).filter(y => y.faite).length} sur {tours(x)} séries faites</p></div>
      <div><h4>Charge prévue</h4>
        <div className="gpas"><button type="button" className="i r" aria-label="Moins 2,5 kg" onClick={() => ecrire(appliquerLePas(x.weight, -2.5))}><Ic n="moins" /></button>
          <div><Champ label="Charge prévue" inputMode="decimal" placeholder="0" valeur={kg(x.weight)} onValider={v => ecrire(point(v))} /><small>kg</small></div>
          <button type="button" className="i r" aria-label="Plus 2,5 kg" onClick={() => ecrire(appliquerLePas(x.weight, 2.5))}><Ic n="plus" /></button></div>
        {x.increment ? <p className="inc">Le plan ajoute {kg(String(x.increment))} {UNITES[x.incrementUnit ?? 'kg']} par semaine</p> : null}
      </div>
      {avant.length > 0 && (
        <div><h4>La dernière fois</h4>{avant.map(([n, y], i) => {
          const r = rpeDeLaLigne(y);
          return <div key={i} className="vl"><span>{n}</span><span>{tours(y)} × {reps(y)}</span><b>{kg(y.weightDone || y.weight) ? `${kg(y.weightDone || y.weight)} kg` : '–'}</b><b className={etat(y)?.ton}>{r !== null ? demi(r) : '–'}</b></div>;
        })}</div>
      )}
      <Courbe editor={editor} s={s} si={si} x={x} titre={`${nomSeance(s, si)}, semaine par semaine`} />
      <div className="rac"><span>Entrée, ligne suivante</span><span>Flèches, case voisine</span></div>
    </aside>
  );
}

/** La charge de cet exercice, d'une semaine du bloc à l'autre : pleine jusqu'ici, en tirets ensuite. */
export function Courbe({ editor, s, si, x, titre, w: W = 264 }: { editor: Editeur; s: SessionEditing; si: number; x: ExerciseEditing; titre: string; w?: number }) {
  const { block, weekIndex } = editor.selection;
  const P = (block?.weeks ?? []).flatMap((w, i) => {
    const y = i === weekIndex ? x : trouve(w, s, si, x);
    const v = y && chargeSaisie(y.weightDone || y.weight);
    return y && v ? [{ i, n: w.weekNumber, v, fait: estFaite(y) || i === weekIndex }] : [];
  });
  if (P.length < 2) return null;
  const pas = (W - 44) / (P.length - 1);
  const a = Math.min(...P.map(p => p.v)); const b = Math.max(...P.map(p => p.v));
  const X = (i: number) => 22 + i * pas;
  const Y = (v: number) => (b === a ? 44 : 66 - (v - a) / (b - a) * 38);
  return (
    <div><h4>{titre}</h4>
      <svg style={{ width: '100%', maxWidth: 340, height: 'auto' }} viewBox={`0 0 ${W} 104`} fontSize={13.5} textAnchor="middle" role="img" aria-label="Charge semaine par semaine">
        {P.slice(1).map((p, i) => <path key={p.i} d={`M${X(i)} ${Y(P[i].v)}L${X(i + 1)} ${Y(p.v)}`} stroke={p.fait ? 'var(--goldt)' : 'var(--ter)'} strokeWidth={2} strokeDasharray={p.fait ? undefined : '4 4'} />)}
        {P.map((p, i) => <g key={p.i}><circle cx={X(i)} cy={Y(p.v)} r={p.i === weekIndex ? 6 : 4} fill={p.fait ? 'var(--goldt)' : 'var(--ter)'} />
          <text x={X(i)} y={Y(p.v) - 13} fill={p.fait ? 'var(--fg)' : 'var(--mut)'} fontWeight={600}>{fr(p.v)}</text><text x={X(i)} y={98} fill="var(--ter)">S{p.n}</text></g>)}
      </svg></div>
  );
}

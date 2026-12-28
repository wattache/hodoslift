import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BaseAccessory, BlockEditing, ExerciseEditing, ExerciseKind, IncrementUnit, Principle } from '@/api/types';
import { MovementHistory } from '@/components/training/movement-history';
import { ProgressionDuPrincipe, resumeDeProgression } from '@/components/training/progression-du-principe';
import { SensElastique } from '@/components/training/sens-elastique';
import { Combobox, ComboboxMultiple } from '@/components/ui/combobox';
import type { CoachLib } from '@/lib/coach-lib';
import { incrementChargeable } from '@/lib/disques';
import { estChronometre, leReposSeSaisit, lesSeriesSeSaisissent, libelleGroupe, natureDe, NATURES_DE_GROUPE, type NatureDeGroupe } from '@/lib/groupe';
import { nombre, progressionSurSemaines } from '@/lib/objectif-depuis-ligne';
import { champDeduit, chargesParSemaine, ORDRE_INITIAL, type ChampLie } from '@/lib/objectif-de-base';
import { semaineDuPic, semainesProjetees } from '@/lib/regles-par-semaine';
import { AIMED_RPE_OPTIONS } from '@/lib/rpe';
import { MAX_VARIANTES } from '@/lib/variantes';
import { Champ, Fenetre, Menu, Seg, Zone } from './briques';
import { Graphe } from './graphe';
import { Ic } from './icones';
import { kg, mmss, nomEx, point, precisions, repos } from './seance';

export const ROLES = { 1: 'Primaire', 2: 'Secondaire', 3: 'Tertiaire' } as const;
export type Role = keyof typeof ROLES;
const UNITES: Record<string, string> = { kg: 'kg', reps: 'rep', rpe: 'RPE', sets: 'sér.' };
const ENTREE = { decimal: { inputMode: 'decimal' as const }, entier: { inputMode: 'numeric' as const } };

type Ligne = Principle | BaseAccessory;
type Valeur = string | null | string[] | boolean;
/** Les champs que principe et accessoire ont en commun. */
type ChampCommun = keyof Principle & keyof BaseAccessory;

const precise = (l: Ligne, nature = true) => precisions(l as unknown as ExerciseEditing, nature).join(', ');

/* ── Les cases partagées par les deux tables ── */

function Reps({ l, nom, ecrire }: { l: Ligne; nom: string; ecrire: (f: ChampCommun, v: Valeur) => void }) {
  return (
    <div className="c" style={{ width: 78 }}><Champ colonne="t-reps" label={`Répétitions, ${nom}`} valeur={l.reps ?? ''} placeholder="–" onValider={v => ecrire('reps', v)} />
      <button type="button" className="u on" title="Passer de répétitions à secondes" onClick={() => ecrire('repsUnit', l.repsUnit === 'sec' ? 'count' : 'sec')}>{l.repsUnit === 'sec' ? 's' : 'rep'}</button></div>
  );
}

function Verrou({ l, ecrire }: { l: Ligne; ecrire: (f: ChampCommun, v: Valeur) => void }) {
  return (
    <button type="button" className="lk" aria-pressed={!!l.weightLocked} aria-label="Verrou de charge"
            title={l.weightLocked ? 'Charge verrouillée : elle ne monte pas' : 'Verrouiller la charge'} onClick={() => ecrire('weightLocked', !l.weightLocked)}><Ic n="lock" /></button>
  );
}

function ParSemaine({ l, nom, disques, ecrire, onIncrement }: {
  l: Ligne; nom: string; disques: readonly number[]; ecrire: (f: ChampCommun, v: Valeur) => void; onIncrement: (v: string) => void;
}) {
  const unite = l.incrementUnit || 'kg';
  const pas = nombre(l.increment);
  const introuvable = unite === 'kg' && pas !== null && !incrementChargeable(pas, disques, l.name ?? '');
  return (
    <>
      <div className="c" style={{ width: 88 }}><Champ colonne="t-inc" label={`Ajout par semaine, ${nom}`} {...ENTREE.decimal} valeur={kg(l.increment)} placeholder="–" onValider={v => onIncrement(point(v))} />
        <select className="u on" aria-label={`Unité de l'ajout, ${nom}`} value={unite} onChange={e => ecrire('incrementUnit', e.target.value as NonNullable<IncrementUnit>)}>
          {Object.entries(UNITES).map(([v, t]) => <option key={v} value={v}>{v === 'reps' && l.repsUnit === 'sec' ? 's' : t}</option>)}
        </select></div>
      {introuvable && <span className="hot pt" title="Aucun de ses petits disques ne permet cet ajout">pas ses disques</span>}
    </>
  );
}

function Vise({ l, nom, ecrire }: { l: Ligne; nom: string; ecrire: (f: ChampCommun, v: Valeur) => void }) {
  return (
    <div className="c"><select aria-label={`RPE visé, ${nom}`} value={l.aimedRPE ?? ''} onChange={e => ecrire('aimedRPE', e.target.value)}>
      {[...new Set([...AIMED_RPE_OPTIONS, l.aimedRPE ?? ''])].map(o => <option key={o} value={o}>{o.replace('.', ',') || '–'}</option>)}</select></div>
  );
}

function Repos({ l, nom, ecrire }: { l: Ligne; nom: string; ecrire: (f: ChampCommun, v: Valeur) => void }) {
  return <div className="c"><Champ colonne="t-repos" label={`Repos, ${nom}`} placeholder="libre" valeur={mmss(l.rest) || (l.rest ?? '')} onValider={v => ecrire('rest', repos(v))} /></div>;
}

/** Ce qui précise une ligne de trame : variantes, format, tempo, aide, note, nature. */
export function PrecisionsDeTrame({ l, lib, exercices, naturesPossibles, chrono, ecrire, onNature, onFermer }: {
  l: Ligne; lib: CoachLib; exercices?: string[]; naturesPossibles: ExerciseKind[]; chrono?: boolean;
  ecrire: (f: ChampCommun, v: Valeur) => void; onNature: (k: ExerciseKind) => void; onFermer: () => void;
}) {
  const formats = [...new Set(['', ...lib.formats, l.format ?? ''])];
  const LIBELLES: Record<ExerciseKind, string> = { training: 'Entraînement', warmup: 'Échauffement', rehab: 'Kiné' };
  return (
    <Fenetre ouverte onFermer={onFermer} titre={nomEx(l.name) || 'Exercice'} className="preci">
      {exercices && <label>Exercice<Combobox value={l.name} options={exercices} label="Exercice" placeholder="Choisir" onCommit={v => ecrire('name', v)} /></label>}
      <label>Variantes<ComboboxMultiple values={l.variant} options={lib.variantes} label="Variantes" placeholder="Aucune" max={MAX_VARIANTES} pastilles onCommit={v => ecrire('variant', v)} /></label>
      {!chrono && (
        <div className="fl2">
          <label>Format<select className="in" value={l.format ?? ''} onChange={e => ecrire('format', e.target.value)}>{formats.map(f => <option key={f} value={f}>{f ? nomEx(f) : 'Libre'}</option>)}</select></label>
          {l.format && <label>Motif<Champ className="in" label="Motif du format" valeur={l.clusterMode ?? ''} placeholder={l.format === 'CLUSTER' ? '1/1/1' : '120'} onValider={v => ecrire('clusterMode', v)} /></label>}
          {l.format === 'CLUSTER' && <label>Repos entre deux<Champ className="in" label="Repos du cluster" valeur={l.clusterRest ?? ''} placeholder="15s" onValider={v => ecrire('clusterRest', v)} /></label>}
        </div>
      )}
      <div className="fl2">
        <label>Tempo<Combobox value={l.tempo} options={lib.tempos} label="Tempo" placeholder="Libre" onCommit={v => ecrire('tempo', v)} /></label>
        <label>Élastique ou aide<Combobox value={l.assistance} options={lib.assistances} label="Assistance" placeholder="Aucune" onCommit={v => ecrire('assistance', v)} /></label>
      </div>
      {(l.assistance ?? '').trim() && <div style={{ marginTop: 10 }}><SensElastique resiste={!!l.assistanceResiste} onChange={v => ecrire('assistanceResiste', v)} /></div>}
      <label>Note pour l'athlète<Zone label="Note pour l'athlète" placeholder="Elle suivra l'exercice chaque semaine" valeur={l.coachNote ?? ''} onValider={v => ecrire('coachNote', v)} /></label>
      {naturesPossibles.length > 1 && (
        <div style={{ marginTop: 16 }}><Seg<ExerciseKind> label="Nature" plein valeur={l.kind || 'training'} choix={naturesPossibles.map(k => [k, LIBELLES[k]] as const)} onChoisir={onNature} /></div>
      )}
      <div className="f"><button type="button" className="b o" onClick={onFermer}>Terminé</button></div>
    </Fenetre>
  );
}

/* ── Un principal ── */

export function LigneDeRegle({ p, lib, joursParRole, semaines, objectifSaisi, disques, naturesPossibles, pastBlocks, ouverte, onOuvrir, monter, descendre, onPatch, onEcrire, onNature, onObjectif, onDupliquer, onSupprimer }: {
  p: Principle; lib: CoachLib; joursParRole: Record<Role, string>; semaines: number; objectifSaisi: boolean; disques: readonly number[];
  naturesPossibles: ExerciseKind[]; pastBlocks: BlockEditing[]; ouverte: boolean; onOuvrir: () => void; monter?: () => void; descendre?: () => void;
  onPatch: (patch: Partial<Principle>) => void; onEcrire: (f: keyof Principle, v: Valeur) => void; onNature: (k: ExerciseKind) => void;
  onObjectif?: () => void; onDupliquer: () => void; onSupprimer: () => void;
}) {
  const { t } = useTranslation();
  const [fen, setFen] = useState(false);
  const [parSemaine, setParSemaine] = useState(false);
  const [historique, setHistorique] = useState(false);
  const nom = nomEx(p.name);
  const enKilos = ((p.incrementUnit ?? '') || 'kg') === 'kg';
  // Départ, ajout et objectif se tiennent : on en saisit deux, le troisième se déduit.
  const [tape, setTape] = useState<string | null>(null);
  const [ordre, setOrdre] = useState<readonly ChampLie[]>(ORDRE_INITIAL);
  const deduitDeLaLigne = chargesParSemaine(p, semaines) ? progressionSurSemaines(p, semaines).weightMin ?? '' : '';
  // Un ajout en reps ou en séries se lit aussi à la dernière semaine, avec son unité.
  const fin = progressionSurSemaines(p, semaines);
  const finDeBloc = fin.reps ? `${kg(p.reps)} à ${kg(fin.reps)} ${p.repsUnit === 'sec' ? 's' : 'reps'}` : fin.sets ? `${kg(p.sets)} à ${kg(fin.sets)} séries` : '';
  const objectif = tape ?? deduitDeLaLigne;
  const saisir = (champ: ChampLie, v: string) => {
    if (!(objectifSaisi && enKilos)) { if (champ !== 'objectif') onEcrire(champ, v); return; }
    const suivant = [...ordre.filter(c => c !== champ), champ];
    setOrdre(suivant);
    const valeurs = { weight: p.weight ?? '', increment: p.increment ?? '', objectif, [champ]: v };
    const deduit = champDeduit(valeurs, suivant, semaineDuPic(p, semaines));
    if (champ === 'objectif') setTape(v);
    else if (deduit?.champ === 'objectif') setTape(null);
    const patch: Partial<Principle> = {
      ...(champ !== 'objectif' ? { [champ]: v } : {}),
      ...(deduit && deduit.champ !== 'objectif' ? { [deduit.champ]: deduit.valeur } : {}),
    };
    if (Object.keys(patch).length) onPatch(patch);
  };
  const offerts = ([1, 2, 3] as const).filter(r => joursParRole[r] || r === p.tier);
  const sesJours = joursParRole[p.tier as Role] ?? '';
  const projetees = semainesProjetees(p, semaines, disques);
  const progression = nom ? resumeDeProgression(p, semaines, disques, t) : null;
  const precision = precise(p);
  const charges = projetees?.map(s => nombre(s.weight)) ?? [];
  const chiffrees = charges.length > 0 && charges.every(c => c !== null);
  return (
    <>
      <tr className={ouverte ? 'on' : ''}>
        <td><button type="button" className="nomb" onClick={() => setFen(true)}>{nom}</button>{precision && <><br /><span className="ter pt">{precision}</span></>}</td>
        <td>{(() => {
          const quand = <>{sesJours || <span className="hot">Aucun jour</span>}<span className="ter pt">{(ROLES[p.tier as Role] ?? '').toLowerCase()}</span></>;
          // Un seul jour possible : rien à choisir, donc pas de menu.
          return offerts.length === 1 && sesJours ? <span className="quand">{quand}</span> : (
            <Menu entrees={(offerts.length ? offerts : [1, 2, 3] as const).map(r => ({ t: joursParRole[r] ? `${joursParRole[r]}, ${ROLES[r].toLowerCase()}` : ROLES[r], on: r === p.tier, f: () => onEcrire('tier', String(r)) }))}>
              <button type="button" className="fil quand" style={{ marginLeft: -10 }} aria-label={`Jour de ${nom}`}>{quand}<Ic n="chev" /></button></Menu>);
        })()}</td>
        <td className="n"><div className="c"><Champ colonne="t-sets" label={`Séries, ${nom}`} {...ENTREE.entier} valeur={p.sets ?? ''} placeholder="–" onValider={v => onEcrire('sets', v)} /></div></td>
        <td className="n"><Reps l={p} nom={nom} ecrire={onEcrire} /></td>
        <td className="n"><div className="c kg"><Champ colonne="t-kg" label={`Charge de la semaine 1, ${nom}`} {...ENTREE.decimal} valeur={kg(p.weight)} placeholder="–" onValider={v => saisir('weight', point(v))} /><Verrou l={p} ecrire={onEcrire} /></div></td>
        <td className="n"><ParSemaine l={p} nom={nom} disques={disques} ecrire={onEcrire} onIncrement={v => saisir('increment', v)} /></td>
        {objectifSaisi && <td className="n">{enKilos
          ? <div className="c kg vise"><Champ colonne="t-obj" label={`Objectif, ${nom}`} {...ENTREE.decimal} valeur={kg(objectif)} placeholder="–" onValider={v => saisir('objectif', point(v))} /></div>
          : <span className="ter">–</span>}</td>}
        <td className="n">{progression && projetees
          ? <button type="button" className="sems" aria-label={`Semaine par semaine, ${nom}`} onClick={() => setParSemaine(true)}>{chiffrees && semaines <= 6
            ? projetees.map((s, k) => <span key={s.semaine} className={s.regle ? 'reg' : ''}>{kg(String(charges[k]))}</span>)
            : <><span>{chiffrees ? `${kg(String(charges[0]))} à ${kg(String(charges[charges.length - 1]))}` : 'Régler'}</span>{progression.exceptions > 0 && <span className="reg">{progression.exceptions} réglée{progression.exceptions > 1 ? 's' : ''}</span>}</>}<Ic n="chev" tourne={-90} /></button>
          : <span className="mut" title="Une semaine se règle à part quand l'ajout est en kilos">{finDeBloc || <span className="ter">–</span>}</span>}</td>
        <td className="n"><Repos l={p} nom={nom} ecrire={onEcrire} /></td>
        <td className="n"><Vise l={p} nom={nom} ecrire={onEcrire} /></td>
        <td className="n"><button type="button" className="i" aria-expanded={ouverte} aria-label={`Détail de ${nom}`} onClick={onOuvrir}><Ic n="chev" /></button>
          {fen && <PrecisionsDeTrame l={p} lib={lib} naturesPossibles={naturesPossibles} ecrire={onEcrire} onNature={onNature} onFermer={() => setFen(false)} />}
          {progression && <ProgressionDuPrincipe p={p} semaines={semaines} disques={disques} onRegles={weekRules => onPatch({ weekRules })} ouverte={parSemaine} onOuverte={setParSemaine} />}</td>
      </tr>
      {ouverte && (
        <tr className="tr-d"><td colSpan={objectifSaisi ? 11 : 10}><div>
          <div className="mg" style={{ alignItems: 'end' }}>
            <div>{charges.filter(c => c !== null).length > 1
              ? <><b>{nom}{progression && `, ${progression.resume.replace(' → ', ' à ')} kg`}</b>
                <Graphe etiquettes={charges.map((_, i) => `S${i + 1}`)} valeurs={charges} nom={`${nom}, semaine par semaine`} unite="kg" barres valeurSeule w={460} h={150} couleur={(_, i) => (i ? 'var(--off)' : 'var(--gold)')} /></>
              : <p className="mut">Une charge de départ et un ajout par semaine en kilos dessinent la progression.</p>}</div>
            <div><span className="ter pt">Variantes et tempo</span><p style={{ marginBottom: 10 }}>{precision || 'Aucun'}</p>
              <span className="ter pt">Note pour l'athlète</span><p>{(p.coachNote ?? '').trim() || 'Aucune'}</p></div>
          </div>
          <div className="ma">
            <button type="button" className="b p" onClick={() => setFen(true)}>Préciser</button>
            {onObjectif && <button type="button" className="b p" onClick={onObjectif}>En faire un objectif du bloc</button>}
            {pastBlocks.length > 0 && <button type="button" className="b p" aria-expanded={historique} onClick={() => setHistorique(h => !h)}>Blocs passés</button>}
            <button type="button" className="b p" onClick={onDupliquer}><Ic n="cop" />Dupliquer</button>
            {monter && <button type="button" className="b p" onClick={monter}><Ic n="haut" />Monter</button>}
            {descendre && <button type="button" className="b p" onClick={descendre}><Ic n="chev" />Descendre</button>}
            <button type="button" className="b p x" onClick={onSupprimer}><Ic n="bin" />Supprimer</button>
          </div>
          {historique && <div className="repris" style={{ marginTop: 14 }}><MovementHistory movement={p.name ?? ''} pastBlocks={pastBlocks} /></div>}
        </div></td></tr>
      )}
    </>
  );
}

/* ── Le renforcement ── */

/** Ce qui vaut pour tout le groupe se règle une fois, sur sa première ligne. */
export function TeteDeGroupeDeTrame({ a, taille, ecrire, onNature, onDelier }: {
  a: BaseAccessory; taille: number; ecrire: (f: keyof BaseAccessory, v: Valeur) => void; onNature: (n: NatureDeGroupe) => void; onDelier: () => void;
}) {
  const nature = natureDe(a);
  const chrono = estChronometre(nature);
  return (
    <tr className="tr-g"><td colSpan={8}><div className="gh">{chrono && <Ic n="chro" />}
      <select aria-label="Nature du groupe" value={nature} onChange={e => onNature(e.target.value as NatureDeGroupe)}>{NATURES_DE_GROUPE.map(k => <option key={k} value={k}>{libelleGroupe(taille, k)}</option>)}</select>
      {lesSeriesSeSaisissent(nature) && <><div className="c"><Champ label="Tours" {...ENTREE.entier} valeur={a.sets ?? ''} onValider={v => ecrire('sets', v)} /></div>tours</>}
      {chrono && <>{nature === 'emom' ? ', un départ toutes les' : 'le plus de tours en'}<div className="c"><Champ label="Secondes" {...ENTREE.entier} valeur={a.clusterMode ?? ''} onValider={v => ecrire('clusterMode', repos(v))} /></div>s</>}
      {leReposSeSaisit(nature) && <>, repos<div className="c l"><Champ label="Repos du groupe" placeholder="libre" valeur={mmss(a.rest) || (a.rest ?? '')} onValider={v => ecrire('rest', repos(v))} /></div>après {taille === 2 ? 'les deux' : 'le dernier'}</>}
      <button type="button" className="b g p" onClick={onDelier}>Délier</button>
    </div></td></tr>
  );
}

export function LigneDeRenfo({ a, lettre, enGroupe, suite, lib, exercices, disques, naturesPossibles, jours, dernierDuGroupe, gestes, onEcrire, onNature }: {
  a: BaseAccessory; lettre: string; enGroupe: boolean;
  /** Pas la première ligne de son groupe : un dropset n'a qu'un exercice, celui de la première. */
  suite: boolean;
  lib: CoachLib; exercices: string[]; disques: readonly number[]; naturesPossibles: ExerciseKind[]; jours: { day: string; nom: string }[]; dernierDuGroupe: boolean;
  gestes: { monter?: () => void; descendre?: () => void; lier?: () => void; dupliquer: () => void; supprimer: () => void; objectif?: () => void };
  onEcrire: (f: keyof BaseAccessory, v: Valeur) => void; onNature: (k: ExerciseKind) => void;
}) {
  const [fen, setFen] = useState(false);
  const nature = natureDe(a);
  const nom = nomEx(a.name);
  const precision = [precise(a, naturesPossibles.length > 1), enGroupe && !dernierDuGroupe && a.unbroken && 'sans lâcher avec la suivante', (a.coachNote ?? '').trim() && 'note'].filter(Boolean).join(', ');
  return (
    <tr className={enGroupe ? 'bi' : ''}>
      <td>{lettre && <span className="lt" style={{ color: 'var(--blue)' }}>{lettre}</span>}<button type="button" className="nomb" onClick={() => setFen(true)}>{nom || 'Choisir'}</button>
        {precision && <><br /><span className="ter pt">{precision}</span></>}</td>
      <td className="n">{enGroupe ? <span className="ter" title="Réglé pour tout le groupe">{a.sets || '–'}</span>
        : <div className="c"><Champ colonne="t-sets" label={`Séries, ${nom}`} {...ENTREE.entier} valeur={a.sets ?? ''} placeholder="–" onValider={v => onEcrire('sets', v)} /></div>}</td>
      <td className="n"><Reps l={a} nom={nom} ecrire={onEcrire} /></td>
      <td className="n"><div className="c kg"><Champ colonne="t-kg" label={`Charge de la semaine 1, ${nom}`} {...ENTREE.decimal} valeur={kg(a.weight)} placeholder="–" onValider={v => onEcrire('weight', point(v))} /><Verrou l={a} ecrire={onEcrire} /></div></td>
      <td className="n"><ParSemaine l={a} nom={nom} disques={disques} ecrire={onEcrire} onIncrement={v => onEcrire('increment', v)} /></td>
      <td className="n">{enGroupe || !leReposSeSaisit(nature) ? <span className="ter">–</span> : <Repos l={a} nom={nom} ecrire={onEcrire} />}</td>
      <td className="n"><Vise l={a} nom={nom} ecrire={onEcrire} /></td>
      <td className="n">
        <Menu align="end" entrees={() => [
          { t: 'Préciser', ic: 'pen', f: () => setFen(true) },
          gestes.objectif && { t: 'En faire un objectif du bloc', ic: 'cup', f: gestes.objectif },
          gestes.lier && { t: enGroupe ? 'Ajouter le suivant au groupe' : 'Lier au suivant', ic: 'link', f: gestes.lier },
          enGroupe && !dernierDuGroupe && nature !== 'dropset' && { t: 'Sans lâcher avec la suivante', on: !!a.unbroken, f: () => onEcrire('unbroken', !a.unbroken) },
          { t: 'Monter', ic: 'haut', off: !gestes.monter, f: () => gestes.monter?.() },
          { t: 'Descendre', ic: 'chev', off: !gestes.descendre, f: () => gestes.descendre?.() },
          { t: 'Dupliquer', ic: 'cop', f: gestes.dupliquer },
          { t: 'Supprimer', ic: 'bin', x: true, f: gestes.supprimer },
          { h: 'Déplacer vers' },
          ...jours.map(j => ({ t: j.nom, on: j.day === a.day, f: () => onEcrire('day', j.day) })),
        ]}><button type="button" className="i" aria-label={`Actions sur ${nom}`}><Ic n="dots" /></button></Menu>
        {fen && <PrecisionsDeTrame l={a} lib={lib} exercices={nature === 'dropset' && suite ? undefined : exercices} naturesPossibles={naturesPossibles} chrono={enGroupe && estChronometre(nature)} ecrire={onEcrire} onNature={onNature} onFermer={() => setFen(false)} />}
      </td>
    </tr>
  );
}


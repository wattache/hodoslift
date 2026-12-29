import type { ReactNode } from 'react';

import type { BaseAccessory, ExerciseKind, Principle } from '@/api/types';
import { SensElastique } from '@/components/training/sens-elastique';
import { Combobox, ComboboxMultiple } from '@/components/ui/combobox';
import type { CoachLib } from '@/lib/coach-lib';
import { incrementChargeable } from '@/lib/disques';
import { estChronometre, leReposSeSaisit, lesSeriesSeSaisissent, libelleGroupe, natureDe, NATURES_DE_GROUPE, type NatureDeGroupe } from '@/lib/groupe';
import { nombre } from '@/lib/objectif-depuis-ligne';
import { AIMED_RPE_OPTIONS } from '@/lib/rpe';
import { MAX_VARIANTES } from '@/lib/variantes';
import { Champ, Fenetre, Menu, Seg, Zone, type Entree } from './briques';
import { Feuille } from './feuille';
import { Ic } from './icones';
import { ensuite, picDe, teinte, uniteDe, vg, type LigneDeTrame, type SemaineSuivante } from './progression';
import { kg, mmss, nomEx, point, repos } from './seance';

export const ROLES = { 1: 'Primaire', 2: 'Secondaire', 3: 'Tertiaire' } as const;
export type Role = keyof typeof ROLES;
export const LIBELLES: Record<ExerciseKind, string> = { training: 'Entraînement', warmup: 'Échauffement', rehab: 'Kiné' };
const UNITES: Record<string, string> = { kg: 'kg', reps: 'rep', rpe: 'RPE', sets: 'sér.' };

type Valeur = string | null | string[] | boolean;
/** Les champs que principe et accessoire ont en commun. */
type ChampCommun = keyof Principle & keyof BaseAccessory;
export type Patch = Partial<Principle> & Partial<BaseAccessory>;
export type Patcher = (p: Patch) => void;
export type Entrees = (Entree | null | false | undefined)[];

/** Ce qui se dit d'une ligne en une fois : « 3 × 5 à 100 kg ». */
export const enMots = (l: Pick<LigneDeTrame, 'sets' | 'reps' | 'weight'>) => `${l.sets || '–'} × ${l.reps || '–'}${l.weight ? ` à ${kg(l.weight)} kg` : ''}`;
/** Un ajout que ses petits disques ne permettent pas. */
export const horsDisques = (l: LigneDeTrame, disques: readonly number[]) => {
  const pas = nombre(l.increment);
  return uniteDe(l) === 'kg' && pas !== null && !incrementChargeable(pas, disques, l.name ?? '');
};

/** Ce qui précise une ligne de renforcement : exercice, variantes, format, tempo, aide, note, nature. */
export function PrecisionsDeTrame({ l, lib, exercices, naturesPossibles, chrono, ecrire, onNature, onFermer }: {
  l: LigneDeTrame; lib: CoachLib; exercices?: string[]; naturesPossibles: ExerciseKind[]; chrono?: boolean;
  ecrire: (f: ChampCommun, v: Valeur) => void; onNature: (k: ExerciseKind) => void; onFermer: () => void;
}) {
  const formats = [...new Set(['', ...lib.formats, l.format ?? ''])];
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

/* ── Les pièces d'une ligne ── */

const Tempo = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 3h6l4 18H5z" /><path d="M12 15l6-9" /></svg>;

/** Le format et son motif : « CLUSTER 1/1/1 », « EMOM 120 s ». */
const ditLeFormat = (l: LigneDeTrame) => (l.format ? `${l.format}${l.clusterMode ? ` ${l.clusterMode}${/^\d+$/.test(l.clusterMode) ? ' s' : ''}` : ''}` : '');

export function Meta({ l, aussi, natures, note = true, liee }: { l: LigneDeTrame; aussi?: string; natures?: boolean; note?: boolean; liee?: boolean }) {
  const V = (l.variant ?? []).filter(Boolean);
  const format = ditLeFormat(l);
  const texte = note ? (l.coachNote ?? '').trim() : '';
  const nature = natures && l.kind && l.kind !== 'training' ? LIBELLES[l.kind] : '';
  if (!V.length && !l.tempo && !format && !l.assistance && !texte && !aussi && !nature && !liee) return null;
  return (
    <span className="ba-meta">
      {V.map(v => <span key={v} className="ba-va">{v}</span>)}
      {format && <span className="ba-va ba-fo">{format}</span>}
      {l.tempo && <span className="ba-mi"><Tempo />{l.tempo}</span>}
      {l.assistance && <span className="ba-mi">{l.assistance}{l.assistanceResiste ? ', résiste' : ''}</span>}
      {nature && <span className="ba-mi">{nature.toLowerCase()}</span>}
      {liee && <span className="ba-mi">sans lâcher avec la suivante</span>}
      {aussi && <span className="ba-mi">aussi {aussi}</span>}
      {texte && <span className="ba-mi ba-no" title={texte}>« {texte} »</span>}
    </span>
  );
}

export const Pastille = ({ tier, lettre }: { tier?: number; lettre?: string }) =>
  (lettre ? <span className="ba-p l">{lettre}</span> : tier ? <span className={`ba-p q${tier}`} title={ROLES[tier as Role]}>{tier}</span> : <span className="ba-p o" aria-hidden />);

export function Vise({ l, nom, patch, label = `RPE visé, ${nom}` }: { l: LigneDeTrame; nom: string; patch: Patcher; label?: string }) {
  return (
    <select className={`ba-rpe ${teinte(l.aimedRPE)}`} aria-label={label} value={l.aimedRPE ?? ''} onChange={e => patch({ aimedRPE: e.target.value })}>
      {[...new Set([...AIMED_RPE_OPTIONS, l.aimedRPE ?? ''])].map(o => <option key={o} value={o}>{vg(o) || '–'}</option>)}</select>
  );
}
function Unite({ l, nom, patch }: { l: LigneDeTrame; nom: string; patch: Patcher }) {
  return (
    <select className="ba-u" aria-label={`Unité de l'ajout, ${nom}`} value={uniteDe(l)} onChange={e => patch({ incrementUnit: e.target.value as Principle['incrementUnit'] })}>
      {Object.entries(UNITES).map(([v, t]) => <option key={v} value={v}>{v === 'reps' && l.repsUnit === 'sec' ? 's' : t}</option>)}</select>
  );
}
/** L'ajout d'une ligne : son nombre, son unité, et l'alerte quand ses disques ne le permettent pas. */
function Ajout({ l, nom, patch, disques, className }: { l: LigneDeTrame; nom: string; patch: Patcher; disques: readonly number[]; className: string }) {
  const hors = horsDisques(l, disques);
  return (
    <span className={`${className} ${hors ? 'hors' : ''}`} title={hors ? 'Aucun de ses petits disques ne permet cet ajout' : undefined}>{l.increment && !/^[-+]/.test(l.increment) && <i>+</i>}
      <Champ colonne="ba-inc" label={`Ajout par semaine, ${nom}`} inputMode="decimal" placeholder="–" valeur={kg(l.increment)} onValider={v => patch({ increment: point(v) })} /><Unite l={l} nom={nom} patch={patch} /></span>
  );
}

/** Les semaines qui suivent : la charge monte, le fond aussi. */
function Suite({ l, n, S, toutes, vise, onOuvrir }: { l: LigneDeTrame; n: number; S: SemaineSuivante[] | null; toutes: boolean; vise?: boolean; onOuvrir?: () => void }) {
  if (!S?.length) return <span />;
  const pic = picDe(l, n);
  const vues = toutes ? S : S.slice(-1);
  const cases = vues.map((s, k) => {
    const fin = k === vues.length - 1;
    return <span key={k} className={`ba-s ${s.ton} ${fin ? 'fin' : ''} ${s.regle ? 'reg' : ''}`} style={{ '--f': `${Math.round(7 + 19 * (k + 1) / vues.length)}%` } as React.CSSProperties}>{s.v}{vise && (toutes ? k === pic - 2 : fin) && <Ic n="cup" />}</span>;
  });
  return onOuvrir ? <button type="button" className="ba-suite" aria-label={`Semaine par semaine, ${nomEx(l.name)}`} onClick={onOuvrir}>{cases}</button> : <span className="ba-suite">{cases}</span>;
}

export interface LigneProps {
  id: string; l: LigneDeTrame; tier?: number; lettre?: string; n: number; disques: readonly number[];
  /** Vue par mouvement : la ligne porte ses jours, son nom est déjà en titre. */
  jour?: { nom: string; role: string }; aussi?: string; suite?: boolean; vise?: boolean; montree?: boolean; natures?: boolean; liee?: boolean;
  enGroupe?: boolean; sansRepos?: boolean; tel: boolean; toutes: boolean;
  patch: Patcher; menu: () => Entrees; preciser: () => void; ouvrirFeuille: () => void;
  /** Vers la même ligne, dans l'autre lecture. */
  pivoter?: () => void; versQuoi?: string; semaines?: () => void;
}

/** Une ligne de la trame, la même pour un principal et pour un exercice de renforcement. */
export function Ligne({ id, l, tier, lettre, n, disques, jour, aussi, suite, vise, montree, natures, liee, enGroupe, sansRepos, tel, toutes, patch, menu, preciser, ouvrirFeuille, pivoter, versQuoi, semaines }: LigneProps) {
  const nom = nomEx(l.name) || 'Choisir';
  const S = ensuite(l, n, disques);
  const tete = jour ? <><b>{jour.nom}</b>{!suite && <span className="ba-role">{jour.role}</span>}</> : <b>{nom}</b>;
  const classe = `ba-l ${tel ? 'tel' : ''} ${tier ? 'pr1' : ''} ${suite ? 'meme' : ''} ${montree ? 'vue' : ''}`;
  if (tel) {
    // L'arrivée est le pic, comme dans le tableau : une dernière semaine allégée n'en est pas une.
    const fin = S?.[picDe(l, n) - 2];
    return (
      <button type="button" data-l={id} className={classe} onClick={ouvrirFeuille}>
        <Pastille tier={tier} lettre={lettre} />
        <span className="ba-n"><span>{tete}</span><Meta l={l} aussi={aussi} natures={natures} note={false} liee={liee} /></span>
        <span className="ba-r">{vise && <Ic n="cup" />}{l.weight
          ? <><span className="ba-k"><b>{kg(l.weight)}</b>{fin?.ton === 'kg' && <><i>→</i><b className="f">{fin.v}</b></>} kg</span><span className="ba-v">{l.sets || '–'} × {l.reps || '–'}{l.repsUnit === 'sec' ? ' s' : ''}</span></>
          : <><span className="ba-v g">{l.sets || '–'} × {l.reps || '–'}{l.repsUnit === 'sec' ? ' s' : ''}</span>
            {l.aimedRPE && <span className="ba-k"><span className="ter">RPE</span> <b className={`t ${teinte(l.aimedRPE)}`}>{vg(l.aimedRPE)}</b>{fin && uniteDe(l) === 'rpe' && <><i>→</i><b className={`t ${fin.ton}`}>{fin.v}</b></>}</span>}</>}</span>
      </button>
    );
  }
  return (
    <div data-l={id} className={classe}>
      {pivoter ? <button type="button" className="ba-piv" title={versQuoi} aria-label={versQuoi} onClick={pivoter}><Pastille tier={tier} /></button> : <Pastille tier={tier} lettre={lettre} />}
      <span className="ba-n"><button type="button" className="ba-nom" onClick={preciser}>{tete}</button><Meta l={l} aussi={aussi} natures={natures} liee={liee} /></span>
      <span className="ba-c">{enGroupe ? <span className="ba-fixe" title="Réglé pour tout le groupe">{l.sets || '–'}</span> : <Champ colonne="ba-sets" label={`Séries, ${nom}`} inputMode="numeric" placeholder="–" valeur={l.sets ?? ''} onValider={v => patch({ sets: v })} />}
        <i>×</i><Champ colonne="ba-reps" label={`Répétitions, ${nom}`} placeholder="–" valeur={l.reps ?? ''} onValider={v => patch({ reps: v })} />{l.repsUnit === 'sec' && <i>s</i>}</span>
      <span className={`ba-c kg ${l.weight ? '' : 'nul'}`}><Champ colonne="ba-kg" label={`Charge de la semaine 1, ${nom}`} inputMode="decimal" placeholder="–" valeur={kg(l.weight)} onValider={v => patch({ weight: point(v) })} />{l.weight && <i>kg</i>}{l.weightLocked && <Ic n="lock" />}</span>
      <Vise l={l} nom={nom} patch={patch} />
      <Ajout l={l} nom={nom} patch={patch} disques={disques} className={`ba-c ajou ${l.increment ? '' : 'nul'}`} />
      <Suite l={l} n={n} S={S} toutes={toutes} vise={vise} onOuvrir={semaines} />
      <span className="ba-c re">{sansRepos ? <span className="ba-fixe">–</span> : <Champ colonne="ba-repos" label={`Repos, ${nom}`} placeholder="–" valeur={mmss(l.rest) || (l.rest ?? '')} onValider={v => patch({ rest: repos(v) })} />}</span>
      <Menu align="end" entrees={menu}><button type="button" className="i" aria-label={`Actions sur ${nom}`}><Ic n="dots" /></button></Menu>
    </div>
  );
}

/** Au téléphone, tout ce qui se règle sur une ligne tient dans une feuille, comme dans la séance. */
export function FeuilleDeLigne({ l, tier, n, disques, patch, vise, enGroupe, sansRepos, natures, menu, preciser, semaines, dupliquer, supprimer, onFermer }: {
  l: LigneDeTrame; tier?: number; n: number; disques: readonly number[]; patch: Patcher; vise?: boolean; enGroupe?: boolean; sansRepos?: boolean; natures?: boolean;
  menu: () => Entrees; preciser: () => void; semaines?: () => void; dupliquer: () => void; supprimer: () => void; onFermer: () => void;
}) {
  const nom = nomEx(l.name) || 'Exercice';
  const S = ensuite(l, n, disques);
  const toutes = !!S && S.length <= 5;
  const champ = (t: string, e: ReactNode) => <label className="ba-ch"><span>{t}</span>{e}</label>;
  return (
    <Feuille titre={nom} avant={<Pastille tier={tier} />} sous={<Meta l={l} natures={natures} />} onFermer={onFermer}>
      <div className="ba-g4">
        {champ('Séries', <Champ className="in" label={`Séries, ${nom}`} disabled={enGroupe} inputMode="numeric" placeholder="–" valeur={l.sets ?? ''} onValider={v => patch({ sets: v })} />)}
        {champ(l.repsUnit === 'sec' ? 'Secondes' : 'Reps', <Champ className="in" label={`Répétitions, ${nom}`} placeholder="–" valeur={l.reps ?? ''} onValider={v => patch({ reps: v })} />)}
        {champ('Repos', <Champ className="in" label={`Repos, ${nom}`} disabled={sansRepos} placeholder="–" valeur={mmss(l.rest) || (l.rest ?? '')} onValider={v => patch({ rest: repos(v) })} />)}
        {champ('RPE visé', <Vise l={l} nom={nom} patch={patch} />)}
      </div>
      <div className="ba-g2">
        {champ('kg, semaine 1', <Champ className="in ac" label={`Charge de la semaine 1, ${nom}`} inputMode="decimal" placeholder="–" valeur={kg(l.weight)} onValider={v => patch({ weight: point(v) })} />)}
        {champ('Ajout par semaine', <Ajout l={l} nom={nom} patch={patch} disques={disques} className="in ba-inu" />)}
      </div>
      {!!S?.length && <div className="ba-ens"><div className="ba-sem">{(toutes ? S.map((_, k) => k + 2) : [n]).map(k => <span key={k}>Semaine {k}</span>)}</div><Suite l={l} n={n} S={S} toutes={toutes} vise={vise} onOuvrir={semaines} /></div>}
      <div className="touches ba-to"><button type="button" onClick={preciser}><Ic n="pen" />Préciser</button><button type="button" onClick={dupliquer}><Ic n="cop" />Dupliquer</button><button type="button" onClick={supprimer}><Ic n="bin" />Supprimer</button>
        <Menu align="end" entrees={menu}><button type="button"><Ic n="dots" />Plus</button></Menu></div>
    </Feuille>
  );
}

/** Ce qui vaut pour tout le groupe se règle une fois, au-dessus de ses lignes. */
export function TeteDeGroupeDeTrame({ a, taille, ecrire, onNature, onDelier }: {
  a: BaseAccessory; taille: number; ecrire: (f: keyof BaseAccessory, v: string) => void; onNature: (n: NatureDeGroupe) => void; onDelier: () => void;
}) {
  const nature = natureDe(a);
  return (
    <div className="ba-gh">{estChronometre(nature) && <Ic n="chro" />}
      <select aria-label="Nature du groupe" value={nature} onChange={e => onNature(e.target.value as NatureDeGroupe)}>{NATURES_DE_GROUPE.map(k => <option key={k} value={k}>{libelleGroupe(taille, k)}</option>)}</select>
      {lesSeriesSeSaisissent(nature) && <span className="ba-c"><Champ label="Tours" inputMode="numeric" placeholder="–" valeur={a.sets ?? ''} onValider={v => ecrire('sets', v)} /><i>tours</i></span>}
      {estChronometre(nature) && <span className="ba-c"><i>{nature === 'emom' ? 'un départ toutes les' : 'le plus de tours en'}</i><Champ label="Secondes" inputMode="numeric" placeholder="–" valeur={a.clusterMode ?? ''} onValider={v => ecrire('clusterMode', repos(v))} /><i>s</i></span>}
      {leReposSeSaisit(nature) && <span className="ba-c" title={`Repos après ${taille === 2 ? 'les deux' : 'le dernier'}`}><Ic n="chro" /><Champ label="Repos du groupe" placeholder="libre" valeur={mmss(a.rest) || (a.rest ?? '')} onValider={v => ecrire('rest', repos(v))} /></span>}
      <button type="button" className="b g p" onClick={onDelier}>Délier</button>
    </div>
  );
}

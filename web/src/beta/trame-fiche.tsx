import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

import type { BlockEditing, BlockObjective, DayTiers, ExerciseKind, Principle, RegleDeSemaine } from '@/api/types';
import { MovementHistory } from '@/components/training/movement-history';
import { SensElastique } from '@/components/training/sens-elastique';
import { Combobox, ComboboxMultiple } from '@/components/ui/combobox';
import type { CoachLib } from '@/lib/coach-lib';
import { kindToWrite } from '@/lib/exercise-kind';
import type { ChampLie } from '@/lib/objectif-de-base';
import { memeLien, nombre, objectifDepuisLaLigne } from '@/lib/objectif-depuis-ligne';
import { ditLaLigne, estVisable } from '@/lib/objectifs-des-lignes';
import { arrondiAuDisque, avecLaRegle, pasDeDisque, semainesProjetees, type SemaineProjetee } from '@/lib/regles-par-semaine';
import { AIMED_RPE_OPTIONS } from '@/lib/rpe';
import { MAX_VARIANTES } from '@/lib/variantes';
import { Champ, Menu, rendreLaFrappe, Seg, Zone } from './briques';
import { Ic } from './icones';
import { arriveeDe, changerDUnite, CHAMP, ensuite, picDe, regler, SAISIE_NEUVE, saisir, signe, teinte, uniteDe, vg, type MemoireDUnites, type Unite } from './progression';
import { kg, mmss, nomEx, point, repos } from './seance';
import { enMots, horsDisques, LIBELLES, Pastille, ROLES, Vise, type Entrees, type Role } from './trame-lignes';

const DIT: Record<Unite, string> = { kg: 'kg', rpe: 'RPE', reps: 'reps', sets: 'séries' };
const TROIS = [1, 2, 3] as const;
/** Le rôle de chaque jour, pour un mouvement. */
export type RolesParJour = Record<string, number | undefined>;

/** « 3 × 5 à 115 kg » : ce qu'un objectif vise. */
export const ditObjectif = (o: BlockObjective) => {
  const [a, b] = [kg(o.weightMin), kg(o.weightMax)];
  return `${o.sets || '–'} × ${o.reps || '–'}${a || b ? ` à ${a && b && a !== b ? `${a}–${b}` : a || b} kg` : ''}`;
};

/* ── Une semaine et sa règle ── */

/** Une semaine dit sa règle en clair ; un clic l'ouvre et la règle. */
function SemaineDeFiche({ l, s, avant, n, pic, disques, ecrire, ouverte, ouvrir }: {
  l: Principle; s: SemaineProjetee; avant: SemaineProjetee | null; n: number; pic: boolean; disques: readonly number[];
  ecrire: (r: RegleDeSemaine[]) => void; ouverte: boolean; ouvrir: () => void;
}) {
  const r = s.regle;
  const k = s.semaine;
  const pour = r?.loadPercent ?? null;
  const charge = nombre(s.weight);
  const av = avant ? nombre(avant.weight) : null;
  const inc = nombre(l.increment);
  const poser = (x: { sets?: number | null; loadPercent?: number | null }) => ecrire(avecLaRegle(l.weekRules ?? [], k, { sets: r?.sets ?? null, loadPercent: pour, ...x }));
  const [pct, setPct] = useState(String(pour ?? ''));
  const [ser, setSer] = useState(String(r?.sets ?? ''));
  useEffect(() => { setPct(String(pour ?? '')); }, [pour]);
  useEffect(() => { setSer(String(r?.sets ?? '')); }, [r?.sets]);
  const lit = (v: string, max: number) => (/^\d+$/.test(v.trim()) && +v >= 1 && +v <= max ? +v : null);
  const ecart = charge !== null && av !== null ? Math.round((charge - av) * 100) / 100 : 0;
  const mots = !avant ? 'Départ' : [r?.sets != null && `${r.sets} série${r.sets > 1 ? 's' : ''}`, pour !== null ? `${pour} % de S${k - 1}` : inc ? `${signe(l.increment!)} kg` : l.weightLocked ? 'même charge' : r?.sets != null ? '' : 'sans ajout'].filter(Boolean).join(', ');
  const tete = <><b>S{k}</b><span className="ba-xv">{s.sets || '–'} × {l.reps || '–'}</span><span className="ba-xm">{mots}{pour !== null && ecart !== 0 && <em>{signe(ecart)}</em>}{pic && <em className="pic">pic</em>}</span>
    <strong style={{ '--f': `${Math.round(5 + 21 * k / n)}%` } as CSSProperties}>{charge === null ? s.weight || '–' : <>{kg(s.weight)} <i>kg</i></>}</strong></>;
  if (!avant) return <div className="ba-xs" data-semaine={k}><div className="ba-xsl">{tete}<span /></div></div>;

  const nSer = nombre(s.sets);
  const poserSer = (v: number) => { if (v >= 1 && v <= 50) poser({ sets: String(v) === String(avant.sets) ? null : v }); };
  const fauxPct = pour !== null && pct.trim() !== '' && lit(pct, 100) === null;
  const fauxSer = ser.trim() !== '' && lit(ser, 50) === null;
  const avecAjout = av === null ? null : inc === null ? (l.weightLocked ? av : null) : Math.round((av + inc) * 100) / 100;
  const brut = av !== null && pour !== null ? Math.round(av * pour) / 100 : null;
  const option = (choisi: boolean, titre: string, vaut: number | null, f: () => void, off = false) => (
    <button type="button" role="radio" aria-checked={choisi} disabled={off} onClick={f}><span className="ba-xo1" />{titre}<b>{vaut === null ? '–' : `${vg(vaut)} kg`}</b></button>);
  return (
    <div className={`ba-xs ${r ? 'reg' : ''} ${ouverte ? 'ouv' : ''}`} data-semaine={k}>
      <button type="button" className="ba-xsl" aria-expanded={ouverte} aria-label={`Règle de la semaine ${k}`} onClick={ouvrir}>{tete}<Ic n="chev" /></button>
      {ouverte && <div className="ba-xe">
        <div className="ba-xe1"><span>Séries</span>
          <span className="ba-pas"><button type="button" aria-label={`Une série de moins, semaine ${k}`} disabled={!nSer || nSer <= 1} onClick={() => poserSer(nSer! - 1)}>−</button>
            <input inputMode="numeric" aria-label={`Séries de la semaine ${k}`} className={fauxSer ? 'faux' : r?.sets != null ? 'mis' : ''} value={ser} placeholder={avant.sets || '–'}
              onChange={e => { setSer(e.target.value); const v = lit(e.target.value, 50); if (v || !e.target.value.trim()) poser({ sets: v }); }} />
            <button type="button" aria-label={`Une série de plus, semaine ${k}`} disabled={!nSer} onClick={() => poserSer(nSer! + 1)}>+</button></span>
          <small className={fauxSer ? 'faux' : ''}>{fauxSer ? 'De 1 à 50.' : r?.sets != null ? `au lieu de ${avant.sets || '–'}` : `comme S${k - 1}`}</small></div>
        <div className="ba-xe1 haut"><span>Charge</span>
          <div className="ba-xop" role="radiogroup" aria-label={`Charge de la semaine ${k}`}>
            {option(pour === null, inc ? `Ajout, ${signe(l.increment!)} kg` : l.weightLocked ? `Comme S${k - 1}` : 'Sans ajout, à remplir', avecAjout, () => poser({ loadPercent: null }))}
            {option(pour !== null, `% de S${k - 1}`, pour !== null ? charge : av === null ? null : arrondiAuDisque(av * .9, pasDeDisque(l.name, disques)), () => { if (pour === null) poser({ loadPercent: 90 }); }, av === null)}
            {pour !== null && <div className="ba-xe2"><span className="ba-pas"><button type="button" aria-label="Cinq pour cent de moins" disabled={pour <= 5} onClick={() => poser({ loadPercent: Math.max(5, pour - 5) })}>−</button>
              <span className="ba-xpc"><input inputMode="numeric" aria-label={`Pourcentage de la semaine ${k - 1}`} className={fauxPct ? 'faux' : 'mis'} value={pct}
                onChange={e => { setPct(e.target.value); const v = lit(e.target.value, 100); if (v) poser({ loadPercent: v }); }} onBlur={() => setPct(String(pour))} />%</span>
              <button type="button" aria-label="Cinq pour cent de plus" disabled={pour >= 100} onClick={() => poser({ loadPercent: Math.min(100, pour + 5) })}>+</button></span>
              <small className={fauxPct ? 'faux' : ''}>{fauxPct ? 'De 1 à 100 %.' : brut !== null && `${vg(av)} × ${pour} % = ${vg(brut)}${brut !== charge ? `, arrondi à ${vg(charge)}` : ''}`}</small></div>}
          </div></div>
        {(r || k < n) && <div className="ba-xe3">{k < n && <small>{r ? `S${k + 1} repart de là.` : `Une règle ici se répercute sur ${k + 1 === n ? `S${n}` : `S${k + 1} à S${n}`}.`}</small>}{r && <button type="button" onClick={() => ecrire(avecLaRegle(l.weekRules ?? [], k, null))}>Retirer la règle</button>}</div>}
      </div>}
    </div>
  );
}

/** Une semaine sans règle possible : ce qui monte, et ce qui reste. */
function SemaineSimple({ l, u, k, v, bouge }: { l: Principle; u: Unite; k: number; v: string | null; bouge: boolean }) {
  const val = v || '–';
  return (
    <div className="ba-xs" data-semaine={k}><div className="ba-xsl"><b>S{k}</b><span className="ba-xv">{u === 'sets' ? val : l.sets || '–'} × {u === 'reps' ? val : l.reps || '–'}</span>
      <span className="ba-xm">{k === 1 ? 'Départ' : bouge ? `${signe(l.increment!)} ${DIT[u]}` : 'sans ajout'}</span>
      <strong className={u === 'rpe' ? teinte(point(val)) : ''}>{u === 'rpe' && <i>RPE</i>}{vg(val)}{u !== 'rpe' && <i>{DIT[u]}</i>}</strong><span /></div></div>
  );
}

/* ── La fiche ── */

/** LA FICHE D'UNE PRINCIPALE, la même pour l'ajouter et pour la modifier.
 *
 *  Une ligne neuve est un brouillon : rien n'entre dans la trame avant « Ajouter ». Une ligne
 *  qui existe s'enregistre à chaque réglage, comme dans le tableau. */
export function FicheDePrincipale({ depart, vivante, jourDici, tel, n, disques, jours, nomDe, courtDe, mouvements, autresMouvements, principes, lib, naturesPossibles, pastBlocks, objectifs, porte, objectifsAuto, peutViser, patch: patchVif, ecrireJours, onAjouter, onFermer, menu }: {
  depart: Principle; vivante?: Principle; jourDici?: string; tel: boolean; n: number; disques: readonly number[];
  jours: DayTiers[]; nomDe: (d: DayTiers) => string; courtDe: (d: DayTiers) => string; mouvements: string[]; autresMouvements: () => string[]; principes: readonly Principle[];
  lib: CoachLib; naturesPossibles: ExerciseKind[]; pastBlocks: BlockEditing[];
  objectifs: readonly BlockObjective[];
  /** L'objectif que porte déjà cette ligne. */
  porte?: BlockObjective;
  /** Les primaires de ce bloc deviennent ses objectifs : une ligne neuve naît cochée. */
  objectifsAuto: boolean; peutViser: boolean;
  patch: (p: Partial<Principle>, vise?: boolean) => void; ecrireJours: (mouvement: string, R: RolesParJour) => void;
  onAjouter: (l: Principle, R: RolesParJour, vise: boolean) => void; onFermer: () => void; menu: () => Entrees;
}) {
  const neuve = !vivante;
  const [brouillon, setBrouillon] = useState(depart);
  const [voulu, setVoulu] = useState<boolean | null>(null);
  const [semaine, setSemaine] = useState<number | null>(null);
  const [passe, setPasse] = useState(false);
  const l = vivante ?? brouillon;
  const patch = neuve ? (x: Partial<Principle>) => setBrouillon(a => ({ ...a, ...x })) : patchVif;
  const nom = nomEx(l.name);
  const u = uniteDe(l);
  const enKilos = u === 'kg';
  const base = CHAMP[u];

  /* Ses jours : un ajout depuis un jour vise ce jour, tant que le coach n'en choisit pas d'autres. */
  const rolesDe = (m: string | null): RolesParJour => Object.fromEntries(jours.map(d => [d.day, m ? d.tiers[m] : undefined]));
  const viser = (m: string, r: number) => { const R = rolesDe(m); return jourDici && !R[jourDici] ? { ...R, [jourDici]: r } : R; };
  const [Rneuf, setRneuf] = useState<RolesParJour>(() => (depart.name ? viser(depart.name, depart.tier) : {}));
  const R = neuve ? Rneuf : rolesDe(l.name);
  const poserR = (x: RolesParJour) => (neuve ? setRneuf(x) : ecrireJours(l.name ?? '', x));
  const leurs = (r: number) => jours.filter(d => R[d.day] === r).map(nomDe).join(', ');
  const choisir = (m: string) => {
    const T = rolesDe(m);
    const pris = Object.values(T);
    const r = (jourDici && T[jourDici]) || TROIS.find(x => !pris.includes(x)) || 1;
    setRneuf(viser(m, r));
    patch({ name: m, tier: r as Role });
  };
  const role = (r: Role) => {
    if (neuve && jourDici && l.name && !rolesDe(l.name)[jourDici]) setRneuf({ ...rolesDe(l.name), [jourDici]: r });
    patch({ tier: r });
  };
  const soeurs = neuve && l.name ? principes.filter(p => p.name === l.name && p.tier === l.tier) : [];

  /* Ce qui monte. */
  const [saisie, setSaisie] = useState(SAISIE_NEUVE);
  const memoire = useRef<MemoireDUnites>({ reglages: {}, avant: {} });
  const visaitAvantLeRpe = useRef(false);
  const arrivee = arriveeDe(l, n, saisie, disques);
  const pic = picDe(l, n);
  const taper = (champ: ChampLie, v: string) => { const r = saisir(l, n, saisie, champ, v, disques); setSaisie(r.saisie); if (Object.keys(r.patch).length) patch(r.patch); };
  const poserLesRegles = (R2: RegleDeSemaine[]) => { const r = regler(l, n, saisie, R2); setSaisie(r.saisie); patch(r.patch); };
  const changer = (vers: Unite) => {
    if (vers === u) return;
    const r = changerDUnite(l, vers, memoire.current);
    memoire.current = r.memoire;
    setSaisie(SAISIE_NEUVE); setSemaine(null);
    // Un objectif ne porte pas de RPE : il s'en va le temps de l'essai, et revient avec l'unité.
    if (vers === 'rpe') visaitAvantLeRpe.current = !!porte;
    if (!neuve && u === 'rpe' && visaitAvantLeRpe.current && estVisable({ ...l, ...r.patch })) { visaitAvantLeRpe.current = false; patchVif(r.patch, true); } else patch(r.patch);
  };
  const S = semainesProjetees(l, n, disques);
  const suivantes = enKilos ? null : ensuite(l, n, disques);
  const regles = (l.weekRules ?? []).filter(r => r.week <= n);
  const debut = nombre(l[base]);
  const inc = nombre(l.increment);

  /* L'objectif du bloc. */
  const visable = estVisable(l);
  const vise = neuve ? visable && (voulu ?? (objectifsAuto && l.tier === 1)) : !!porte;
  const cible = objectifDepuisLaLigne(l, 'principe', n);
  const rival = visable && !porte ? objectifs.find(o => memeLien(o, cible)) : undefined;
  const aPart = porte && visable && !ditLaLigne(porte, l, n);

  const racine = useRef<HTMLDivElement>(null);
  const premier = (sel: string) => racine.current?.querySelector<HTMLElement>(sel)?.focus();
  /** Ce qui monte se règle dans la progression : ici, sa case dit d'où à où, et y mène. */
  const monte = (champ: string, sinon: ReactNode) => (base !== champ ? sinon : (
    <button type="button" className="in ba-mo" title="Se règle dans la progression" aria-label={`${champ === 'weight' ? 'Charge' : champ === 'aimedRPE' ? 'RPE visé' : champ === 'reps' ? 'Répétitions' : 'Séries'}, dans la progression`} onClick={() => premier('.ba-x3 input, .ba-x3 select')}>
      {l[base] ? <>{vg(kg(l[base]))}{arrivee && <> <u>→</u> {vg(arrivee)}</>}</> : <u>{tel ? 'plus bas' : 'à droite'}</u>}</button>));
  const verrou = <button type="button" className="i" aria-pressed={!!l.weightLocked} aria-label="Verrouiller la charge" title={l.weightLocked ? 'Charge verrouillée' : 'Verrouiller la charge'} onClick={() => patch({ weightLocked: !l.weightLocked })}><Ic n="lock" /></button>;
  const borne = (quoi: ChampLie, label: string, v: string | null | undefined) => (u === 'rpe'
    ? <select className={`ba-xrp ${teinte(point(v ?? ''))}`} data-colonne="fiche" aria-label={label} value={point(v ?? '')} onChange={e => taper(quoi, e.target.value)}>{[...new Set([...AIMED_RPE_OPTIONS, point(v ?? '')])].map(o => <option key={o} value={o}>{vg(o) || '–'}</option>)}</select>
    : <Champ colonne="fiche" label={label} inputMode={enKilos ? 'decimal' : 'numeric'} placeholder="–" valeur={kg(v)} onValider={x => taper(quoi, point(x))} />);
  const ch = (t: string, e: ReactNode) => <label className="ba-ch"><span>{t}</span>{e}</label>;
  const natures = naturesPossibles.length > 1 && <label>Nature<select className="in" value={l.kind || 'training'} onChange={e => patch({ kind: kindToWrite(e.target.value as ExerciseKind) ?? null })}>{naturesPossibles.map(k => <option key={k} value={k}>{LIBELLES[k]}</option>)}</select></label>;
  const alerte = (t: string) => <p className="ba-xn hot">{t}</p>;
  return (
    <Dialog.Root open onOpenChange={o => { if (!o) { rendreLaFrappe(); onFermer(); } }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fen-voile" />
        <Dialog.Content className={`fen ba-x ${tel ? 'tel' : ''}`} aria-describedby={undefined} onOpenAutoFocus={e => { e.preventDefault(); if (!tel) premier(l.name ? '[data-colonne="fiche"]' : '.ba-xmv'); else (e.currentTarget as HTMLElement).focus(); }}>
          <div ref={racine} className="ba-xf">
            <header className="ba-xt">
              <Dialog.Title asChild>{neuve
                ? <h3><span className="sr-only">Nouvelle principale : </span><Menu recherche="Chercher un mouvement" entrees={() => [
                    mouvements.length > 0 && { h: 'Dans la trame' }, ...mouvements.map(m => ({ t: nomEx(m), on: m === l.name, f: () => choisir(m) })),
                    { h: 'Autres mouvements' }, ...autresMouvements().map(m => ({ t: nomEx(m), on: m === l.name, f: () => choisir(m) }))]}>
                    <button type="button" className={`ba-xmv ${nom ? '' : 'vierge'}`}>{nom || 'Choisir le mouvement'}<Ic n="chev" /></button></Menu></h3>
                : <h3>{nom}</h3>}</Dialog.Title>
              {neuve ? <span className="mut">Nouvelle ligne</span> : <Menu align="end" entrees={menu}><button type="button" className="i" aria-label={`Actions sur ${nom}, fiche`}><Ic n="dots" /></button></Menu>}
              <Dialog.Close className="i" aria-label="Fermer"><Ic n="x" /></Dialog.Close>
            </header>

            <div className="ba-xc">
              <section>
                <div className="ba-xr" role="radiogroup" aria-label="Rôle">{TROIS.map(r => <button key={r} type="button" role="radio" aria-checked={l.tier === r} disabled={!l.name} onClick={() => role(r)}><Pastille tier={r} /><span>{ROLES[r]}<small>{leurs(r) || 'aucun jour'}</small></span></button>)}</div>
                {l.name && <div className="ba-xj" role="group" aria-label="Jours"><span>Jours</span>{jours.map(d => {
                  const x = R[d.day];
                  const la = x === l.tier;
                  return <button key={d.day} type="button" aria-pressed={la} aria-label={nomDe(d)} title={x && !la ? `${nomDe(d)} est en ${ROLES[x as Role].toLowerCase()}` : nomDe(d)}
                    onClick={() => poserR({ ...R, [d.day]: la ? undefined : l.tier })}>{courtDe(d)}{x && !la ? <sup>{x}</sup> : null}</button>;
                })}</div>}
                {l.name && !leurs(l.tier) && alerte('Choisis au moins un jour : sans lui, la ligne ne sera dans aucune semaine.')}
                {soeurs.length > 0 && <p className="ba-xn">Déjà en {ROLES[l.tier as Role].toLowerCase()} : {soeurs.map(enMots).join(', ')}. Cette ligne s'y ajoute.</p>}

                <div className="ba-xp">
                  {ch('Séries', monte('sets', <Champ className="in" colonne="fiche" label="Séries" inputMode="numeric" placeholder="–" valeur={l.sets ?? ''} onValider={v => patch({ sets: v })} />))}
                  <i>×</i>
                  <div className="ba-ch"><select className="ba-xu" aria-label="Unité des répétitions" value={l.repsUnit === 'sec' ? 'sec' : 'count'} onChange={e => patch({ repsUnit: e.target.value as Principle['repsUnit'] })}><option value="count">Reps</option><option value="sec">Secondes</option></select>
                    {monte('reps', <Champ className="in" colonne="fiche" label="Répétitions" placeholder="–" valeur={l.reps ?? ''} onValider={v => patch({ reps: v })} />)}</div>
                  <div className="ba-ch"><span>kg</span>{monte('weight', <span className="in ba-xk"><Champ colonne="fiche" label="Charge" inputMode="decimal" placeholder="–" valeur={kg(l.weight)} onValider={v => patch({ weight: point(v) })} />{verrou}</span>)}</div>
                  {ch('RPE visé', monte('aimedRPE', <Vise l={l} nom={nom} patch={patch} label="RPE visé" />))}
                  {ch('Repos', <Champ className="in" colonne="fiche" label="Repos" placeholder="libre" valeur={mmss(l.rest) || (l.rest ?? '')} onValider={v => patch({ rest: repos(v) })} />)}
                </div>
                {u === 'rpe' && l.weight && <p className="ba-xn">{l.weightLocked ? `${kg(l.weight)} kg chaque semaine.` : `${kg(l.weight)} kg en S1 seulement, ensuite le RPE guide. Le cadenas garde la charge.`}</p>}
              </section>

              <section className="ba-xo">
                <div className="ba-xd preci">
                  <label className="tout">Variantes<ComboboxMultiple values={l.variant} options={lib.variantes} label="Variantes" placeholder="Aucune" max={MAX_VARIANTES} pastilles onCommit={v => patch({ variant: v })} /></label>
                  <label>Tempo<Combobox value={l.tempo} options={lib.tempos} label="Tempo" placeholder="Libre" onCommit={v => patch({ tempo: v })} /></label>
                  <label>Élastique ou aide<Combobox value={l.assistance} options={lib.assistances} label="Assistance" placeholder="Aucune" onCommit={v => patch({ assistance: v })} /></label>
                  {(l.assistance ?? '').trim() && <div className="tout"><SensElastique resiste={!!l.assistanceResiste} onChange={v => patch({ assistanceResiste: v })} /></div>}
                  <label>Format<select className="in" value={l.format ?? ''} onChange={e => patch({ format: e.target.value })}>{[...new Set(['', ...lib.formats, l.format ?? ''])].map(f => <option key={f} value={f}>{f ? nomEx(f) : 'Libre'}</option>)}</select></label>
                  {l.format && <label>Motif<Champ className="in" label="Motif du format" valeur={l.clusterMode ?? ''} placeholder={l.format === 'CLUSTER' ? '1/1/1' : '120'} onValider={v => patch({ clusterMode: v })} /></label>}
                  {l.format === 'CLUSTER' && <label>Repos entre deux<Champ className="in" label="Repos du cluster" valeur={l.clusterRest ?? ''} placeholder="15s" onValider={v => patch({ clusterRest: v })} /></label>}
                  {natures}
                  <label className="tout">Note pour l'athlète<Zone label="Note pour l'athlète" placeholder="Elle suivra l'exercice chaque semaine" valeur={l.coachNote ?? ''} onValider={v => patch({ coachNote: v })} /></label>
                </div>
                {l.name && pastBlocks.length > 0 && <div className="ba-xpa"><button type="button" className="b p" aria-expanded={passe} onClick={() => setPasse(p => !p)}><Ic n="chro" />Blocs passés</button>
                  {passe && <div className="repris"><MovementHistory movement={l.name} pastBlocks={pastBlocks} /></div>}</div>}
              </section>

              <section className="ba-xg">
                <div className="ba-xh"><h4>Progression</h4><Seg<Unite> label="Ce qui monte" valeur={u} onChoisir={changer} choix={[['kg', 'kg'], ['rpe', 'RPE'], ['reps', 'Reps'], ['sets', 'Séries']]} /></div>
                <div className="ba-x3">
                  <div className={`ba-ch ${saisie.calcule === 'weight' && l[base] ? 'calc' : ''}`}><span>Départ, S1</span><span className="in ba-xk">{borne('weight', 'Départ', l[base])}{u !== 'rpe' && <i>{DIT[u]}</i>}{enKilos && verrou}</span></div>
                  <label className={`ba-ch ${saisie.calcule === 'increment' && l.increment ? 'calc' : ''}`}><span>{tel ? 'Ajout' : 'Ajout par semaine'}</span><span className="in ba-xk ba-xaj">{l.increment && !/^[-+]/.test(l.increment) && <i>+</i>}<Champ colonne="fiche" label="Ajout par semaine" inputMode="decimal" placeholder="–" valeur={kg(l.increment)} onValider={v => taper('increment', point(v))} /></span></label>
                  <div className={`ba-ch ${saisie.calcule === 'objectif' && arrivee ? 'calc' : ''}`}><span>Arrivée, S{pic}</span><span className="in ba-xk">{borne('objectif', 'Arrivée', arrivee)}{u !== 'rpe' && <i>{DIT[u]}</i>}</span></div>
                </div>
                {saisie.mot && <p className="ba-xn">{saisie.mot}</p>}
                {horsDisques(l, disques) && alerte('Aucun de ses petits disques ne permet cet ajout.')}
                {l[base] && debut === null && !enKilos && alerte(`« ${l[base]} » n'est pas un seul nombre : elle ne monte pas.`)}
                {u === 'rpe' && debut !== null && inc !== null && debut + (n - 1) * inc > 10 && alerte('Le RPE plafonne à 10 : les dernières semaines ne montent plus.')}
                {debut !== null && (u === 'rpe' ? debut < 5 : enKilos ? debut < 0 : debut < 1) && alerte(`Le départ passe sous ${u === 'rpe' ? 'RPE 5' : enKilos ? 'zéro' : '1'} : baisse l'ajout ou monte l'arrivée.`)}
                <div className="ba-xh sous"><h5>Semaine par semaine</h5>{regles.length > 0 && enKilos && <button type="button" onClick={() => { poserLesRegles([]); setSemaine(null); }}>Tout retirer</button>}</div>
                <div className="ba-xl">{S
                  ? S.map((s, i) => <SemaineDeFiche key={s.semaine} l={l} s={s} avant={i ? S[i - 1] : null} n={n} pic={pic < n && s.semaine === pic} disques={disques} ecrire={poserLesRegles} ouverte={semaine === s.semaine} ouvrir={() => setSemaine(semaine === s.semaine ? null : s.semaine)} />)
                  : Array.from({ length: n }, (_, i) => <SemaineSimple key={i} l={l} u={u} k={i + 1} v={i && suivantes ? suivantes[i - 1].v : l[base] ?? null} bouge={!!suivantes} />)}</div>
                {!enKilos && <p className="ba-xn">Les règles d'une semaine (séries, % de la semaine d'avant) demandent une progression en kg.</p>}
                {peutViser && <button type="button" className="sw ba-xob" role="switch" aria-checked={vise} disabled={!vise && !visable} onClick={() => { if (neuve) setVoulu(!vise); else patchVif({}, !vise); }}><Ic n="cup" /><span>Objectif du bloc
                  <small>{porte ? `${nom} ${ROLES[l.tier as Role].toLowerCase()}, ${ditObjectif(porte)}` : u === 'rpe' ? 'Un objectif vise une charge, des reps ou des séries, pas un RPE.' : !visable ? 'Remplis les reps et la charge pour le poser.' : `${nom} ${ROLES[l.tier as Role].toLowerCase()}, ${ditObjectif(cible)}, S${pic}`}</small></span><i /></button>}
                {aPart && <p className="ba-xn">Il a été réglé à part : il ne suit plus la ligne. Décoche puis recoche pour le réaligner.</p>}
                {peutViser && rival && <p className="ba-xn">{vise ? 'Il remplace' : 'Il remplacerait'} celui déjà posé, {ditObjectif(rival)} : même rôle et mêmes variantes, un seul objectif.</p>}
              </section>
            </div>

            <footer className="ba-xb">{neuve
              ? <><button type="button" className="b" onClick={onFermer}>Annuler</button><button type="button" className="b o" disabled={!l.name} onClick={() => onAjouter(l, R, vise)}>Ajouter à la trame</button></>
              : <button type="button" className="b o" onClick={onFermer}>Terminé</button>}</footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

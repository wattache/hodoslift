import type { BaseAccessory, IncrementUnit, Principle } from '@/api/types';
import { champDeduit, chargesParSemaine, departPourObjectif, ORDRE_INITIAL, type ChampLie } from '@/lib/objectif-de-base';
import { nombre, progressionSurSemaines } from '@/lib/objectif-depuis-ligne';
import { semaineDuPic, semainesProjetees } from '@/lib/regles-par-semaine';
import { kg, point } from './seance';

/** CE QUI MONTE DE SEMAINE EN SEMAINE dans la trame : la charge, le RPE, les reps ou les
 *  séries. Une projection de ce que brokkr générera, pas la génération : elle part du
 *  prescrit, lui part de ce que l'athlète a fait. */

export type LigneDeTrame = Principle | BaseAccessory;
export type Unite = NonNullable<IncrementUnit>;
export type ChampQuiMonte = 'weight' | 'aimedRPE' | 'reps' | 'sets';

export const uniteDe = (l: Pick<LigneDeTrame, 'incrementUnit'>): Unite => l.incrementUnit || 'kg';
/** Le champ que chaque unité fait monter. */
export const CHAMP: Record<Unite, ChampQuiMonte> = { kg: 'weight', rpe: 'aimedRPE', reps: 'reps', sets: 'sets' };
export const vg = (v: string | number | null | undefined) => String(v ?? '').replace('.', ',');
export const signe = (v: string | number) => `${/^-/.test(String(v)) ? '−' : '+'}${kg(String(v).replace(/^[-+]/, ''))}`;

/** L'échelle du RPE en cinq teintes : au bleu l'échauffement, au rouge le maximum. */
export function teinte(v: string | null | undefined): string {
  if (v === 'FAIL') return 'i5';
  if (v === 'Sub5') return 'i1';
  const n = nombre(v);
  return n === null ? 'sansrpe' : n < 6 ? 'i1' : n < 7.5 ? 'i2' : n < 8.5 ? 'i3' : n < 9.5 ? 'i4' : 'i5';
}

const centieme = (n: number) => Math.round(n * 100) / 100;
/** Une valeur comme brokkr l'écrit : le RPE au demi-point entre 5 et 10, reps et séries entières. */
export const commeEcrite = (u: Unite, v: number) =>
  (u === 'rpe' ? Math.round(Math.min(10, Math.max(5, v)) * 2) / 2 : u === 'kg' ? centieme(v) : Math.max(u === 'sets' ? 1 : 0, Math.trunc(v)));
/** Ce qui se tape tombe sur le pas de son unité. */
const auPas = (u: Unite, v: number) => (u === 'rpe' ? Math.round(v * 2) / 2 : u === 'kg' ? v : Math.round(v));

export type SemaineSuivante = { v: string; regle: boolean; ton: string };

/** Les semaines 2 à `n`, dans l'unité de l'ajout ; `null` quand rien ne monte. */
export function ensuite(l: LigneDeTrame, n: number, disques: readonly number[]): SemaineSuivante[] | null {
  const inc = nombre(l.increment);
  const u = uniteDe(l);
  if (u === 'kg') {
    if (!inc && !('weekRules' in l && l.weekRules?.length)) return null;
    const p = semainesProjetees(l as Principle, n, disques);
    return !p || p.some(s => nombre(s.weight) === null) ? null : p.slice(1).map(s => ({ v: kg(s.weight), regle: !!s.regle, ton: 'kg' }));
  }
  let v = nombre(l[CHAMP[u]]);
  if (!inc || v === null) return null;
  return Array.from({ length: n - 1 }, () => { v = commeEcrite(u, v! + inc); return { v: vg(v), regle: false, ton: u === 'rpe' ? teinte(String(v)) : 'nu' }; });
}

/** La semaine visée : la dernière, ou celle d'avant la première semaine allégée. */
export const picDe = (l: LigneDeTrame, n: number) => (uniteDe(l) === 'kg' && 'weekRules' in l ? semaineDuPic(l, n) : n);

/* ── Départ, ajout, arrivée : deux se tapent, le troisième se calcule ── */

export interface Saisie { ordre: readonly ChampLie[]; tape: string | null; calcule: ChampLie; mot: string }
export const SAISIE_NEUVE: Saisie = { ordre: ORDRE_INITIAL, tape: null, calcule: 'objectif', mot: '' };

/** L'arrivée : ce que le coach a tapé, sinon ce que la ligne atteint au pic. */
export function arriveeDe(l: Principle, n: number, s: Saisie, disques: readonly number[]): string {
  const lue = uniteDe(l) === 'kg'
    ? (chargesParSemaine(l, n) ? progressionSurSemaines(l, n).weightMin : '')
    : ensuite(l, n, disques)?.at(-1)?.v;
  return point(s.tape ?? lue ?? '');
}

export function saisir(l: Principle, n: number, s: Saisie, champ: ChampLie, brut: string, disques: readonly number[]): { saisie: Saisie; patch: Partial<Principle> } {
  const u = uniteDe(l);
  const base = CHAMP[u];
  const pic = picDe(l, n);
  const lu = nombre(brut);
  const v = lu === null ? brut : String(auPas(u, lu));
  const ordre = [...s.ordre.filter(c => c !== champ), champ];
  const valeurs = { weight: point(l[base] ?? ''), increment: point(l.increment ?? ''), objectif: arriveeDe(l, n, s, disques), [champ]: v };
  const d = champDeduit(valeurs, ordre, pic);
  const deduit = d && d.champ !== 'objectif' ? String(auPas(u, nombre(d.valeur)!)) : null;
  const saisie: Saisie = { ordre, mot: '', tape: champ === 'objectif' ? v : d?.champ === 'objectif' ? null : s.tape, calcule: d?.champ ?? s.calcule };
  // Un ajout déduit qui tombe entre deux pas ne s'écrit pas : il s'arrondit, et l'arrivée se relit.
  if (d?.champ === 'increment' && deduit !== null && nombre(d.valeur) !== nombre(deduit)) {
    const arrivee = commeEcrite(u, nombre(valeurs.weight)! + (pic - 1) * nombre(deduit)!);
    Object.assign(saisie, { tape: null, calcule: 'objectif', mot: `De ${vg(valeurs.weight)} à ${vg(valeurs.objectif)} en ${pic} semaines ne tombe pas juste : l'ajout passe à ${vg(deduit)}, l'arrivée à ${vg(arrivee)}.` });
  }
  return { saisie, patch: {
    ...(champ !== 'objectif' ? { [champ === 'weight' ? base : champ]: v } : {}),
    ...(d && deduit !== null ? { [d.champ === 'weight' ? base : 'increment']: deduit } : {}),
  } };
}

/** Une règle déplace le pic : ce que le coach a tapé tient, ce qui est calculé suit. */
export function regler(l: Principle, n: number, s: Saisie, weekRules: NonNullable<Principle['weekRules']>): { saisie: Saisie; patch: Partial<Principle> } {
  const depart = s.calcule === 'weight' && s.tape ? departPourObjectif(s.tape, l.increment, semaineDuPic({ weekRules }, n)) : null;
  return { saisie: s.calcule === 'increment' ? { ...s, tape: null, calcule: 'objectif' } : s, patch: { weekRules, ...(depart !== null ? { weight: depart } : {}) } };
}

/** Ce que chaque unité essayée avait : y revenir le rend, la quitter ne laisse rien derrière. */
export interface MemoireDUnites { reglages: Partial<Record<Unite, Partial<Principle>>>; avant: Partial<Record<Unite, string | null | undefined>> }
export function changerDUnite(l: Principle, vers: Unite, m: MemoireDUnites): { memoire: MemoireDUnites; patch: Partial<Principle> } {
  const u = uniteDe(l);
  const base = CHAMP[u];
  return {
    memoire: { reglages: { ...m.reglages, [u]: { [base]: l[base], increment: l.increment ?? '', weekRules: l.weekRules ?? [] } }, avant: { ...m.avant, [vers]: l[CHAMP[vers]] } },
    patch: { incrementUnit: vers, increment: '', weekRules: [], ...(u in m.avant ? { [base]: m.avant[u] } : {}), ...m.reglages[vers] },
  };
}

import type { BaseAccessory, BlockObjective, Principle } from '@/api/types';
import { semaineDuPic, seriesALaSemaine } from '@/lib/regles-par-semaine';

/** UNE LIGNE DE BASE DEVIENT UN OBJECTIF PRÉ-REMPLI (FRE-252) — tout ce que la
 *  ligne prescrit et qu'un objectif sait porter : mouvement, variantes, format
 *  ET ses options, tempo, séries, reps, charge, assistance — et ce que l'incrément de
 *  la ligne vise au bout des semaines du bloc (`progressionSurSemaines`).
 *
 *  Les variantes d'une ligne sont une LISTE, celle d'un objectif une chaîne :
 *  elles se joignent en « CHEST + DS ». La charge projetée devient le bas de la
 *  fourchette, le coach pose le haut s'il en veut une. */
/** Un bloc dure le plus souvent quatre semaines : la projection par défaut. */
export const SEMAINES_PAR_DEFAUT = 4;

export const nombre = (v: string | null | undefined): number | null => {
  const brut = (v ?? '').trim().replace(',', '.');
  return brut !== '' && /^-?\d+(\.\d+)?$/.test(brut) ? Number(brut) : null;
};

/** La valeur que l'incrément de la ligne atteint en DERNIÈRE semaine sur
 *  `semaines` : la semaine 1 porte le départ, d'où `semaines − 1` incréments
 *  (0 · 2,5 · 5 · 7,5 sur quatre semaines). En kilos, la semaine visée est le
 *  PIC (FRE-272) : une semaine allégée en fin de bloc n'est pas l'objectif. La charge en kg (borne basse de
 *  l'objectif), les reps ou les séries. Rien quand la
 *  ligne n'a pas d'incrément, que la valeur de départ n'est pas un nombre, ou que
 *  l'incrément porte sur le RPE — qu'un objectif ne porte pas. La virgule du
 *  coach (au départ ou à l'incrément) est gardée. */
export function progressionSurSemaines(l: Principle | BaseAccessory, semaines: number): Partial<BlockObjective> {
  const inc = nombre(l.increment);
  if (inc === null || !inc) return {};
  const unite = (l.incrementUnit ?? '') || 'kg';
  const [champ, depart] = unite === 'kg' ? ['weightMin', l.weight] as const
    : unite === 'reps' ? ['reps', l.reps] as const
    : unite === 'sets' ? ['sets', l.sets] as const : [null, null] as const;
  const n = champ ? nombre(depart) : null;
  if (!champ || n === null) return {};
  const visee = unite === 'kg' && 'weekRules' in l ? semaineDuPic(l, semaines) : semaines;
  const valeur = String(Math.round((n + (visee - 1) * inc) * 100) / 100);
  const virgule = (depart ?? '').includes(',') || (l.increment ?? '').includes(',');
  return { [champ]: virgule ? valeur.replace('.', ',') : valeur };
}

export function objectifDepuisLaLigne(
  l: Principle | BaseAccessory, source: 'principe' | 'renfo', semaines = SEMAINES_PAR_DEFAUT,
): BlockObjective {
  const texte = (v: string | null | undefined) => (v ?? '').trim();
  return {
    id: '',
    exercise: texte(l.name),
    variant: (l.variant ?? []).map(v => v.trim()).filter(Boolean).join(' + '),
    format: texte(l.format),
    clusterMode: texte(l.clusterMode),
    clusterRest: texte(l.clusterRest),
    tempo: texte(l.tempo),
    // Les séries du PIC quand une règle les change (FRE-272) : 3×3 à 110, pas 2×3.
    sets: texte('weekRules' in l ? seriesALaSemaine(l, semaineDuPic(l, semaines)) : l.sets),
    reps: texte(l.reps),
    weightMin: texte(l.weight),
    weightMax: '',
    assistance: texte(l.assistance),
    atteintLe: null,
    // LE LIEN À LA LIGNE (FRE-254) : l'avancement se lit sur les lignes de
    // semaine de même identité, tier compris pour un principe.
    source,
    tier: source === 'principe' ? ((l as Principle).tier ?? null) : null,
    // La charge, les reps ou les séries visées au bout des semaines du bloc.
    ...progressionSurSemaines(l, semaines),
  };
}

const cle = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
const variantes = (v: string | null | undefined) =>
  (v ?? '').split('+').map(cle).filter(Boolean).sort().join('+');

/** Deux objectifs tiennent-ils à la MÊME ligne de BASE (FRE-255) ? Source, tier,
 *  mouvement, variantes, format, tempo — la clé que brokkr garde (`cle_du_lien`)
 *  et qui lui fait refuser le second. Ici pour ROUVRIR l'existant au lieu d'en
 *  poser un doublon. Un objectif non lié ne tient à aucune ligne. */
export function memeLien(a: BlockObjective, b: BlockObjective): boolean {
  if (!a.source || a.source !== b.source) return false;
  return (a.source !== 'principe' || (a.tier ?? null) === (b.tier ?? null))
    && cle(a.exercise) === cle(b.exercise) && variantes(a.variant) === variantes(b.variant)
    && cle(a.format) === cle(b.format) && cle(a.tempo) === cle(b.tempo);
}

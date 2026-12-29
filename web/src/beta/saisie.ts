import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ExerciseEditing } from '@/api/types';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { seriesDeLaLigne } from '@/lib/par-serie';
import type { Editeur } from './entete';
import { point, series, type SerieLue } from './seance';

/* Ce que l'athlète écrit, le même sur ordinateur et au téléphone : seul le dessin change. */

const CLE_SAISIE = 'hodos-beta-saisie';
/** Un RPE pour tout l'exercice, ou un par série : le dernier choix fait sur cet appareil ;
 *  à défaut l'exercice entier, la façon de noter la plus courante. */
const enEntier = () => localStorage.getItem(CLE_SAISIE) !== 'serie';
const detaille = (x: ExerciseEditing) => [x.feltRPEBySet, x.repsDoneBySet, x.weightDoneBySet].some(d => d.some(v => (v ?? '').trim()));

/** Seul un nombre passe de la virgule au point : « PDC » et « 8+2 » s'écrivent tels quels. */
export const ecrit = (v: string) => (/^\d+,\d+$/.test(v.trim()) ? point(v) : v.trim());
/** « 82,5 kg », mais « PDC » : l'unité ne suit qu'un nombre. */
export const enKilos = (c: string) => !c || /\d$/.test(c);
export const avecKg = (c: string) => (enKilos(c) ? `${c} kg` : c);

const txt = (v: string | null | undefined) => (v ?? '').trim();
const ouverte = (detail: string[]) => detail.some(c => txt(c));

/** Une série à venir part de la charge d'avant : ce qu'on vient de soulever vaut mieux que le prévu. */
export const chargeDe = (S: SerieLue[], i: number): string => (S[i].faite || S[i].kgEcrit || i === 0 ? S[i].kg : chargeDe(S, i - 1));

/** Écrit UNE case d'une série : son ressenti, ses répétitions ou sa charge.
 *
 *  ⚠️ UNE LISTE PAR SÉRIE NE NAÎT PAS TROUÉE. Dès qu'elle existe, brokkr ne lit plus la valeur de la
 *  ligne (FRE-156) : une série notée sans valeur à son rang sort du tonnage et des records, alors
 *  que l'écran y montre le prévu. En l'ouvrant, on y écrit donc d'abord ce qui se lisait sur les
 *  autres séries : la valeur dite pour tout l'exercice, sinon le prévu des séries déjà notées. */
function ecrireCase(editor: Editeur, si: number, ei: number, x: ExerciseEditing, champ: 'rpe' | 'reps' | 'weight', rang: number, v: string) {
  const [detail, seul, prevu] = champ === 'rpe' ? [x.feltRPEBySet, x.feltRPE, '']
    : champ === 'reps' ? [x.repsDoneBySet, x.repsDone, x.reps] : [x.weightDoneBySet, x.weightDone, x.weight];
  const poser = (i: number, val: string) => (champ === 'rpe' ? editor.updateExerciseSetRPE(si, ei, i + 1, val) : editor.updateExerciseSetValue(si, ei, i + 1, champ, val));
  const lu = txt(seul) || txt(prevu);
  if (lu && !ouverte(detail)) series(x).forEach((d, i) => { if (i !== rang && (d.faite || txt(seul))) poser(i, lu); });
  poser(rang, v);
}

/** Le ressenti d'une série, et avec lui la charge et les répétitions qu'on y lisait : celles qui
 *  diffèrent de la ligne, et celles qui manquent à son rang dans une liste déjà ouverte. */
export function ecrireSerie(editor: Editeur, si: number, ei: number, x: ExerciseEditing, rang: number, rpe: string) {
  const S = series(x);
  const lue = S[rang];
  if (rpe !== lue.rpe) ecrireCase(editor, si, ei, x, 'rpe', rang, rpe);
  if (lue.faite) return;
  const charge = chargeDe(S, rang);
  if (charge !== lue.kg || (ouverte(x.weightDoneBySet) && !lue.kgEcrit)) ecrireCase(editor, si, ei, x, 'weight', rang, ecrit(charge));
  if (ouverte(x.repsDoneBySet) && !lue.repsEcrites) ecrireCase(editor, si, ei, x, 'reps', rang, ecrit(lue.reps));
}

/** Une charge ou des répétitions changées s'écrivent aussitôt, série notée ou non : rien n'attend
 *  dans l'écran, qu'un rechargement emporterait. Vidée, la case relit le prévu. */
export function corrigerSerie(editor: Editeur, si: number, ei: number, x: ExerciseEditing, champ: 'reps' | 'weight', rang: number, v: string) {
  const S = series(x);
  const [ecrite, lue, prevu] = champ === 'weight' ? [S[rang].kgEcrit, chargeDe(S, rang), x.weight] : [S[rang].repsEcrites, S[rang].reps, x.reps];
  if (v === lue || (!v && !ecrite)) return;
  ecrireCase(editor, si, ei, x, champ, rang, ecrit(v) || (S[rang].faite ? txt(prevu) : ''));
}

export function useSaisie({ x, si, ei, editor, moi, rester }: {
  x: ExerciseEditing; si: number; ei: number; editor: Editeur; moi: boolean; rester: (rang: number | null) => void;
}) {
  const S = series(x);
  const { t } = useTranslation();
  const confirmer = useConfirm();
  // Une ligne détaillée se lit série par série : le RPE unique n'y revient qu'une fois le détail effacé.
  const [voulu, setVoulu] = useState(() => !detaille(x) && (S.length === 1 || enEntier()));
  const entier = voulu && !detaille(x);
  const choisir = async (v: boolean) => {
    if (v === entier) return;
    if (v && detaille(x)) {
      if (!await confirmer({ title: t('session.effacerLesSeries'), description: t('session.effacerLesSeries_detail'), confirmLabel: t('session.effacer') })) return;
      editor.effacerLeDetailParSerie(si, ei);
      rester(null);
    }
    setVoulu(v); localStorage.setItem(CLE_SAISIE, v ? 'exercice' : 'serie');
  };
  /** La série à recopier depuis ce rang : elle-même si elle est notée, sinon celle d'avant. Une série
   *  déjà notée est un fait : la copie ne remplit que les cases vides. */
  const aCopier = (rang: number): { nom: string; copier: () => void } | null => {
    const source = S[rang]?.faite ? rang : rang - 1;
    if (!moi || entier || !S[source]?.faite || S.slice(source + 1).every(d => d.faite)) return null;
    return {
      nom: t('session.copierSurLesSuivantes', { n: source + 1 }),
      copier: () => {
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
      },
    };
  };
  return { S, entier, choisir, aCopier };
}

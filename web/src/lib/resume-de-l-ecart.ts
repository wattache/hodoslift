import type { TFunction } from 'i18next';

import type { Week, WeekDiff } from '@/api/types';
import { formatRestWithActual } from '@/components/training/format';
import { afficherVariantes } from '@/lib/variantes';

/** LE RÉSUMÉ QU'ON VALIDE AVANT D'ÉCRIRE — une ligne par changement, comme le
 *  plan d'un `terraform apply`.
 *
 *  ⚠️ IL NE CALCULE RIEN : chaque ligne vient de l'écart que brokkr a rendu
 *  (`week-diff`), avec l'appariement qui sert aussi à l'écriture. Ce fichier ne
 *  fait que le mettre en phrases, dans la langue de l'écran.
 *
 *  ⚠️ PAS DE LIGNE POUR CE QUI NE CHANGE PAS. Un résumé qui liste tout ne se lit
 *  plus : le coach valide ce qui bouge. */

type Marque = WeekDiff['sessions'][number]['lines'][number];

/** Le nom qu'un coach donne à chaque champ. Plusieurs champs techniques disent
 *  la même chose à l'écran (`groupId` et `groupKind` : « son groupe a changé »). */
export function nomsDesChamps(t: TFunction): Record<string, string> {
  return {
    sets: t('base.ecart.champ.series'), reps: t('base.ecart.champ.reps'), repsUnit: t('base.ecart.champ.reps'),
    weight: t('base.ecart.champ.charge'), tempo: t('base.ecart.champ.tempo'), rest: t('base.ecart.champ.repos'),
    aimedRPE: t('base.ecart.champ.rpe'), coachNote: t('base.ecart.champ.note'),
    variant: t('base.ecart.champ.variantes'), format: t('base.ecart.champ.format'),
    clusterMode: t('base.ecart.champ.format'), clusterRest: t('base.ecart.champ.format'),
    assistance: t('base.ecart.champ.assistance'), assistanceResiste: t('base.ecart.champ.assistance'),
    increment: t('base.ecart.champ.increment'), incrementUnit: t('base.ecart.champ.increment'),
    weightLocked: t('base.ecart.champ.charge'), kind: t('base.ecart.champ.nature'),
    tier: t('base.ecart.champ.tier'), groupId: t('base.ecart.champ.groupe'),
    groupKind: t('base.ecart.champ.groupe'), unbroken: t('base.ecart.champ.groupe'),
  };
}

const nomDeLigne = (ligne: { name?: string | null; variant?: string[] | null }) => {
  const variantes = afficherVariantes(ligne.variant ?? []);
  return variantes ? `${ligne.name ?? ''} · ${variantes}` : `${ligne.name ?? ''}`;
};

/** « repos 2'30 → 1'30 », « reps 10/12 → 8 » ; un groupe qui change n'a pas de valeur à montrer. */
function champsModifies(marque: Marque, t: TFunction): string {
  const noms = nomsDesChamps(t);
  const dits = new Map<string, string>();
  for (const c of marque.changes) {
    const nom = noms[c.field] ?? c.field;
    if (dits.has(nom)) continue;
    const valeur = (v: string | null | undefined) => {
      if (v === null || v === undefined) return t('base.resume.rien');
      return c.field === 'rest' ? (formatRestWithActual(v) || v) : v;
    };
    dits.set(nom, nom === noms.groupId ? nom : `${nom} ${valeur(c.before)} → ${valeur(c.after)}`);
  }
  return [...dits.values()].join(', ');
}

export function resumeDeLEcart(week: Week, diff: WeekDiff, t: TFunction): string[] {
  const lignes: string[] = [];
  diff.sessions.forEach((seance, i) => {
    const voulue = week.sessions[i];
    if (!voulue) return;
    if (seance.added) lignes.push(t('base.resume.seanceAjoutee', { seance: voulue.name }));
    seance.lines.forEach((marque, j) => {
      const ligne = nomDeLigne(voulue.exercises[j] ?? {});
      const champs = champsModifies(marque, t);
      if (marque.added) {
        lignes.push(t('base.resume.ligneAjoutee', { seance: voulue.name, ligne }));
      } else if (marque.movedFrom) {
        const deplacee = t('base.resume.ligneDeplacee', { ligne, de: marque.movedFrom, vers: voulue.name });
        lignes.push(champs ? `${deplacee} · ${champs}` : deplacee);
      } else if (champs) {
        lignes.push(t('base.resume.ligneModifiee', { seance: voulue.name, ligne, champs }));
      }
    });
    seance.removed.forEach(retiree =>
      lignes.push(t('base.resume.ligneRetiree', { seance: voulue.name, ligne: nomDeLigne(retiree.line) })));
  });
  // Une séance qui disparaît dit chacune de ses lignes : c'est ce que le coach perd.
  diff.removedSessions.forEach(seance => {
    lignes.push(t('base.resume.seanceRetiree', { seance: seance.name }));
    seance.removed.forEach(retiree =>
      lignes.push(t('base.resume.ligneRetiree', { seance: seance.name, ligne: nomDeLigne(retiree.line) })));
  });
  // Des lignes interverties sans autre retouche : l'écart existe, sans ligne à nommer.
  if (lignes.length === 0 && diff.changed) lignes.push(t('base.resume.ordreSeul'));
  return lignes;
}

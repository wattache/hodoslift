import type { ExerciseEditing } from '@/api/types';

/** Charge saisie en texte libre → nombre. Les coachs écrivent « 47,5 » aussi
 *  souvent que « 47.5 ». Retourne 0 si ce n'est pas une charge exploitable.
 *
 *  ⚠️ ACCEPTE `null` DEPUIS FRE-137 : le serveur ne déguise plus une absence en
 *  chaîne vide, et cette fonction la traitait déjà (`value || ''`). C'est la
 *  signature qui mentait, pas le corps. */
/** La charge SAISIE, ou `null` si le champ est vide.
 *
 *  ⚠️ `0` N'EST PAS « PAS DE CHARGE » : un chin up « 0 kg », c'est au poids du
 *  corps, prescrit comme tel. `parseWeight` rend `0` pour les deux — juste pour
 *  un tonnage, faux pour un affichage, qui montrait un tiret à la place du 0. */
export function chargeSaisie(value: string | null | undefined): number | null {
  const brut = (value ?? '').trim();
  if (!brut) return null;
  const n = parseFloat(brut.replace(',', '.'));
  return isNaN(n) || n < 0 ? null : n;
}

export function parseWeight(value: string | null | undefined): number {
  const n = parseFloat((value || '').replace(',', '.'));
  return isNaN(n) || n <= 0 ? 0 : n;
}

/** Charge qui fait foi pour tout ce qui relève du RÉALISÉ — tonnage, records,
 *  courbes de progression.
 *
 *  Le réel s'il a été saisi, sinon le prescrit. Le repli n'est pas une
 *  approximation : sans saisie, la séance est réputée faite comme prévue, et
 *  c'est aussi ce qui garde exploitable tout l'historique antérieur à
 *  `weightDone`.
 *
 *  ⚠️ À ne PAS utiliser pour les vues de PRÉVISION (BASE, génération de la
 *  semaine suivante, incréments) : elles raisonnent sur la consigne, et
 *  s'appuyer sur le réel y ferait dériver la programmation toute seule. */
export function effectiveWeight(ex: Pick<ExerciseEditing, 'weight' | 'weightDone'>): number {
  return parseWeight(ex.weightDone) || parseWeight(ex.weight);
}

/** Même règle, forme TEXTE — pour l'affichage, qui doit rendre la saisie telle
 *  qu'elle a été écrite (« 47,5 » reste « 47,5 »). Deux fonctions, une seule
 *  règle : dupliquer le repli ailleurs, c'est prendre le risque qu'il diverge. */
export function effectiveWeightText(ex: Pick<ExerciseEditing, 'weight' | 'weightDone'>): string {
  return parseWeight(ex.weightDone) > 0 ? ex.weightDone!.trim() : (ex.weight ?? '');
}

/** Affichage « prescrit → réel », sur le modèle de `formatReps` (répétitions)
 *  et `formatRestWithActual` (repos) : la consigne reste visible, l'écart se
 *  lit d'un coup d'œil. Rien n'est ajouté quand le réel est absent ou
 *  identique. */
export function formatWeightWithActual(weight: string | null | undefined, weightDone?: string | null): string {
  const prescribed = parseWeight(weight);
  const done = parseWeight(weightDone);
  if (!prescribed && !done) return '';
  if (!done || done === prescribed) return `${weight} kg`;
  if (!prescribed) return `${weightDone} kg`;
  return `${weight} kg → ${weightDone} kg`;
}


/** CE QU'ON AFFICHE dans la colonne « charge » : la charge, l'élastique, ou les
 *  deux — et jamais rien qui soit vide.
 *
 *  ⚠️ UNE SEULE FONCTION POUR LES DEUX VUES, et c'est tout l'objet : l'Aperçu et
 *  le Détail l'ont calculé chacun de leur côté et ont divergé. Une charge `'0'`
 *  est une chaîne non vide mais ne s'affiche pas : à côté d'une bande, seule la
 *  bande se lit.
 *
 *  Les DEUX quand les deux existent : un lesté avec bande est une prescription
 *  réelle, pas une saisie douteuse — en choisir une seule perdrait de
 *  l'information.
 *
 *  L'élastique sort À PART, avec son sens (FRE-266) : la vue l'écrit avec une
 *  étiquette « aide » / « résiste ». Un signe seul ne se lisait pas. */
export function chargeEtAssistance(
  ex: Pick<ExerciseEditing, 'weight' | 'weightDone' | 'assistance'> & { assistanceResiste?: boolean | null },
): { charge: string; elastique: { bande: string; resiste: boolean } | null } {
  const bande = (ex.assistance ?? '').trim();
  const charge = formatWeightWithActual(ex.weight, ex.weightDone);
  if (bande) return { charge, elastique: { bande, resiste: !!ex.assistanceResiste } };
  // « 0 kg » se lit, SAUF à côté d'une bande : avec elle, le 0 ne dit rien de
  // plus que la bande elle-même.
  const zero = chargeSaisie(ex.weight) === 0 && !parseWeight(ex.weightDone) ? '0 kg' : '';
  return { charge: charge || zero, elastique: null };
}

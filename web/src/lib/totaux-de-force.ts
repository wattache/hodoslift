import type { OneRepMax } from "@/api/types";
import { MOVEMENT_TO_ORM, PLACE_DISPUTEE, PRINCIPAL_MOVEMENTS, SOCLE_SBD, SOCLE_STREET, type PrincipalMovement } from "@/lib/constants";

/** Les pourcentages de la table des charges. */
export const PCTS = [100, 95, 90, 85, 80, 75, 70, 65, 60, 55];

export const round05 = (n: number) => Math.round(n * 2) / 2;

/** ⚠️ DES CONSTANTES DE MODULE : `useLocalStorageState` relit le stockage quand
 *  `initial` ou `validate` changent, un littéral recréé à chaque rendu bouclerait. */
export const TOUS: PrincipalMovement[] = [...PRINCIPAL_MOVEMENTS];

/** Le total libre se compose PAR ATHLÈTE : « je ne compte pas le chin-up » porte sur un seul. */
export const cleDeSelection = (athleteId: string | null | undefined) => `eitri-rm-selection:${athleteId ?? "none"}`;

/** Rejette une sélection périmée : un mouvement qui n'existe plus, ou une liste vide. */
export function selectionValide(v: unknown): v is PrincipalMovement[] {
  return Array.isArray(v) && v.length > 0
    && v.every(m => (PRINCIPAL_MOVEMENTS as readonly string[]).includes(m));
}

export type TotalNomme = {
  cle: string; places: readonly PrincipalMovement[]; valeur: number;
  manquants: PrincipalMovement[]; officiel: boolean;
};

/** LES TOTAUX NOMMÉS (FRE-147) : deux de street, un de SBD.
 *
 *  ⚠️ UN 1RM MANQUANT NE VAUT PAS ZÉRO : un total amputé se lirait comme un total.
 *  On rend ce qui manque.
 *
 *  ⚠️ LES PLACES SONT PASSÉES, PAS DÉDUITES : compléter avec « tous les autres »
 *  glisserait le bench et le deadlift dans le total de street.
 *
 *  L'officiel est le plus grand des deux totaux de STREET, s'il est complet
 *  (`max(PU, CU)` au barème). Le SBD n'y concourt pas : c'est une autre question. */
export function totauxNommes(oneRM: OneRepMax): TotalNomme[] {
  const de = (cle: string, places: readonly PrincipalMovement[]): TotalNomme => ({
    cle, places, officiel: false,
    valeur: places.reduce((t, m) => t + (oneRM[MOVEMENT_TO_ORM[m]] ?? 0), 0),
    manquants: places.filter(m => !(oneRM[MOVEMENT_TO_ORM[m]] ?? 0)),
  });
  const street = PLACE_DISPUTEE.map(d => de(d, [...SOCLE_STREET, d]));
  const premier = street.filter(t => !t.manquants.length)
    .reduce<TotalNomme | null>((a, b) => (a && a.valeur >= b.valeur ? a : b), null);
  return [...street.map(t => ({ ...t, officiel: t === premier })), de("SBD", SOCLE_SBD)];
}

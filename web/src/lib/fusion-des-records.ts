import type { RecordDeForce } from "@/api/types";
import type { PrincipalMovement } from "@/lib/constants";
import type { CompetitionPR } from "@/lib/selectors";

/** Les nombres de reps où un record existe. */
export const REPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type ManualPR = { weight: number; reps: number; movement: PrincipalMovement };

export type MergedPR =
  | (RecordDeForce & { source: "training" })
  | (CompetitionPR & { source: "competition" })
  | (ManualPR & { source: "manual" });

const SOURCE_RANK: Record<MergedPR["source"], number> = { competition: 0, training: 1, manual: 2 };

/** Le record d'un mouvement à un nombre de reps : le plus lourd de l'entraînement,
 *  de la compétition (un single) et de la saisie du coach. À charge égale, la
 *  compétition passe devant, la saisie derrière. */
export function fusionDesRecords(
  records: readonly RecordDeForce[],
  competitionPRs: Partial<Record<PrincipalMovement, CompetitionPR>>,
  manualPRs?: Record<string, Record<number, number>>,
): (movement: PrincipalMovement, reps: number) => MergedPR | null {
  // Indexé une fois, par (mouvement, reps) : la grille interroge chaque case.
  const parCase = new Map(records.map(r => [`${r.movement}/${r.reps}`, r]));
  return (movement, reps) => {
    const candidats: MergedPR[] = [];
    const entraine = parCase.get(`${movement}/${reps}`);
    if (entraine) candidats.push({ ...entraine, source: "training" });
    const dispute = reps === 1 ? competitionPRs[movement] : undefined;
    if (dispute) candidats.push({ ...dispute, source: "competition" });
    const saisi = manualPRs?.[movement]?.[reps];
    if (typeof saisi === "number" && saisi > 0) candidats.push({ weight: saisi, reps, movement, source: "manual" });
    candidats.sort((a, b) => b.weight - a.weight || SOURCE_RANK[a.source] - SOURCE_RANK[b.source]);
    return candidats[0] ?? null;
  };
}

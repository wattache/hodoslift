import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ExerciseEditing } from "@/api/types";
import { LignesEnApercu } from "./week-overview";

/** CE QUE L'AUTRE A PROGRAMMÉ DANS LA SÉANCE — replié, et en lecture.
 *
 *  Le coach voit le bloc du kiné, le kiné la séance du coach : chacun en a
 *  besoin pour décider (charger une épaule la veille d'un squat), aucun n'y
 *  écrit. D'où l'Aperçu et non le tableau d'édition : brokkr refuse ces lignes
 *  à ce visiteur (`nature_reservee`), l'écran n'y offre donc aucun champ.
 *
 *  ⚠️ REPLIÉ D'OFFICE : c'est le travail de l'autre, pas le sien. `<details>`
 *  natif — le navigateur porte l'ouverture, le clavier et l'annonce. */
export function LignesDeLAutre({ exercises, auteur }: {
  exercises: ExerciseEditing[];
  /** À qui sont ces lignes : c'est ce que dit le titre. */
  auteur: "kine" | "coach";
}) {
  const { t } = useTranslation();
  if (exercises.length === 0) return null;
  return (
    <details data-lignes-de-l-autre={auteur} className="group/autre rounded-md border border-border/60 bg-background/30">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 transition-transform group-open/autre:rotate-90" />
        <span className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-gold/80">
          {t(auteur === "kine" ? "week.blocDuKine" : "week.seanceDuCoach")}
        </span>
        <span className="font-mono text-[11px]">{exercises.length} {t("session.exos")}</span>
        <span className="ml-auto text-[11px] text-muted-foreground/70">{t("week.enLecture")}</span>
      </summary>
      <div className="px-3 pb-2">
        <LignesEnApercu exercises={exercises} />
      </div>
    </details>
  );
}

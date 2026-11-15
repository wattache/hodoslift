import { useTranslation } from "react-i18next";

/** Une bande et son sens : « RB30 » dans la couleur de la charge, puis
 *  « AIDE » ou « RÉSISTE » en lettrage condensé — l'étiquette de la ligne, comme
 *  « REPS ». Le mot porte le sens ; un signe − / + ne se lisait pas. */
export function EtiquetteElastique({ bande, resiste }: { bande: string; resiste: boolean }) {
  const { t } = useTranslation();
  return (
    <span data-elastique={resiste ? "resiste" : "aide"} className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span>{bande}</span>
      <span className="font-display text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
        {t(resiste ? "session.elastiqueResiste" : "session.elastiqueAide")}
      </span>
    </span>
  );
}

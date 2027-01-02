import { useTranslation } from "react-i18next";
import type { ExerciseEditing, WeekEditing } from "@/api/types";
import { badgeKind } from "@/lib/exercise-kind";
import { chaineSansLacher, estChronometre, leReposSeSaisit, libelleGroupe, natureDe } from "@/lib/groupe";
import { rpeDotColor } from "@/lib/rpe";
import { afficherVariantes } from "@/lib/variantes";
import { chargeEtAssistance } from "@/lib/weight";
import { EtiquetteElastique } from "./etiquette-elastique";
import { champsDuGroupe, formatBadgeSuffix, formatReps, formatRestWithActual, formatSeriesFaites } from "./format";

/** L'APERÇU, LES JOURS CÔTE À CÔTE : la semaine d'un seul regard, une colonne par séance.
 *
 *  La même information que `WeekOverview`, repliée sur deux lignes par exercice.
 *  Ce qui est vide ne s'écrit pas : un « — » par case ferait plus de tirets que
 *  de chiffres dans une colonne de 240 px. */
export function WeekColumns({ week }: { week: WeekEditing }) {
  const { t } = useTranslation();
  const nom = week.name || t('week.semaineN', { n: week.weekNumber });
  return (
    // ⚠️ LE MÊME `aria-label` QUE LA LISTE : c'est l'ancre « l'aperçu est là » des specs.
    <article aria-label={t('week.apercuDe', { nom })}>
      <header className="mb-5 border-b-2 border-gold pb-2">
        <h3 className="font-display text-2xl font-bold uppercase leading-none tracking-[0.05em]">{nom}</h3>
      </header>
      {/* Au-delà de ce qui tient à 240 px par jour, la rangée défile de côté —
          au clavier aussi, d'où le `tabIndex`. */}
      <div role="group" tabIndex={0} aria-label={t('week.joursCoteACote')}
           className="grid snap-x auto-cols-[minmax(240px,1fr)] grid-flow-col overflow-x-auto">
        {(week.sessions ?? []).map((seance, i) => (
          <section key={seance.id || i} className="min-w-0 snap-start border-l border-border px-4 first:border-l-0 first:pl-0 last:pr-0">
            <div className="flex items-baseline justify-between gap-2 pb-2.5">
              <h4 className="truncate font-display text-lg font-bold uppercase leading-none tracking-[0.08em] text-gold">{seance.name}</h4>
              <span className="shrink-0 text-[13px] text-muted-foreground">{seance.exercises.length} {t("session.exos")}</span>
            </div>
            <ol>
              {parGroupe(seance.exercises).map(({ debut, taille }) => taille > 1
                ? <Groupe key={debut} exercises={seance.exercises} debut={debut} taille={taille} />
                : <Ligne key={debut} exercise={seance.exercises[debut]} />)}
            </ol>
          </section>
        ))}
      </div>
    </article>
  );
}

/** Les suites de lignes qui partagent un `groupId` : où chacune commence, et combien elle en tient. */
function parGroupe(exercises: ExerciseEditing[]): { debut: number; taille: number }[] {
  const suites: { debut: number; taille: number }[] = [];
  exercises.forEach((ex, i) => {
    const groupe = suites.at(-1);
    if (groupe && ex.groupId && ex.groupId === exercises[i - 1].groupId) groupe.taille += 1;
    else suites.push({ debut: i, taille: 1 });
  });
  return suites;
}

function Groupe({ exercises, debut, taille }: { exercises: ExerciseEditing[]; debut: number; taille: number }) {
  const { t } = useTranslation();
  const premier = exercises[debut];
  const nature = natureDe(premier);
  const repos = leReposSeSaisit(nature) ? formatRestWithActual(premier.rest, premier.restActual) : "";
  return (
    <li className="my-1.5 rounded-[10px] bg-card px-2.5 pb-0.5 pt-2">
      <div className="flex flex-wrap items-baseline gap-x-2 text-[12.5px] text-muted-foreground">
        {/* EMOM et AMRAP sont des sigles : ils gardent leurs capitales. */}
        {estChronometre(nature)
          ? <span className="font-medium text-metric">{libelleGroupe(taille, nature)}</span>
          : <span className="font-medium text-gold">{casseDePhrase(libelleGroupe(taille, nature))}</span>}
        {champsDuGroupe(nature, taille, premier, repos).map((c) => (
          <span key={c.libelle}>{c.valeur} {c.libelle.toLocaleLowerCase()}</span>
        ))}
        {nature === "amrap" && (
          <span>{premier.toursRealises !== null ? t("session.nTours", { n: premier.toursRealises }) : t("session.maxDeTours")}</span>
        )}
      </div>
      <ol>
        {exercises.slice(debut, debut + taille).map((ex, i) => {
          const chaine = chaineSansLacher(exercises, debut + i);
          return <Ligne key={i} exercise={ex} dansUnGroupe
                        descente={nature === "dropset" && i > 0}
                        sansLacher={chaine?.debut ? chaine.mouvements : undefined} />;
        })}
      </ol>
    </li>
  );
}

function Ligne({ exercise: ex, dansUnGroupe = false, descente = false, sansLacher }: {
  exercise: ExerciseEditing;
  /** Séries et repos décrivent le TOUR : l'en-tête du groupe les dit, pas ses lignes. */
  dansUnGroupe?: boolean;
  /** Une descente de dropset : le même exercice, qui ne se répète pas. */
  descente?: boolean;
  /** Le nombre de mouvements enchaînés sans lâcher, sur le premier de la chaîne. */
  sansLacher?: number;
}) {
  const { t } = useTranslation();
  const { charge, elastique } = chargeEtAssistance(ex);
  const variantes = afficherVariantes(ex.variant);
  const reps = formatReps(ex.reps, ex.repsUnit, ex.repsDone);
  const repos = dansUnGroupe ? "" : formatRestWithActual(ex.rest, ex.restActual);
  return (
    <li className="py-2 leading-snug [&+&]:border-t [&+&]:border-border/60">
      {sansLacher && <div className="text-[12.5px] font-medium text-gold">{t("session.sansLacherMouvements", { n: sansLacher })}</div>}
      <div className="break-words text-[15px]">
        {descente
          ? <span className="text-muted-foreground" title={t('session.memeExerciceQueLaDescente')}>↑</span>
          : <span className="font-medium">{casseDePhrase(ex.name) || "—"}</span>}
        {/* Espace insécable après le « · » : il passe à la ligne AVEC la variante. */}
        {variantes && <span className="text-muted-foreground"> ·{'\u00a0'}{casseDePhrase(variantes)}</span>}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 font-mono text-sm font-medium tabular-nums">
        <span>{dansUnGroupe ? reps : `${formatSeriesFaites(ex)} × ${reps}`}</span>
        {charge && <span className="text-gold">{charge}</span>}
        {elastique && <span className="text-gold"><EtiquetteElastique {...elastique} /></span>}
        <span className="ml-auto flex flex-wrap items-baseline justify-end gap-x-2 text-[12.5px] text-muted-foreground">
          {ex.kind && ex.kind !== "training" && <span className="font-sans text-xs text-gold">{casseDePhrase(badgeKind(ex.kind, t))}</span>}
          {ex.format && <span>{ex.format}{formatBadgeSuffix(ex)}</span>}
          {ex.tempo && <span>{ex.tempo}</span>}
          {repos && <span>{repos}</span>}
          {ex.aimedRPE && <span className="font-sans" style={{ color: rpeDotColor(ex.aimedRPE) }}>RPE {ex.aimedRPE}</span>}
        </span>
      </div>
    </li>
  );
}

/** « BULGARIAN SPLIT SQUAT » → « Bulgarian split squat » : en capitales, un nom
 *  sur deux passerait à la ligne dans une colonne de 240 px. */
function casseDePhrase(texte: string | null | undefined): string {
  const bas = (texte ?? "").trim().toLocaleLowerCase();
  return bas.charAt(0).toLocaleUpperCase() + bas.slice(1);
}

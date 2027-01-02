import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronsDownUp, ChevronsUpDown, ChevronDown, ChevronUp, Clock3, CopyPlus, Link2, Lock, LockOpen, Trash2, Video } from "lucide-react";
import { useTranslation } from 'react-i18next';

import type { ExerciseKind, SessionEditing } from '@/api/types';
import { cleMouvement } from "@/api/hooks/use-objectifs-techniques";
import { Combobox, ComboboxMultiple } from "@/components/ui/combobox";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ObjectifsPastille } from "@/components/training/objectifs-pastille";
import { isTraining, kindSuivant, libelleKind } from "@/lib/exercise-kind";
import { naturesOffertes, TOUTES_LES_NATURES } from "@/lib/natures";
import { chaineSansLacher, debutDansLEmom, estChronometre, leReposSeSaisit, lesSeriesSeSaisissent, libelleGroupe, natureDe, tempsDuGroupe } from "@/lib/groupe";
import { naviguerAuClavier } from "@/lib/navigation-clavier";
import { seriesDeLaLigne } from "@/lib/par-serie";
import { ciblesDeRecopie, type ChampRecopiable } from "@/lib/recopie";
import { useEnLigne } from '@/lib/reseau';
import { couleurDuRessenti, rpeDotColor, RPE_OPTIONS } from "@/lib/rpe";
import { ecrituresDePrescription } from "@/lib/saisie-coach";
import { exerciseTonnage, formatKg } from "@/lib/tonnage";
import { cn } from "@/lib/utils";
import { videoDeLaLigne } from "@/lib/exercise";
import { MAX_VARIANTES } from "@/lib/variantes";
import { ligneGlissee, porteUneLigne, poserLaLigneGlissee } from '@/lib/deplacement-de-ligne';

import { EditCell, LinkEdit, NoteArea } from "./cellules-coach";
import { ChoixDeNature } from "./choix-de-nature";
import { ICONE_DE_NATURE, TON_DE_NATURE } from "./icone-de-nature";
import { ExerciseProgression } from "./exercise-progression";
import { isFreeRest } from "./rest";
import type { SessionTableProps } from "./session-table";
import { SensElastique } from "@/components/training/sens-elastique";

/** LE TABLEAU DU COACH, GRAND ÉCRAN — colonnes essentielles, dépli par ligne
 *  (brief coach, 27/09).
 *
 *  ⚠️ FINI LE DÉFILEMENT HORIZONTAL DE TREIZE COLONNES. Ce que le coach vient
 *  chercher le lundi matin tient en huit : le mouvement, la prescription
 *  (séries, reps, charge, RPE cible) et ce que l'athlète a FAIT. Le reste —
 *  format, tempo, repos, assistance, nature, notes — se lit en gris sous le nom
 *  et se saisit dans le dépli. Une seule ligne dépliée à la fois.
 *
 *  ⚠️ LE VERROU EST À CÔTÉ DU CHAMP, PLUS DEDANS. Posé par-dessus, il masquait
 *  la charge : « 232.5 » devenait « 232 », puis « 16. » (remonté par un coach).
 *
 *  ⚠️ LE RÉEL RESTE EN LECTURE : il vient de l'athlète, le coach le lit, il ne
 *  l'écrit pas. Le pied du tableau le dit. */

const FORMATS = ["", "EMOM", "AMRAP", "CLUSTER"];

/** Huit colonnes, largeurs fixes sauf le nom (brief §2). */
/** ⚠️ TOUT CE QUI SE PRESCRIT TIENT SUR UNE LIGNE (William, 30/09). La refonte
 *  du 27/09 avait rangé format, tempo, repos, assistance et variantes dans le
 *  dépli : sur grand écran, il fallait ouvrir chaque ligne pour écrire une
 *  séance, et une ligne dépliée prenait l'écran. Le dépli ne garde que ce qu'on
 *  ne touche pas à chaque ligne — nature, lien, notes, détail du réel,
 *  progression, actions. La grille a une largeur minimale et défile sur un
 *  écran étroit, comme avant la refonte. */
const COLONNES = "grid-cols-[24px_minmax(200px,1fr)_124px_76px_60px_248px_56px_76px_104px_28px]";
const LARGEUR_MIN = "min-w-[1092px]";

/** La case d'une saisie : en creux, comme dans la trame. */
const CASE = "h-8 rounded-lg border-transparent bg-foreground/[0.07] hover:bg-foreground/[0.1] ring-1 ring-inset ring-border/60 hover:border-transparent focus:border-transparent focus:ring-gold/70";

/** Une boîte qui porte un champ ET ses compagnons (l'unité, le verrou) : le
 *  champ y entre sans bordure, la boîte s'allume quand il a le focus. */
const BOITE = "flex h-8 items-center rounded-lg bg-foreground/[0.07] hover:bg-foreground/[0.1] ring-1 ring-inset ring-border/60 focus-within:ring-gold/70";
const DANS_LA_BOITE = "h-8 border-transparent bg-transparent px-1.5 text-[13px] focus:border-transparent";

/** Ce qui se lit comme du texte et s'écrit au clic (nom, variantes, tempo,
 *  assistance) : aucune case tant qu'on ne survole pas. */
const TEXTE = "h-8 border-transparent bg-foreground/[0.035] hover:bg-foreground/[0.07] px-1.5 hover:border-border [&>svg:last-child]:opacity-0 hover:[&>svg:last-child]:opacity-100 focus:[&>svg:last-child]:opacity-100";

/** Les variantes se lisent comme une légende, pas comme des étiquettes. */
const VARIANTES_EN_TEXTE = "[&_span.rounded-full]:bg-transparent [&_span.rounded-full]:px-0 [&_span.rounded-full]:pr-1.5 [&_span.rounded-full]:font-mono [&_span.rounded-full]:text-[10.5px] [&_span.rounded-full]:font-normal [&_span.rounded-full]:lowercase [&_span.rounded-full]:text-muted-foreground";

const LIBELLE = "mb-1 block font-display text-[11px] uppercase tracking-[0.14em] text-muted-foreground";

export function TableauCoach({
  session, onUpdateField, onSetExerciseKind, onRemoveExercise, onDuplicateExercise, onMoveExercise,
  onMoveExerciseFrom, onToggleGroup, onSetGroupKind, nameOptions, objectifsParMouvement, variantOptions,
  assistanceOptions, tempoOptions, blockWeeks, shareBlock, naturesEcrites = TOUTES_LES_NATURES,
}: SessionTableProps & { onUpdateField: NonNullable<SessionTableProps['onUpdateField']> }) {
  const { t } = useTranslation();
  // Une seule nature à donner (le kiné) : rien à choisir, donc pas de bouton.
  const cycle = naturesOffertes(naturesEcrites);
  const changerLaNature = cycle.length > 1 ? onSetExerciseKind : undefined;
  const enLigne = useEnLigne();
  const confirm = useConfirm();
  /** Les lignes DÉPLIÉES. Repliées d'office : la prescription entière est dans
   *  la rangée, le dépli ne porte que le reste (notes, progression, actions).
   *
   *  ⚠️ Indexées par la PLACE : quand la séance change de longueur (ajout,
   *  retrait, duplication), tout se referme plutôt que de laisser un dépli
   *  glisser sur la ligne voisine. */
  const [ouvertes, setOuvertes] = useState<ReadonlySet<number>>(new Set());
  const longueur = session.exercises.length;
  useEffect(() => { setOuvertes(new Set()); }, [longueur]);
  const basculer = (i: number) => setOuvertes((avant) => {
    const suite = new Set(avant);
    if (!suite.delete(i)) suite.add(i);
    return suite;
  });
  const toutOuvert = longueur > 0 && ouvertes.size >= longueur;
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const ecrire = (i: number, champ: ChampRecopiable, v: string) => {
    for (const [field, value] of ecrituresDePrescription(champ, v)) onUpdateField(i, field, value);
  };

  /* ----- Recopier une colonne vers le bas (Passe 3, constat 05) ----- */

  /** La recopie en cours : la case d'où l'on tire, et la ligne sous le pointeur.
   *  Le `ref` sert aux gestionnaires, l'état au dessin. */
  const [recopie, setRecopie] = useState<{ champ: ChampRecopiable; depuis: number; jusqua: number } | null>(null);
  const recopieRef = useRef(recopie);
  recopieRef.current = recopie;
  const grilleRef = useRef<HTMLDivElement>(null);
  const cibles = recopie ? ciblesDeRecopie(session.exercises, recopie.champ, recopie.depuis, recopie.jusqua) : [];

  const debuterRecopie = (e: ReactPointerEvent<HTMLElement>, champ: ChampRecopiable, i: number) => {
    if (e.button !== 0) return;
    // ⚠️ LA FRAPPE EN COURS D'ABORD. La case a encore le focus, et sa valeur ne
    // s'écrit qu'au `blur` : sans lui, on recopierait la valeur d'avant.
    (document.activeElement as HTMLElement | null)?.blur();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setRecopie({ champ, depuis: i, jusqua: i });
  };
  const suivreRecopie = (e: ReactPointerEvent<HTMLElement>) => {
    const r = recopieRef.current;
    if (!r) return;
    const sous = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-ligne]");
    if (!sous || !grilleRef.current?.contains(sous)) return;
    const jusqua = Math.max(r.depuis, Number(sous.dataset.ligne));
    if (jusqua !== r.jusqua) setRecopie({ ...r, jusqua });
  };
  const terminerRecopie = () => {
    const r = recopieRef.current;
    setRecopie(null);
    if (!r) return;
    const valeur = String(session.exercises[r.depuis]?.[r.champ] ?? "");
    for (const j of ciblesDeRecopie(session.exercises, r.champ, r.depuis, r.jusqua)) {
      // Une case qui porte déjà la valeur ne s'écrit pas : réécrire la même
      // charge effacerait quand même le réel de la ligne.
      if (String(session.exercises[j]?.[r.champ] ?? "") !== valeur) ecrire(j, r.champ, valeur);
    }
  };

  /** Enveloppe une case de prescription de sa poignée (8 px d'or, en bas à
   *  droite de la case active).
   *
   *  ⚠️ AU POINTEUR FIN SEULEMENT (`pointer-fine:`). Au doigt, un carré de 8 px
   *  est introuvable — le téléphone a ses cartes.
   *
   *  ⚠️ PAS DE POIGNÉE SUR UNE CASE VIDE : tirer du vide effacerait les lignes
   *  traversées, un geste de destruction déguisé en recopie. */
  const recopiable = (champ: ChampRecopiable, i: number, cellule: ReactNode) => {
    const valeur = String(session.exercises[i]?.[champ] ?? "");
    const tiree = recopie?.champ === champ && recopie.depuis === i;
    const cible = recopie?.champ === champ && cibles.includes(i);
    return (
      <div
        data-recopie-cible={cible ? champ : undefined}
        className={cn("group/recopie relative min-w-0", cible && "rounded-md outline-dashed outline-1 outline-offset-1 outline-gold")}
      >
        {cellule}
        {valeur !== "" && (
          <span
            aria-hidden
            data-poignee-recopie={champ}
            draggable={false}
            onPointerDown={(e) => debuterRecopie(e, champ, i)}
            onPointerMove={suivreRecopie}
            onPointerUp={terminerRecopie}
            onPointerCancel={() => setRecopie(null)}
            title={t("session.recopierVersLeBas")}
            className={cn(
              "absolute -bottom-1 -right-1 z-20 hidden h-2 w-2 cursor-crosshair rounded-[1px] bg-gold ring-1 ring-background",
              tiree ? "pointer-fine:block" : "pointer-fine:group-focus-within/recopie:block",
            )}
          />
        )}
        {/* L'aperçu suit le pointeur : sous la DERNIÈRE case écrite. */}
        {cible && i === cibles[cibles.length - 1] && recopie && (
          <span
            role="status"
            className="pointer-events-none absolute right-0 top-full z-30 mt-2 whitespace-nowrap rounded-sm bg-gold px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background"
          >
            {t("session.recopieVers", { valeur: String(session.exercises[recopie.depuis]?.[champ] ?? ""), count: cibles.length })}
          </span>
        )}
      </div>
    );
  };

  /** Après une duplication, le curseur va dans le NOM de la copie — c'est ce
   *  qu'on change presque toujours. La copie n'existe à l'écran qu'à la
   *  relecture : on attend qu'elle y soit. */
  const [curseurSur, setCurseurSur] = useState<string | null>(null);
  useEffect(() => {
    if (!curseurSur) return;
    const nom = grilleRef.current?.querySelector<HTMLElement>(
      `[data-ligne-id="${CSS.escape(curseurSur)}"] [data-nom-exercice] button`);
    if (!nom) return;
    setCurseurSur(null);
    nom.focus();
    nom.click();
  }, [curseurSur, session.exercises]);

  return (
    // Les flèches du clavier passent de case en case, comme dans la BASE (FRE-180).
    <div onKeyDown={naviguerAuClavier} className="overflow-x-auto [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
      <div className={LARGEUR_MIN}>
      <div className={cn("grid items-center gap-2 border-y border-border/50 px-3 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70", COLONNES)}>
        <span />
        <span>{t("session.exercice")}</span>
        <span>{t("session.variantes")}</span>
        <span>{t("session.format")}</span>
        <span>{t("session.tempo")}</span>
        <span>{t("session.series")} × {t("session.reps")} @ {t("session.charge")}</span>
        <span>{t("session.repos")}</span>
        <span className="truncate">{t("session.assistance")}</span>
        <span className="text-center">{t("session.rpeCibleEtReel")}</span>
        {/* D'un geste : ouvrir le reste de toutes les lignes (notes, progression), ou le refermer. */}
        <button type="button" data-tout-plier
                onClick={() => setOuvertes(toutOuvert ? new Set() : new Set(session.exercises.map((_, k) => k)))}
                aria-label={toutOuvert ? t("training.toutReplier") : t("training.toutDeplier")}
                title={toutOuvert ? t("training.toutReplier") : t("training.toutDeplier")}
                className="ml-auto flex h-6 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
          {toutOuvert ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}
        </button>
      </div>
      <div ref={grilleRef} className="flex flex-col py-1">
        {session.exercises.map((ex, i) => {
          const isOpen = ouvertes.has(i);
          const linked = !!ex.groupId;
          const precedente = session.exercises[i - 1];
          const suivante = session.exercises[i + 1];
          const aimedRPEColor = ex.aimedRPE ? rpeDotColor(ex.aimedRPE) : undefined;
          const isGroupStart = linked && precedente?.groupId !== ex.groupId;
          // Séries et repos décrivent le TOUR, pas chaque exercice (FRE-31) : on
          // ne les saisit qu'une fois, sur la première ligne du groupe ; les
          // suivantes montrent que la valeur vient d'au-dessus. L'écriture, elle,
          // se propage à tous les membres — voir `updateExercise`.
          const membres = ex.groupId ? session.exercises.filter(o => o.groupId === ex.groupId).length : 0;
          const rangDansLeGroupe = ex.groupId ? session.exercises.slice(0, i).filter(o => o.groupId === ex.groupId).length : 0;
          const enGroupe = membres > 1;
          const suiteDuGroupe = enGroupe && precedente?.groupId === ex.groupId;
          const natureDuGroupe = natureDe(ex);
          const suiteDeDescentes = natureDuGroupe === 'dropset' && suiteDuGroupe;
          const chaine = enGroupe ? chaineSansLacher(session.exercises, i) : null;
          const finDuGroupe = enGroupe && suivante?.groupId !== ex.groupId;
          const canToggleGroupWithNext = !linked && !suivante?.groupId;
          const peutEtendreLeGroupe = linked && !isGroupStart && !!suivante && !suivante.groupId;
          const lienInterne = linked && !!suivante && suivante.groupId === ex.groupId && natureDuGroupe !== 'dropset';
          // Délier vit dans l'en-tête du groupe : entre deux lignes, il ne reste
          // que LIER (au survol) et le « sans lâcher » d'un groupe.
          const lienDeLiage = canToggleGroupWithNext || peutEtendreLeGroupe;
          const showGroupConnector = !!onToggleGroup && i < session.exercises.length - 1 && (lienDeLiage || lienInterne);
          const chrono = linked && estChronometre(natureDuGroupe);
          const objectifsDeLaLigne = objectifsParMouvement?.get(cleMouvement(ex.name)) ?? [];
          const pastilleObjectifs = suiteDeDescentes || objectifsDeLaLigne.length === 0 ? null : (
            <ObjectifsPastille mouvement={ex.name} objectifs={objectifsDeLaLigne} />
          );
          const natureDeLaLigne = ex.kind && !isTraining(ex) ? ex.kind : "training";
          const IconeDeNature = ICONE_DE_NATURE[natureDeLaLigne];
          const suivantKind = kindSuivant(ex.kind, cycle);
          const verrouille = !!ex.weightLocked;
          const resumeDuTour = enGroupe && isGroupStart ? [
            lesSeriesSeSaisissent(natureDuGroupe) && ex.sets?.trim() ? t("session.toursDuGroupe", { n: ex.sets.trim() }) : null,
            leReposSeSaisit(natureDuGroupe) && !isFreeRest(ex.rest) && ex.rest?.trim() ? t("session.reposEntreDeuxTours", { repos: ex.rest.trim() }) : null,
          ].filter(Boolean).join(" · ") : "";

          return (
            <div
              key={i}
              draggable={!!onMoveExercise}
              data-pli
              data-ligne={i}
              data-ligne-id={ex.id}
              onDragStart={(e) => {
                if (recopieRef.current) { e.preventDefault(); return; }
                setDragIdx(i);
                if (session.id) poserLaLigneGlissee(e.dataTransfer, { sessionId: session.id, index: i });
              }}
              onDragEnd={() => setDragIdx(null)}
              onDragOver={(e) => { if (dragIdx !== null || porteUneLigne(e.dataTransfer)) e.preventDefault(); }}
              onDrop={(e) => {
                if (dragIdx !== null) {
                  if (dragIdx !== i) onMoveExercise?.(dragIdx, i);
                  setDragIdx(null);
                  return;
                }
                const venue = ligneGlissee(e.dataTransfer);
                if (venue && venue.sessionId !== session.id) {
                  e.stopPropagation();
                  onMoveExerciseFrom?.(venue.sessionId, venue.index, i);
                }
              }}
              className={cn(
                "group/ligne relative overflow-visible rounded-[10px]",
                // Le groupe se lit comme un CADRE : bordé sur ses côtés, ouvert entre ses lignes.
                enGroupe && cn("rounded-none border-x",
                  chrono ? "border-metric/25 bg-metric/[0.035]" : "border-gold/25 bg-gold/[0.035]",
                  !suiteDuGroupe && "mt-1.5 rounded-t-xl border-t pt-1.5",
                  finDuGroupe && "mb-1.5 rounded-b-xl border-b pb-1"),
                // Entre deux lignes libres, un filet doré qui s'efface vers les bords.
                !enGroupe && !isOpen && !!suivante && !suivante.groupId &&
                  "after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold/20 after:to-transparent",
                dragIdx === i && "opacity-40",
                isOpen && !enGroupe && "my-1 border border-gold/35 bg-gold/5 shadow-[0_10px_24px_rgba(0,0,0,0.12)]",
              )}
            >
              {/* L'EN-TÊTE DU GROUPE : sa nature, son tour, et le geste qui le défait. */}
              {enGroupe && isGroupStart && (
                <div data-entete-du-groupe className="flex items-center gap-2.5 px-3 pb-1">
                  {onSetGroupKind
                    ? <ChoixDeNature nature={natureDuGroupe} taille={membres} onChange={(n) => onSetGroupKind(i, n)}
                                     className={cn("h-5 rounded-md border-0 bg-transparent px-1 text-[10px] font-semibold tracking-[0.16em] shadow-none field-sizing-content hover:bg-gold/10",
                                       chrono && "text-metric hover:bg-metric/10")} />
                    : <span className={cn("px-1 text-[10px] font-semibold uppercase tracking-[0.16em]", chrono ? "text-metric" : "text-gold")}>
                        {libelleGroupe(membres, natureDuGroupe)}
                      </span>}
                  {resumeDuTour && <span className="text-xs italic text-muted-foreground">{resumeDuTour}</span>}
                  {chaine?.debut && <span className="text-[11px] text-gold">{t("session.sansLacherMouvements", { n: chaine.mouvements })}</span>}
                  {onToggleGroup && (
                    <button type="button" onClick={() => onToggleGroup(i)} title={t("session.delierLeGroupe")}
                            className="ml-auto h-6 px-1.5 text-xs text-muted-foreground underline decoration-border underline-offset-[3px] hover:text-foreground">
                      {t("session.delierLeGroupe")}
                    </button>
                  )}
                </div>
              )}

              <div data-rangee className={cn("group relative grid min-h-[42px] items-center gap-2 rounded-[10px] px-3 py-1 transition-colors hover:bg-accent/25", COLONNES, isOpen && "bg-gold/5")}>
                {/* ---- Le repère : numéro, lettre dans un groupe, minute d'un EMOM ;
                    les flèches de déplacement prennent sa place au survol. ---- */}
                <div className="group/num relative flex h-full min-h-8 items-center justify-center">
                  <span className={cn("flex items-center justify-center", onMoveExercise && "group-hover/num:opacity-0 group-focus-within/num:opacity-0 [@media(hover:none)]:opacity-0")}>
                    {/* ⚠️ DANS UN EMOM EN ROTATION, LA MINUTE REMPLACE LE NUMÉRO (FRE-116). */}
                    {enGroupe && natureDuGroupe === "emom" ? (
                      <span data-group-marker className="font-display text-[11px] font-bold uppercase tracking-[0.1em] text-metric">
                        {debutDansLEmom(rangDansLeGroupe, tempsDuGroupe("emom", membres, ex.sets, ex.clusterMode))}
                      </span>
                    ) : enGroupe ? (
                      <span data-group-marker className={cn("font-mono text-[11px]", chrono ? "text-metric" : "text-gold/80")}>
                        {String.fromCharCode(65 + rangDansLeGroupe)}
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] text-muted-foreground/70 tabular-nums">{i + 1}</span>
                    )}
                  </span>
                  {onMoveExercise && (
                    // Sans survol (tactile), les flèches restent visibles.
                    <div className="absolute inset-0 flex flex-col items-center justify-center opacity-0 group-hover/num:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                      <button type="button" title={t('session.monterLExercice')} aria-label={t('session.monterLExercice')}
                        disabled={i === 0} onClick={() => onMoveExercise(i, i - 1)}
                        className="flex h-5 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-gold/10 hover:text-gold disabled:opacity-20">
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button type="button" title={t('session.descendreLExercice')} aria-label={t('session.descendreLExercice')}
                        disabled={i === session.exercises.length - 1} onClick={() => onMoveExercise(i, i + 1)}
                        className="flex h-5 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-gold/10 hover:text-gold disabled:opacity-20">
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* ---- Exercice : nature, nom, objectifs, vidéo ---- */}
                <div className="flex min-w-0 items-center gap-2">
                  {/* NATURE de la ligne (FRE-10) — une tuile qui CYCLE : l'absence
                      vaut entraînement, et 96 % des lignes n'ont rien d'autre. */}
                  {changerLaNature ? (
                    <button
                      type="button"
                      aria-label={t("session.natureDeLExercice", {
                        nom: ex.name || t("session.lExercice"),
                        actuelle: libelleKind(natureDeLaLigne, t),
                        suivante: libelleKind(suivantKind, t),
                      })}
                      title={t("session.natureCliquerPour", {
                        actuelle: libelleKind(natureDeLaLigne, t),
                        suivante: libelleKind(suivantKind, t).toLocaleLowerCase(),
                      })}
                      onClick={() => changerLaNature(i, suivantKind)}
                      className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-gold/60", TON_DE_NATURE[natureDeLaLigne])}
                    >
                      <IconeDeNature aria-hidden className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span aria-hidden className={cn("flex h-5 w-5 shrink-0 items-center justify-center", TON_DE_NATURE[natureDeLaLigne])}>
                      <IconeDeNature className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div data-nom-exercice className="min-w-0 flex-1">
                    {/* Le nom d'un dropset décrit le groupe entier : il se saisit une fois. */}
                    {suiteDeDescentes
                      ? <span className="block text-xs text-muted-foreground/50" title={t("session.memeExerciceQueLaDescente")}>↑</span>
                      : <Combobox value={ex.name} options={nameOptions ?? []} label={t("session.exercice")} placeholder={t("session.exercice")} onCommit={(v) => onUpdateField(i, "name", v)}
                                  className={cn(TEXTE, "text-[14.5px] font-medium lowercase tracking-[0.01em] [&>span:first-child]:first-letter:uppercase")} />}
                  </div>
                  {pastilleObjectifs && <span className="shrink-0">{pastilleObjectifs}</span>}
                  {videoDeLaLigne(ex) && (
                    <a href={videoDeLaLigne(ex) ?? undefined} target="_blank" rel="noopener noreferrer" title={t("session.voirLaVideo")}
                       className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gold hover:bg-gold/15">
                      <Video className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                {/* ---- Variantes, format, tempo : se lisent comme du texte, s'écrivent au clic ---- */}
                <div className="min-w-0">
                  {suiteDeDescentes ? <span className="text-xs text-muted-foreground/40">↑</span>
                    : <ComboboxMultiple values={ex.variant} options={variantOptions ?? []} max={MAX_VARIANTES} label={t("session.variantes")}
                                        placeholder="—" pastilles className={cn(TEXTE, VARIANTES_EN_TEXTE)} onCommit={(v) => onUpdateField(i, "variant", v)} />}
                </div>
                <div className="min-w-0">
                  <ChampFormat ex={ex} i={i} chrono={chrono} suiteDuGroupe={suiteDuGroupe} natureDuGroupe={natureDuGroupe} onUpdateField={onUpdateField} />
                </div>
                <div className="min-w-0">
                  <Combobox value={ex.tempo} options={tempoOptions ?? []} label={t("session.tempo")} placeholder="—" className={cn(TEXTE, "font-mono text-xs")} onCommit={(v) => onUpdateField(i, "tempo", v)} />
                </div>

                {/* ---- Séries × reps @ charge : la prescription d'un seul tenant ---- */}
                <div className="flex min-w-0 items-center gap-1">
                  <div className="w-[38px] shrink-0">
                    {linked && !lesSeriesSeSaisissent(natureDuGroupe) ? (
                      <span className="block text-center text-xs text-muted-foreground/40" title={t("session.amrapSansSeries")}>—</span>
                    ) : suiteDuGroupe ? (
                      <span className="block text-center text-xs text-muted-foreground/40" title={t("session.definiSurLaPremiereLigneDuBiSet")}>↑</span>
                    ) : (
                      recopiable("sets", i, <EditCell value={ex.sets} label={t("session.series")} align="center" className={cn(CASE, "px-0 text-[13px]")} onCommit={(v) => ecrire(i, "sets", v)} />)
                    )}
                  </div>
                  <span aria-hidden className="text-[13px] text-muted-foreground/40">×</span>
                  <div className={cn(BOITE, "w-[70px] shrink-0")}>
                    <div className="min-w-0 flex-1">
                      {recopiable("reps", i, <EditCell value={ex.reps} label={t("session.reps")} className={DANS_LA_BOITE} onCommit={(v) => ecrire(i, "reps", v)} />)}
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateField(i, "repsUnit", ex.repsUnit === "sec" ? "count" : "sec")}
                      className={cn("mr-1 h-6 shrink-0 rounded px-0.5 text-[10px] font-semibold lowercase",
                        ex.repsUnit === "sec" ? "bg-gold/15 text-gold" : "text-muted-foreground hover:text-foreground")}
                      title={t("session.basculerEntreRepetitionsRep")}
                    >
                      {ex.repsUnit === "sec" ? "sec" : "rep"}
                    </button>
                  </div>
                  <span aria-hidden className="text-[13px] text-muted-foreground/40">@</span>
                  {/* ⚠️ LE VERROU EST À CÔTÉ DU CHAMP, dans la même boîte mais jamais dessus. */}
                  <div className={cn(BOITE, "min-w-0 flex-1", verrouille && "ring-[var(--warning)]/60")}>
                    <div className="min-w-0 flex-1">
                      {recopiable("weight", i, <EditCell
                        value={ex.weight}
                        label={t("session.charge")}
                        inputMode="decimal"
                        onCommit={(v) => ecrire(i, "weight", v)}
                        className={cn(DANS_LA_BOITE, "font-semibold text-gold")}
                      />)}
                    </div>
                    <span className="shrink-0 px-1 text-[10px] text-muted-foreground">kg</span>
                    <button
                      type="button"
                      onClick={() => onUpdateField(i, "weightLocked", !verrouille)}
                      aria-pressed={verrouille}
                      aria-label={verrouille ? t("session.chargeVerrouilleeAria") : t("session.chargeLibreAria")}
                      title={verrouille ? t("misc.unlockLoad") : t("session.verrouillerLaCharge")}
                      className={cn("mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors",
                        verrouille ? "bg-[var(--warning)]/15 text-[var(--warning)]" : "text-muted-foreground/70 hover:text-foreground")}
                    >
                      {verrouille ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
                    </button>
                  </div>
                </div>

                {/* ---- Repos, assistance ---- */}
                <div className="min-w-0">
                  <ChampRepos ex={ex} i={i} suiteDuGroupe={suiteDuGroupe} natureDuGroupe={natureDuGroupe} recopiable={recopiable} ecrire={ecrire} />
                </div>
                {/* La colonne est étroite : le sens se range SOUS la case, sinon il
                    écrase le nom de l'élastique. */}
                <div className="flex min-w-0 flex-col gap-0.5">
                  <Combobox value={ex.assistance} options={assistanceOptions ?? []} label={t("session.assistance")} placeholder="—" className={cn(TEXTE, "text-xs")} onCommit={(v) => onUpdateField(i, "assistance", v)} />
                  {(ex.assistance ?? "").trim() && (
                    <SensElastique resiste={!!ex.assistanceResiste} onChange={v => onUpdateField(i, "assistanceResiste", v)} />
                  )}
                </div>

                {/* ---- RPE cible, et le RÉEL noté par l'athlète ----
                    ⚠️ LE RÉEL SE LIT SANS DÉPLIER : c'est le seul endroit où le
                    coach voit le RPE ressenti, et la plupart des lignes n'ont pas
                    de détail par série. Une semaine à venir ne montre que la cible. */}
                <div className="flex items-center justify-center gap-1.5">
                  {recopiable("aimedRPE", i, <select
                    value={ex.aimedRPE ?? ''}
                    aria-label={t("session.rpeCible")}
                    onChange={(e) => ecrire(i, "aimedRPE", e.target.value)}
                    className={cn(CASE, "w-10 appearance-none px-0 text-center font-mono text-[13px] outline-none [text-align-last:center]")}
                    style={aimedRPEColor ? { boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${aimedRPEColor} 55%, transparent)`, color: aimedRPEColor } : undefined}
                  >
                    {RPE_OPTIONS.map((o) => <option key={o} value={o}>{o || "—"}</option>)}
                  </select>)}
                  {ex.feltRPE?.trim() ? (
                    <span data-rpe-reel title={t("session.rpeReelDeLAthlete")}
                          className="flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-xs tabular-nums">
                      <span className="text-[11px] text-muted-foreground/50">→</span>
                      <PastilleDuReel ex={ex} />
                    </span>
                  ) : (
                    // ⚠️ LA FLÈCHE RESTE quand rien n'est noté : sans elle, la liste
                    // seule ne se lit pas comme la CIBLE de « cible → réel ».
                    <span data-rpe-reel-vide title={t("session.rpeReelDeLAthlete")}
                          className="flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground/60">
                      <span className="text-[11px] text-muted-foreground/50">→</span>{" "}
                      <span className="flex h-6 min-w-[34px] items-center justify-center rounded-md text-muted-foreground/40 ring-1 ring-inset ring-border/70">—</span>
                    </span>
                  )}
                </div>

                {/* ---- Le dépli ---- */}
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => basculer(i)}
                    aria-expanded={isOpen}
                    aria-label={t("session.deplierLaLigne", { nom: ex.name || t("session.sansNom") })}
                    className={cn("flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent",
                      (ex.coachNote || ex.athleteFeedback) && "bg-gold/10 text-gold hover:bg-gold/15")}
                    title={ex.coachNote || ex.athleteFeedback ? "Voir notes" : t("session.ajouterUneNote")}
                  >
                    {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {/* ⚠️ UN LIEN, PAS UNE NATURE (FRE-116) : entre deux lignes, le « sans
                  lâcher » d'un groupe, et LIER, qui n'apparaît qu'au survol. */}
              {showGroupConnector && (
                <div className="pointer-events-none absolute inset-x-4 top-full z-10 -translate-y-1/2">
                  {lienInterne && (
                    <button
                      type="button"
                      aria-pressed={!!ex.unbroken}
                      onClick={() => onUpdateField(i, "unbroken", !ex.unbroken)}
                      title={ex.unbroken ? t("session.lacherAvantLaSuivante") : t("session.sansLacherAvecLaSuivante")}
                      className={cn("pointer-events-auto absolute left-1/2 top-1/2 flex h-[18px] -translate-x-1/2 -translate-y-1/2 items-center rounded-full px-2 text-[9.5px] font-bold uppercase tracking-[0.12em] transition",
                        ex.unbroken
                          ? "bg-card text-gold ring-1 ring-inset ring-gold/40 hover:bg-gold/15"
                          : "bg-card text-muted-foreground opacity-0 border border-dashed border-border hover:text-foreground focus-visible:opacity-100 group-hover/ligne:opacity-100 [@media(hover:none)]:opacity-100")}
                    >
                      {t("session.unbroken")}
                    </button>
                  )}
                  {lienDeLiage && (
                    <button
                      type="button"
                      onClick={() => onToggleGroup?.(i)}
                      className="pointer-events-auto absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-muted-foreground opacity-0 shadow-sm transition hover:border-gold/35 hover:text-foreground focus-visible:opacity-100 group-hover/ligne:opacity-100 [@media(hover:none)]:opacity-100"
                      title={peutEtendreLeGroupe ? t("session.ajouterAuGroupe") : t("misc.makeBiset")}
                      aria-pressed={false}
                    >
                      <Link2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              {isOpen && (
                <DepliDeLaLigne
                  sansPrescription
                  session={session} i={i} suiteDuGroupe={suiteDuGroupe} natureDuGroupe={natureDuGroupe} linked={linked}
                  onUpdateField={onUpdateField} onSetExerciseKind={changerLaNature} natures={cycle} recopiable={recopiable} ecrire={ecrire}
                  variantOptions={variantOptions} assistanceOptions={assistanceOptions} tempoOptions={tempoOptions}
                  blockWeeks={blockWeeks} shareBlock={shareBlock}
                  actions={
                    <>
                      {onToggleGroup && (lienDeLiage || isGroupStart) && (
                        <BoutonDAction onClick={() => onToggleGroup(i)}>
                          {isGroupStart ? t("session.delierLeGroupe") : t("session.lierALaLigneSuivante")}
                        </BoutonDAction>
                      )}
                      {onDuplicateExercise && (
                        <BoutonDAction disabled={!enLigne} title={enLigne ? undefined : t("training.disponibleAuRetourDuReseau")}
                          aria-label={t("session.dupliquerLaLigne", { nom: ex.name || t("session.sansNom") })}
                          onClick={async () => { const copie = await onDuplicateExercise(i); if (copie) setCurseurSur(copie); }}>
                          <CopyPlus className="h-3.5 w-3.5" /> {t("session.dupliquer")}
                        </BoutonDAction>
                      )}
                      {onRemoveExercise && (
                        <button
                          type="button"
                          title={t('session.supprimerLExercice')}
                          onClick={async () => {
                            if (!await confirm({ title: t("session.supprimerExercice", { nom: ex.name || t("session.sansNom") }) })) return;
                            onRemoveExercise(i);
                          }}
                          className="ml-auto flex h-8 items-center gap-1 rounded-md border border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> {t('session.supprimer')}
                        </button>
                      )}
                    </>
                  }
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between px-3 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
        <span>{t("session.lignesEtTonnage", { count: session.exercises.length, tonnage: formatKg(session.exercises.reduce((s, e) => s + exerciseTonnage(e), 0)) })}</span>
      </div>
      </div>
    </div>
  );
}

/** LE FORMAT d'une ligne — la liste, et ce qu'elle appelle (motif, repos du
 *  cluster). Une écriture, deux places : la rangée du grand écran, le dépli du
 *  téléphone.
 *
 *  ⚠️ UN GROUPE CHRONOMÉTRÉ N'A PAS DE FORMAT DE LIGNE (FRE-116) : la case
 *  devient le TEMPS du groupe, saisi une fois, sur la première ligne. */
function ChampFormat({ ex, i, chrono, suiteDuGroupe, natureDuGroupe, onUpdateField }: {
  ex: SessionEditing['exercises'][number]; i: number; chrono: boolean; suiteDuGroupe: boolean;
  natureDuGroupe: ReturnType<typeof natureDe>;
  onUpdateField: NonNullable<SessionTableProps['onUpdateField']>;
}) {
  const { t } = useTranslation();
  if (chrono) {
    return suiteDuGroupe
      ? <span className="text-xs text-muted-foreground/40" title={t("session.definiSurLaPremiereLigneDuGroupe")}>↑</span>
      : <EditCell value={ex.clusterMode} align="left" inputMode="numeric" placeholder={natureDuGroupe === "emom" ? "60" : "300"}
                  label={t(natureDuGroupe === "emom" ? "session.intervalleEnSecondes" : "session.dureeEnSecondes")}
                  className={CASE} onCommit={(v) => onUpdateField(i, "clusterMode", v)} />;
  }
  return (
    <div className="flex flex-col gap-1">
      <select value={ex.format ?? ''} aria-label={t("session.format")} onChange={(e) => onUpdateField(i, "format", e.target.value)}
              className={cn("h-8 w-full cursor-pointer appearance-none rounded-lg bg-transparent px-1 text-xs outline-none ring-inset hover:ring-1 hover:ring-border/80 focus:ring-1 focus:ring-gold/70", ex.format ? "font-semibold text-foreground" : "text-muted-foreground")}>
        {FORMATS.map((o) => <option key={o || "empty"} value={o}>{o || t("session.formatLibre")}</option>)}
      </select>
      {ex.format && (
        <EditCell value={ex.clusterMode} label={t("session.motifDuFormat")} align="left"
                  placeholder={ex.format === "CLUSTER" ? "1/1/1" : "120"} className={CASE} onCommit={(v) => onUpdateField(i, "clusterMode", v)} />
      )}
      {ex.format === "CLUSTER" && (
        <EditCell value={ex.clusterRest} label={t("session.reposDuCluster")} align="left" placeholder="15s"
                  className={CASE} onCommit={(v) => onUpdateField(i, "clusterRest", v)} />
      )}
    </div>
  );
}

/** LE REPOS d'une ligne.
 *
 *  ⚠️ RÈGLE D'AFFORDANCE : un dropset n'a PAS de repos entre ses descentes, un
 *  groupe chronométré non plus (FRE-31, FRE-116) ; et dans un groupe, il se
 *  saisit une fois, sur la première ligne. */
function ChampRepos({ ex, i, suiteDuGroupe, natureDuGroupe, recopiable, ecrire }: {
  ex: SessionEditing['exercises'][number]; i: number; suiteDuGroupe: boolean;
  natureDuGroupe: ReturnType<typeof natureDe>;
  recopiable: (champ: ChampRecopiable, i: number, cellule: ReactNode) => ReactNode;
  ecrire: (i: number, champ: ChampRecopiable, v: string) => void;
}) {
  const { t } = useTranslation();
  if (!leReposSeSaisit(natureDuGroupe)) {
    return <span className="text-xs text-muted-foreground/40" title={t(natureDuGroupe === "dropset" ? "session.dropsetSansRepos" : "session.chronoSansRepos")}>—</span>;
  }
  if (suiteDuGroupe) {
    return <span className="text-xs text-muted-foreground/40" title={t("session.definiSurLaPremiereLigneDuGroupe")}>↑</span>;
  }
  return <>{recopiable("rest", i, <EditCell value={isFreeRest(ex.rest) ? "" : ex.rest} align="left" inputMode="numeric"
                                           placeholder={t("session.reposLibre")} label={t("session.repos")} className={CASE} onCommit={(v) => ecrire(i, "rest", v)} />)}</>;
}

/** Le RPE noté par l'athlète, sur la couleur de son ÉCART à la cible
 *  (`couleurDuRessenti`), la règle de la séance appliquée à la seule ligne. */
function PastilleDuReel({ ex }: { ex: SessionEditing['exercises'][number] }) {
  const couleur = couleurDuRessenti([ex]);
  return (
    <span className="flex h-6 min-w-[34px] items-center justify-center rounded-md px-1.5"
          style={couleur
            ? { color: couleur, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${couleur} 42%, transparent)` }
            : { boxShadow: 'inset 0 0 0 1px var(--border)' }}>
      {ex.feltRPE?.trim()}
    </span>
  );
}

function BoutonDAction({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props}
      className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-foreground hover:border-gold/40 disabled:cursor-not-allowed disabled:opacity-40">
      {children}
    </button>
  );
}

/** Le dépli d'une ligne : ce qui ne tient pas dans les huit colonnes. Le
 *  téléphone s'en sert aussi, sous « + tempo, assistance, note ». */
export function DepliDeLaLigne({
  session, i, suiteDuGroupe, natureDuGroupe, linked, onUpdateField, onSetExerciseKind, recopiable, ecrire,
  variantOptions, assistanceOptions, tempoOptions, blockWeeks, shareBlock, actions, sansPrescription = false,
  natures = ["training", "warmup", "rehab"],
}: {
  /** Les natures que le visiteur peut donner à la ligne (`naturesOffertes`). */
  natures?: readonly ExerciseKind[];
  /** La rangée porte déjà format, tempo, repos, assistance et variantes (grand
   *  écran) : le dépli ne les répète pas. Au téléphone, il reste leur seule place. */
  sansPrescription?: boolean;
  session: SessionEditing; i: number; suiteDuGroupe: boolean; natureDuGroupe: ReturnType<typeof natureDe>; linked: boolean;
  onUpdateField: NonNullable<SessionTableProps['onUpdateField']>;
  onSetExerciseKind?: SessionTableProps['onSetExerciseKind'];
  recopiable: (champ: ChampRecopiable, i: number, cellule: ReactNode) => ReactNode;
  ecrire: (i: number, champ: ChampRecopiable, v: string) => void;
  variantOptions?: string[]; assistanceOptions?: string[]; tempoOptions?: string[];
  blockWeeks?: SessionTableProps['blockWeeks']; shareBlock?: string; actions: ReactNode;
}) {
  const { t } = useTranslation();
  const ex = session.exercises[i];
  const chrono = linked && estChronometre(natureDuGroupe);
  const setCount = ex.seriesFaites ?? parseInt(ex.sets ?? '', 10);
  const parSerie = {
    reps: seriesDeLaLigne(ex.repsDoneBySet, ex.repsDone),
    charge: seriesDeLaLigne(ex.weightDoneBySet, ex.weightDone),
    rpe: Array.isArray(ex.feltRPEBySet) ? ex.feltRPEBySet : [],
  };
  const aDuDetail = Number.isFinite(setCount) && setCount > 1
    && (parSerie.reps.length > 1 || parSerie.charge.length > 1 || parSerie.rpe.length > 1);

  return (
    <div className="border-t border-gold/15 px-3 py-3 text-xs">
      {!sansPrescription && (
      <div className="mb-3 grid gap-3 md:grid-cols-[1fr_1fr_1fr_1.4fr]">
        <div>
          <span className={LIBELLE}>{chrono ? t(natureDuGroupe === "emom" ? "session.intervalleEnSecondes" : "session.dureeEnSecondes") : t("session.format")}</span>
          <ChampFormat ex={ex} i={i} chrono={chrono} suiteDuGroupe={suiteDuGroupe} natureDuGroupe={natureDuGroupe} onUpdateField={onUpdateField} />
        </div>
        <div>
          <span className={LIBELLE}>{t("session.tempo")}</span>
          <Combobox value={ex.tempo} options={tempoOptions ?? []} label={t("session.tempo")} placeholder="—" onCommit={(v) => onUpdateField(i, "tempo", v)} />
        </div>
        <div>
          <span className={LIBELLE}>{t("session.repos")}</span>
          <ChampRepos ex={ex} i={i} suiteDuGroupe={suiteDuGroupe} natureDuGroupe={natureDuGroupe} recopiable={recopiable} ecrire={ecrire} />
        </div>
        <div>
          <span className={LIBELLE}>{t("session.assistance")}</span>
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <Combobox value={ex.assistance} options={assistanceOptions ?? []} label={t("session.assistance")} placeholder="—" onCommit={(v) => onUpdateField(i, "assistance", v)} />
            </div>
            {(ex.assistance ?? "").trim() && (
              <SensElastique resiste={!!ex.assistanceResiste} onChange={v => onUpdateField(i, "assistanceResiste", v)} />
            )}
          </div>
        </div>
      </div>
      )}

      <div className="grid gap-3 md:grid-cols-[1fr_1fr]">
        <div>
          <span className={LIBELLE}>{t("session.nature")}</span>
          {onSetExerciseKind ? (
            <select value={ex.kind && !isTraining(ex) ? ex.kind : "training"} aria-label={t("session.nature")}
                    onChange={(e) => onSetExerciseKind(i, e.target.value as ExerciseKind)}
                    className={cn("h-8 w-full cursor-pointer appearance-none rounded-lg bg-transparent px-1 text-xs outline-none ring-inset hover:ring-1 hover:ring-border/80 focus:ring-1 focus:ring-gold/70", ex.format ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {natures.map((k) => <option key={k} value={k}>{libelleKind(k, t)}</option>)}
            </select>
          ) : <span className="text-muted-foreground">{libelleKind(ex.kind && !isTraining(ex) ? ex.kind : "training", t)}</span>}
        </div>
        {!sansPrescription && (
        <div>
          <span className={LIBELLE}>{t("session.variantes")}</span>
          <ComboboxMultiple values={ex.variant} options={variantOptions ?? []} max={MAX_VARIANTES} label={t("session.variantes")}
                            placeholder={t("session.variante")} onCommit={(v) => onUpdateField(i, "variant", v)} />
        </div>
        )}
        <div>
          <span className={LIBELLE}>{t("session.lienVideoRessource")}</span>
          <LinkEdit value={ex.link} onCommit={(v) => onUpdateField(i, "link", v)} />
        </div>
        <div>
          <span className={LIBELLE}>{t("session.noteCoach")}</span>
          <NoteArea value={ex.coachNote} label={t("session.noteCoach")} placeholder={t("session.noteCoachPlaceholder")} onCommit={(v) => onUpdateField(i, "coachNote", v)} />
        </div>
        <div>
          <span className={LIBELLE}>{t("session.retourDeLAthlete")}</span>
          <p className="min-h-[2.5rem] rounded-md border border-border bg-card px-2.5 py-2 italic text-foreground/90">
            {ex.athleteFeedback ? `« ${ex.athleteFeedback} »` : <span className="not-italic text-muted-foreground">{t("session.aucunRetour")}</span>}
          </p>
        </div>
      </div>

      {(ex.restActual || aDuDetail || ex.seriesFaites != null) && (
        <div className="mt-3 flex flex-wrap gap-4">
          {ex.seriesFaites != null && (
            <div>
              <span className={LIBELLE}>{t("session.seriesFaites")}</span>
              <p className="inline-flex items-center rounded-md border border-gold/20 bg-gold/10 px-2.5 py-1.5 font-mono tabular-nums text-gold/90">
                {ex.seriesFaites}{ex.sets && ` ${t("session.surPrevues", { n: ex.sets })}`}
              </p>
            </div>
          )}
          {ex.restActual && (
            <div>
              <span className={LIBELLE}>{t("session.reposReel")}</span>
              <p className="inline-flex items-center gap-1 rounded-md border border-gold/20 bg-gold/10 px-2.5 py-1.5 font-mono tabular-nums text-gold/90">
                <Clock3 className="h-3 w-3 shrink-0" /><span>{ex.restActual}</span>
              </p>
            </div>
          )}
          {/* LE DÉTAIL PAR SÉRIE, lu : ce que l'athlète a noté série par série. */}
          {aDuDetail && (
            <div>
              <span className={LIBELLE}>{t("session.detailParSerie")}</span>
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: setCount }, (_, k) => (
                  <span key={k} className="rounded-md border border-border bg-card px-2 py-1 font-mono text-[11px] tabular-nums">
                    <span className="text-muted-foreground">{k + 1} · </span>
                    {parSerie.reps[k] || "—"}{ex.repsUnit === "sec" ? " s" : ""}
                    {parSerie.charge[k] ? ` · ${parSerie.charge[k]} kg` : ""}
                    {parSerie.rpe[k] ? <span style={{ color: couleurDuRessenti([{ aimedRPE: ex.aimedRPE, feltRPE: parSerie.rpe[k] }]) }}> · RPE {parSerie.rpe[k]}</span> : ""}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {blockWeeks && blockWeeks.length >= 1 && (
        <div className="mt-3">
          <ExerciseProgression session={session} exerciseIndex={i} blockWeeks={blockWeeks} shareBlock={shareBlock} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
        {actions}
      </div>
    </div>
  );
}

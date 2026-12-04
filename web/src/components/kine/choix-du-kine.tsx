import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useChoisirSonKine, useKinesDisponibles } from '@/api/hooks/use-pole-sante';
import type { KineDisponible } from '@/api/types';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

/** « À QUI SIGNALER ? » — l'athlète SANS kiné attitré vient de signaler : il
 *  choisit qui le reçoit, et ce choix en fait son kiné attitré.
 *
 *  ⚠️ TOUJOURS UNE LISTE, MÊME D'UN SEUL NOM : un kiné unique n'a pas son propre
 *  écran de confirmation. La même forme sert à tous les cas, y compris celui où
 *  la structure n'a aucun kiné et où la liste montre le coach.
 *
 *  ⚠️ LA LISTE VIENT DE BROKKR, qui n'accepte que ce qu'il propose. Rien n'est
 *  filtré ici.
 *
 *  « Pas maintenant » ferme sans rien écrire : la douleur est déjà notée, et la
 *  question reviendra au prochain signalement. */
export function ChoixDuKine({ athleteId, kines, onFini }: {
  athleteId: string;
  kines: KineDisponible[];
  onFini: () => void;
}) {
  const { t } = useTranslation();
  const choisir = useChoisirSonKine(athleteId);
  const [choix, setChoix] = useState(kines[0].uid);
  const [erreur, setErreur] = useState(false);

  const nomDe = (k: KineDisponible) => k.displayName.trim() || t(k.estLeCoach ? 'poleSante.choix.tonCoach' : 'poleSante.choix.kine');
  const choisi = kines.find(k => k.uid === choix) ?? kines[0];
  const leCoach = kines.every(k => k.estLeCoach);

  const valider = async () => {
    setErreur(false);
    try {
      await choisir.mutateAsync(choisi.uid);
      onFini();
    } catch {
      setErreur(true);
    }
  };

  return (
    <Sheet open onOpenChange={ouvert => { if (!ouvert) onFini(); }}>
      <SheetContent side="bottom" data-choix-du-kine
                    className="mx-auto flex max-h-[85vh] max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl border-border bg-card
                               px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-6">
        <div className="flex flex-col gap-1.5 pr-8">
          <SheetTitle className="text-xl font-semibold uppercase tracking-tight">{t('poleSante.choix.titre')}</SheetTitle>
          <SheetDescription className="text-sm text-foreground/80">
            {t(leCoach ? 'poleSante.choix.sansKineIci' : 'poleSante.choix.sansKine')}
          </SheetDescription>
        </div>

        <div role="radiogroup" aria-label={t('poleSante.choix.liste')} className="flex flex-col gap-2.5">
          {kines.map(k => {
            const pris = k.uid === choisi.uid;
            const nom = nomDe(k);
            return (
              <button key={k.uid} type="button" role="radio" aria-checked={pris} onClick={() => setChoix(k.uid)}
                      className={cn('flex min-h-16 items-center gap-3.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                                    pris ? 'border-gold bg-gold/10' : 'border-border hover:border-muted-foreground')}>
                <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-lg font-bold uppercase text-gold">
                  {nom.charAt(0)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{nom}</span>
                  <span className="text-sm text-muted-foreground">
                    {t(k.estLeCoach ? 'poleSante.choix.tonCoach' : 'poleSante.choix.kine')}
                  </span>
                </span>
                <span aria-hidden className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2',
                                                pris ? 'border-gold' : 'border-muted-foreground/50')}>
                  {pris && <span className="h-2 w-2 rounded-full bg-gold" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Ce que le choix OUVRE, dit avant le geste : un coach qui devient kiné
            lit des bilans qui lui étaient fermés. */}
        <p className="text-sm text-muted-foreground">
          {t(choisi.estLeCoach ? 'poleSante.choix.coachDevient' : 'poleSante.choix.devient', { nom: nomDe(choisi) })}
        </p>

        {erreur && <p role="alert" className="text-sm text-destructive">{t('poleSante.choix.echec')}</p>}

        <div className="flex flex-col gap-2.5">
          <button type="button" onClick={() => void valider()} disabled={choisir.isPending}
                  className="min-h-13 rounded-xl bg-gold px-4 text-base font-semibold text-gold-foreground disabled:opacity-40">
            {t('poleSante.choix.signalerA', { nom: nomDe(choisi) })}
          </button>
          <button type="button" onClick={onFini}
                  className="h-12 rounded-xl border border-border px-4 text-[15px] text-foreground">
            {t('poleSante.choix.pasMaintenant')}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** APRÈS UN SIGNALEMENT, FAUT-IL DEMANDER À QUI ? Une seule règle pour tout ce
 *  qui note une douleur — le formulaire de la figure, celui de la ligne de
 *  séance, la note du jour sur la carte.
 *
 *  ⚠️ APRÈS L'ÉCRITURE, JAMAIS AVANT : la douleur ne doit pas attendre ce choix.
 *  Et si la liste n'est pas arrivée, on ne retient personne — la question
 *  reviendra au prochain signalement.
 *
 *  `actif` suit `canWrite` : la liste n'est lisible que par l'athlète. */
export function useChoixDuKine(athleteId: string, actif = true): {
  /** `suite` joue tout de suite s'il n'y a rien à demander, sinon à la fermeture
   *  de la feuille. */
  apresLeSignalement: (suite?: () => void) => void;
  feuille: ReactNode;
} {
  const disponibles = useKinesDisponibles(athleteId, actif).data;
  const [suite, setSuite] = useState<(() => void) | null>(null);
  const aDemander = disponibles !== undefined && disponibles.kineUid === null && disponibles.kines.length > 0;

  return {
    apresLeSignalement: (apres = () => {}) => {
      if (aDemander) setSuite(() => apres);
      else apres();
    },
    feuille: suite && disponibles ? (
      <ChoixDuKine athleteId={athleteId} kines={disponibles.kines}
                   onFini={() => { setSuite(null); suite(); }} />
    ) : null,
  };
}

import { Check, Disc3 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

import { usePoserDisques } from '@/api/hooks/use-athletes';
import { useAthleteSelection } from '@/lib/athlete-selection';
import { DISQUES_TECHNIQUES } from '@/lib/disques';
import { cn } from '@/lib/utils';

/** LES DISQUES TECHNIQUES DE SA SALLE — une rangée de la page Profil. Un rappel
 *  au coach : la BASE avertit quand un incrément ne s'en charge pas. L'athlète
 *  les pose lui-même (c'est lui qui connaît sa salle), son coach aussi. */
export function DisquesTechniques() {
  const { t } = useTranslation();
  const sel = useAthleteSelection();
  const poser = usePoserDisques();
  const athlete = sel.selected;
  if (!athlete) return null;
  const coches = athlete.disquesTechniques ?? [];

  const basculer = (d: number) => {
    const disques = coches.includes(d) ? coches.filter(x => x !== d) : [...coches, d];
    poser.mutate({ athleteId: athlete.id, disques }, { onError: () => toast.error(t('disques.echec')) });
  };

  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="titre-disques">
      <h2 id="titre-disques" className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-tight">
        <Disc3 className="h-4 w-4 text-gold" aria-hidden /> {t('disques.titre')}
      </h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">{t('disques.intro')}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('disques.titre')}>
        {DISQUES_TECHNIQUES.map(d => {
          const coche = coches.includes(d);
          return (
            <button key={d} type="button" aria-pressed={coche} disabled={!sel.canEdit || poser.isPending}
              onClick={() => basculer(d)}
              className={cn(
                'inline-flex min-h-10 min-w-16 items-center justify-center gap-1 rounded-md border px-3 font-mono text-sm transition-colors disabled:cursor-default',
                coche ? 'border-gold/50 bg-gold/15 text-gold' : 'border-border text-muted-foreground hover:text-foreground',
                !sel.canEdit && !coche && 'opacity-50',
              )}>
              {coche && <Check className="h-3 w-3" aria-hidden />}
              {String(d).replace('.', ',')}
            </button>
          );
        })}
      </div>
    </section>
  );
}

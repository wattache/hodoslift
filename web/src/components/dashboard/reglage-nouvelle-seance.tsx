import { useTranslation } from 'react-i18next';
import { Smartphone } from 'lucide-react';

import { usePreferenceNouvelleSeance } from '@/lib/preference-nouvelle-seance';
import { cn } from '@/lib/utils';

/** L'INTERRUPTEUR DU NOUVEL ÉCRAN DE SÉANCE — une rangée du profil.
 *
 *  ⚠️ IL NE CHANGE QUE LE TÉLÉPHONE, EN MODE ATHLÈTE. Le texte le dit, sinon
 *  l'athlète qui l'active sur son ordinateur croit que rien ne s'est passé. */
export function ReglageNouvelleSeance() {
  const { t } = useTranslation();
  const { active, choisir, etat } = usePreferenceNouvelleSeance();
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="titre-nouvelle-seance">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 id="titre-nouvelle-seance" className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-tight">
            <Smartphone className="h-4 w-4 text-gold" aria-hidden /> {t('nouvelleSeance.reglage.titre')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('nouvelleSeance.reglage.intro')}</p>
          {etat === 'echec' && (
            <p role="status" className="mt-1 text-[12px] text-warning">{t('progression.reglage.echec')}</p>
          )}
        </div>
        {/* La cible fait 44 px (le plancher du doigt) ; la piste dessinée, 32. */}
        <button type="button" role="switch" aria-checked={active} aria-labelledby="titre-nouvelle-seance"
                onClick={() => choisir(!active)}
                className="flex h-11 w-16 shrink-0 items-center justify-center">
          <span aria-hidden className={cn('relative inline-flex h-8 w-14 items-center rounded-full transition-colors',
                                          active ? 'bg-gold' : 'bg-muted')}>
            <span className={cn('absolute h-6 w-6 rounded-full shadow transition-transform',
                                active ? 'translate-x-7 bg-gold-foreground' : 'translate-x-1 bg-foreground')} />
          </span>
        </button>
      </div>
    </section>
  );
}

import { useTranslation } from 'react-i18next';

import { useBlocKinePrevu } from '@/api/hooks/use-training';
import { formatReps } from '@/components/training/format';
import { formatLong } from '@/lib/dates-ui';

/** CE QUE LE KINÉ A PRÉVU, et qui attend que la semaine du coach existe : un bloc
 *  qui commence, ou la semaine suivante de celui qui tourne (`continues`).
 *
 *  Lecture seule, pour l'athlète comme pour le staff : ce qui l'attend, et à
 *  partir de quand. Les lignes sont celles du kiné seules (brokkr les filtre) ;
 *  elles se posent dans les séances du coach le jour où la semaine naît, et la
 *  carte disparaît alors d'elle-même (`clesDeLArbre`). */
export function BlocKinePrevu({ programId, pourLAthlete }: { programId: string | null | undefined; pourLAthlete: boolean }) {
  const { t } = useTranslation();
  const { data: prevu } = useBlocKinePrevu(programId);
  if (!prevu) return null;
  const suite = prevu.continues;
  const titre = suite
    ? (pourLAthlete ? t('kinePrevu.titreAthleteSuite') : t('kinePrevu.titreStaffSuite'))
    : (pourLAthlete ? t('kinePrevu.titreAthlete') : t('kinePrevu.titreStaff'));
  const date = formatLong(prevu.startDate);
  const seances = prevu.week.sessions.filter(s => s.exercises.length > 0);

  return (
    <section aria-label={titre} data-testid="bloc-kine-prevu"
             className="mb-4 rounded-lg border border-border/70 bg-card/55 px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold">{titre}</span>
        <span className="font-mono text-[11.5px] text-muted-foreground">
          {suite ? t('kinePrevu.semaineDu', { date }) : t('kinePrevu.aPartirDu', { date })}
        </span>
      </div>
      {seances.length > 0 && (
        <ul className="mt-2 grid gap-1 text-[13px] leading-snug">
          {seances.map(s => (
            <li key={s.id} className="flex flex-wrap gap-x-2">
              <span className="font-medium">{s.name}</span>
              <span className="text-muted-foreground">
                {s.exercises.map(e => [e.name, e.sets && e.reps ? `${e.sets} × ${formatReps(e.reps, e.repsUnit)}` : null]
                  .filter(Boolean).join(' ')).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!pourLAthlete && (
        <p className="mt-1.5 text-[12px] text-muted-foreground">{suite ? t('kinePrevu.attendSuite') : t('kinePrevu.attend')}</p>
      )}
    </section>
  );
}

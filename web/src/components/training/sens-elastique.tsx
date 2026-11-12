import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

/** LE SENS DE L'ÉLASTIQUE (FRE-266) — à côté de la case Assist., dès qu'un
 *  élastique y est : il AIDE (défaut) ou il RÉSISTE. Un clic bascule. */
export function SensElastique({ resiste, onChange, disabled }: {
  resiste: boolean; onChange: (resiste: boolean) => void; disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <button type="button" disabled={disabled} aria-pressed={resiste}
      aria-label={t('session.sensElastique', { sens: t(resiste ? 'session.elastiqueResiste' : 'session.elastiqueAide') })}
      onClick={() => onChange(!resiste)}
      className={cn(
        'h-7 shrink-0 rounded-md border px-1.5 text-[11px] font-medium transition-colors disabled:opacity-60',
        resiste ? 'border-gold/50 bg-gold/15 text-gold' : 'border-border text-muted-foreground hover:text-foreground',
      )}>
      {t(resiste ? 'session.elastiqueResiste' : 'session.elastiqueAide')}
    </button>
  );
}

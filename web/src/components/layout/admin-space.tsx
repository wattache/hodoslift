import { ListChecks, Shield, Users, type LucideIcon } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { useStructure } from '@/api/hooks/use-structure-choisie';
import { cn } from '@/lib/utils';

interface Onglet { to: string; end?: boolean; labelKey: string; icon: LucideIcon }

/** Les onglets de l'Admin — la même barre que l'espace athlète, pour qu'une
 *  section de plus se voie au lieu de se cacher derrière un lien. */
const ONGLETS: Onglet[] = [
  { to: '/admin', end: true, labelKey: 'adminEspace.equipe', icon: Users },
  { to: '/admin/variantes', labelKey: 'adminEspace.variantes', icon: ListChecks },
];

/** Les deux onglets pour l'admin de la plateforme comme pour celui d'UNE
 *  structure (FRE-265) : il compose son équipe et règle ses variantes. Ce que
 *  brokkr garde à la plateforme, c'est `views/admin.tsx` qui ne le propose pas. */
export function AdminSpace() {
  const { t } = useTranslation();
  const { courante } = useStructure();
  const onglets = ONGLETS;

  return (
    <div className="flex flex-col gap-4">
      <div className="mx-auto w-full max-w-6xl overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center gap-3 px-4 pb-1 pt-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/10 text-gold">
            <Shield className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold uppercase tracking-wide">{t('adminEspace.titre')}</h1>
            {courante && <p className="text-[11px] text-muted-foreground">{courante.nom}</p>}
          </div>
        </div>
        <nav className="flex px-1 sm:gap-1 sm:px-2" aria-label={t('adminEspace.navigation')}>
          {onglets.map(o => (
            <NavLink key={o.to} to={o.to} end={o.end} className="min-w-0 flex-1 basis-0 sm:flex-none">
              {({ isActive }) => (
                <span className={cn(
                  'flex h-full min-h-11 flex-col items-center justify-center gap-1 border-b-2 border-transparent px-1 py-1.5 text-center text-[11px] font-medium leading-tight text-muted-foreground transition-colors hover:text-foreground',
                  'sm:flex-row sm:gap-1.5 sm:whitespace-nowrap sm:px-3 sm:py-2.5 sm:text-sm',
                  isActive && 'border-gold text-gold',
                )}>
                  <o.icon className={cn('h-4 w-4 shrink-0', isActive && 'text-gold')} />
                  {t(o.labelKey)}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </div>
      <Outlet />
    </div>
  );
}

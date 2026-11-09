import { useMemo, useState } from 'react';
import { Check, ChevronLeft, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

import { useLibrary } from '@/api/hooks/use-library';
import { useMe } from '@/api/hooks/use-me';
import { useStructure } from '@/api/hooks/use-structure-choisie';
import { usePoserVariantesComptees, useVariantesComptees } from '@/api/hooks/use-variantes-comptees';
import type { VariantesComptees } from '@/api/types';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Mouvement = VariantesComptees['mouvements'][number];

/** Les variantes qui comptent pour les records, par mouvement, dans la structure
 *  sélectionnée (FRE-264). Une ligne sans variante compte toujours ; cocher une
 *  variante la fait compter aussi.
 *
 *  Les variantes proposées sont celles de la bibliothèque de la structure, plus
 *  celles déjà cochées qui n'y sont plus : une règle ne perd pas en silence ce
 *  qu'elle porte. */
export function AdminVariantesView() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const isAdmin = !!me?.isAdmin;
  const { courante } = useStructure();
  const slug = courante?.slug ?? null;
  const { data: regle, isLoading, isError } = useVariantesComptees(slug, isAdmin);
  const { data: bibliotheque } = useLibrary();
  const poser = usePoserVariantesComptees(slug);
  const [recherche, setRecherche] = useState('');

  const proposees = useMemo(
    () => (bibliotheque?.variantes ?? []).map(v => v.name),
    [bibliotheque],
  );

  const basculer = (m: Mouvement, variante: string) => {
    const variantes = m.variantes.includes(variante)
      ? m.variantes.filter(v => v !== variante)
      : [...m.variantes, variante];
    poser.mutate({ mouvements: [{ mouvement: m.mouvement, variantes }] }, {
      onError: () => toast.error(t('adminVariantes.echec')),
    });
  };

  const q = recherche.trim().toUpperCase();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <Link to="/admin" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> {t('adminVariantes.retour')}
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold uppercase tracking-wide">
          {t('adminVariantes.titre')} <span className="text-gold">· {courante?.nom}</span>
        </h1>
        <p className="text-sm text-muted-foreground">{t('adminVariantes.explication')}</p>
      </header>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={recherche} onChange={e => setRecherche(e.target.value)}
               placeholder={t('adminVariantes.filtrer')} aria-label={t('adminVariantes.filtrer')}
               className="h-11 pl-10 text-sm" />
      </div>

      {!isAdmin ? (
        <p className="rounded-xl border border-dashed border-border bg-card/40 p-10 text-center text-sm text-muted-foreground">
          {t('adminVariantes.reserve')}
        </p>
      ) : isError ? (
        <p className="rounded-xl border border-dashed border-border bg-card/40 p-10 text-center text-sm text-muted-foreground">
          {t('admin.donneesIndisponibles')}
        </p>
      ) : isLoading || !regle ? null : (
        <ul className="flex flex-col gap-3">
          {regle.mouvements.map(m => {
            const options = [...new Set([...proposees, ...m.variantes])].sort((a, b) => a.localeCompare(b));
            const visibles = q ? options.filter(o => o.includes(q)) : options;
            return (
              <li key={m.mouvement} className="rounded-xl border border-border bg-card p-4">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <h2 className="font-display text-sm font-bold uppercase tracking-[0.12em]">{m.mouvement}</h2>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {t('adminVariantes.cochees', { count: m.variantes.length })}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {visibles.map(v => {
                    const cochee = m.variantes.includes(v);
                    return (
                      <button key={v} type="button" aria-pressed={cochee} disabled={poser.isPending}
                        onClick={() => basculer(m, v)}
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors disabled:opacity-60',
                          cochee ? 'border-gold/50 bg-gold/15 text-gold' : 'border-border text-muted-foreground hover:text-foreground',
                        )}>
                        {cochee && <Check className="h-3 w-3" />} {v}
                      </button>
                    );
                  })}
                  {visibles.length === 0 && (
                    <span className="text-xs text-muted-foreground">{t('adminVariantes.aucune')}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

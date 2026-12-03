import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Search, Video, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { LibraryCategory, LibraryEntry } from '@/api/types';
import { useCreateLibraryEntry, useLibrary, usePatchLibraryEntry, usePoserLaVideo } from '@/api/hooks/use-library';
import { useMe } from '@/api/hooks/use-me';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toastSaveError } from '@/lib/save-error';

/** Bibliothèque — modèle unifié brokkr : une entrée par (catégorie, nom), tout
 *  partagé. Les « exercices » se répartissent en trois onglets : les lifts de
 *  compétition (`competition`), le renforcement du coach, et les exercices du
 *  kiné. `supports` relie un renforcement aux mouvements principaux qu'il sert.
 *
 *  ⚠️ UN EXERCICE DIT À QUI IL SERT (`domaine`, brokkr) : au coach, au kiné seul,
 *  ou aux deux. « Renforcement » montre ceux du coach et les partagés ; « Kiné »,
 *  ceux du kiné et les partagés. Un exercice partagé est donc dans les deux
 *  onglets, et un exercice très spécifique du kiné n'est que dans le sien. */

type TabId = 'competition' | 'renforcement' | 'kine' | 'variantes' | 'tempos' | 'formats' | 'assistances';
type Domaine = NonNullable<LibraryEntry['domaine']>;

const TABS: { id: TabId; labelKey: string; category: LibraryCategory }[] = [
  { id: 'competition', labelKey: 'library.competition', category: 'exercices' },
  { id: 'renforcement', labelKey: 'library.accessory', category: 'exercices' },
  { id: 'kine', labelKey: 'library.kine', category: 'exercices' },
  { id: 'variantes', labelKey: 'library.variants', category: 'variantes' },
  { id: 'tempos', labelKey: 'library.tempos', category: 'tempos' },
  { id: 'formats', labelKey: 'library.formats', category: 'formats' },
  { id: 'assistances', labelKey: 'library.assistances', category: 'assistances' },
];

function entriesOf(tab: TabId, lib: Partial<Record<LibraryCategory, LibraryEntry[]>>): LibraryEntry[] {
  if (tab === 'competition') return (lib.exercices ?? []).filter(e => e.competition);
  if (tab === 'renforcement') return (lib.exercices ?? []).filter(e => !e.competition && e.domaine !== 'kine');
  if (tab === 'kine') return (lib.exercices ?? []).filter(e => !e.competition && (e.domaine === 'kine' || e.domaine === 'les_deux'));
  const cat = TABS.find(t => t.id === tab)!.category;
  return lib[cat] ?? [];
}

export function LibraryView() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { data: library } = useLibrary();
  const createEntry = useCreateLibraryEntry();
  const patchEntry = usePatchLibraryEntry();
  const poserLaVideo = usePoserLaVideo();

  // Qui n'est QUE kiné arrive sur ses exercices ; les autres, sur les lifts.
  const [ongletChoisi, setTab] = useState<TabId | null>(null);
  const tab: TabId = ongletChoisi ?? (me?.isKine && !me?.isCoach ? 'kine' : 'competition');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<{ name: string; supports: string[] } | null>(null);

  const lib: Partial<Record<LibraryCategory, LibraryEntry[]>> = library ?? {};
  // Le staff de la structure, coach ou kiné (FRE-247, `require_staff`) — ou
  // l'admin, qui entretient celle qu'il regarde sans forcément en être.
  const canWrite = !!me?.isCoach || !!me?.isKine || !!me?.isAdmin;
  const compLifts = useMemo(() => (lib.exercices ?? []).filter(e => e.competition).map(e => e.name), [lib.exercices]);
  const nomsDeVariantes = useMemo(() => (lib.variantes ?? []).map(e => e.name), [lib.variantes]);

  const onError = toastSaveError;

  const saveDraft = () => {
    if (!draft || !draft.name.trim()) return;
    const meta = TABS.find(o => o.id === tab)!;
    createEntry.mutate(
      {
        category: meta.category,
        name: draft.name.trim(),
        ...(meta.category === 'exercices' ? { competition: tab === 'competition' } : {}),
        ...(tab === 'renforcement' && draft.supports.length ? { supports: draft.supports } : {}),
        // Créé dans l'onglet du kiné, il est au kiné ; il se partage ensuite d'un clic.
        ...(tab === 'kine' ? { domaine: 'kine' as const } : {}),
      },
      { onError },
    );
    setDraft(null);
  };

  const counts = Object.fromEntries(TABS.map(o => [o.id, entriesOf(o.id, lib).length])) as Record<TabId, number>;
  const items = entriesOf(tab, lib).filter(e => !q || e.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div className="flex items-center justify-end">
        {canWrite && !draft && (
          <Button size="sm" className="h-8 bg-gold text-gold-foreground hover:bg-gold/90" onClick={() => setDraft({ name: '', supports: [] })}>
            <Plus className="h-3.5 w-3.5" /> {t('library.newItem')}
          </Button>
        )}
      </div>

      {draft && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {t(TABS.find(o => o.id === tab)?.labelKey ?? '')}
          </span>
          <Input
            value={draft.name}
            onChange={e => setDraft(d => d && { ...d, name: e.target.value })}
            placeholder={t('library.nomPlaceholder')}
            className="h-8 flex-1 min-w-[160px] text-sm"
            autoFocus
            onKeyDown={e => { if (e.key === 'Enter') saveDraft(); }}
          />
          {tab === 'renforcement' && (
            <SupportsSelector
              lifts={compLifts}
              supports={draft.supports}
              onChange={supports => setDraft(d => d && { ...d, supports })}
            />
          )}
          <Button size="sm" className="h-8 bg-gold text-gold-foreground hover:bg-gold/90" onClick={saveDraft}>{t('library.creer')}</Button>
          <Button size="sm" variant="ghost" className="h-8" onClick={() => setDraft(null)}>{t('common.annuler')}</Button>
        </div>
      )}

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={t('library.search')}
          className="h-9 pl-9 text-sm"
        />
      </div>

      <div className="flex flex-wrap gap-1 rounded-xl border border-border/80 bg-card p-1 shadow-[0_12px_32px_rgba(0,0,0,0.14)]">
        {TABS.map(onglet => (
          <button
            key={onglet.id}
            type="button"
            onClick={() => setTab(onglet.id)}
            className={cn(
              'flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              tab === onglet.id
                ? 'bg-gold text-gold-foreground shadow'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {t(onglet.labelKey)}
            <span className={cn(
              'rounded-full px-1.5 py-0.5 font-mono text-[11px] tabular-nums',
              tab === onglet.id ? 'bg-gold-foreground/10 text-gold-foreground' : 'bg-muted text-muted-foreground',
            )}>
              {counts[onglet.id]}
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            {t('library.aucunElement')}
          </div>
        )}
        {items.map(e => (
          <EntryCard
            key={e.id}
            entry={e}
            showSupports={tab === 'renforcement'}
            showDomaine={tab === 'renforcement' || tab === 'kine'}
            showVideos={TABS.find(o => o.id === tab)!.category === 'exercices'}
            variantes={nomsDeVariantes}
            onVideo={(variantes, url) => poserLaVideo.mutate({ id: e.id, variantes, url }, { onError })}
            lifts={compLifts}
            canWrite={canWrite}
            onRename={name => patchEntry.mutate({ id: e.id, patch: { name } }, { onError })}
            onDomaine={domaine => patchEntry.mutate({ id: e.id, patch: { domaine } }, { onError })}
            onSupports={supports => patchEntry.mutate({ id: e.id, patch: { supports } }, { onError })}
          />
        ))}
      </div>
    </div>
  );
}

function EntryCard({ entry, showSupports, showDomaine, showVideos, variantes, lifts, canWrite, onRename, onSupports, onDomaine, onVideo }: {
  entry: LibraryEntry;
  showSupports: boolean;
  showDomaine: boolean;
  showVideos: boolean;
  variantes: string[];
  onVideo: (variantes: string[], url: string | null) => void;
  lifts: string[];
  canWrite: boolean;
  onRename: (name: string) => void;
  onSupports: (supports: string[]) => void;
  onDomaine: (domaine: Domaine) => void;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState<string | null>(null);

  const commitRename = () => {
    const name = (renaming ?? '').trim();
    if (name && name !== entry.name) onRename(name);
    setRenaming(null);
  };

  return (
    <div data-entree={entry.name} className="group rounded-lg border border-border/80 bg-card p-3 shadow-[0_10px_28px_rgba(0,0,0,0.12)] transition-colors hover:border-gold/40">
      <div className="mb-1 flex items-start justify-between gap-2">
        {renaming !== null ? (
          <span className="flex flex-1 items-center gap-1">
            <Input
              value={renaming}
              onChange={e => setRenaming(e.target.value)}
              className="h-7 text-sm"
              autoFocus
              onKeyDown={e => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setRenaming(null);
              }}
            />
            <button type="button" onClick={commitRename} title={t('common.valider')}>
              <Check className="h-3.5 w-3.5 text-success" />
            </button>
            <button type="button" onClick={() => setRenaming(null)} title={t('common.annuler')}>
              <X className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </span>
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{entry.name}</span>
              {canWrite && (
                <button
                  type="button"
                  title={t('common.rename')}
                  onClick={() => setRenaming(entry.name)}
                  className="opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <Pencil className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                </button>
              )}
            </span>
            {/* À QUI sert l'exercice se lit à côté de son nom ; ce qu'il SOUTIENT,
                plus bas, sous son titre. Deux notions, deux endroits, deux formes. */}
            {showDomaine && (
              <DomaineSelector domaine={entry.domaine ?? 'coach'} onChange={canWrite ? onDomaine : undefined} />
            )}
          </>
        )}
      </div>
      {showSupports && (
        <div className="mt-1.5">
          <p className="mb-1 text-[11px] text-muted-foreground">{t('library.soutient')}</p>
          <SupportsSelector
            lifts={lifts}
            supports={entry.supports ?? []}
            onChange={canWrite ? onSupports : undefined}
          />
        </div>
      )}
      {showVideos && (
        <VideosDeLExercice videos={entry.videos ?? []} variantes={variantes} onPoser={canWrite ? onVideo : undefined} />
      )}
    </div>
  );
}

/** LES VIDÉOS DE DÉMONSTRATION D'UN EXERCICE — une par combinaison de variantes.
 *
 *  ⚠️ PAR COUPLE (exercice, variantes), comme brokkr les tient : la vidéo d'un
 *  squat ne montre pas un squat pause. Une ligne de séance lit celle de son
 *  couple exact. « Sans variante » est une combinaison comme une autre. */
function VideosDeLExercice({ videos, variantes, onPoser }: {
  videos: NonNullable<LibraryEntry['videos']>;
  variantes: string[];
  onPoser?: (variantes: string[], url: string | null) => void;
}) {
  const { t } = useTranslation();
  const [brouillon, setBrouillon] = useState<{ url: string; variantes: string[] } | null>(null);
  const libelle = (v: string[]) => (v.length ? v.join(' + ') : t('library.video.sansVariante'));

  const poser = () => {
    if (!brouillon || !brouillon.url.trim() || !onPoser) return;
    onPoser(brouillon.variantes, brouillon.url.trim());
    setBrouillon(null);
  };

  return (
    <div className="mt-1.5 flex flex-col gap-1">
      {videos.map(video => (
        <div key={video.variantes.join('|')} className="flex items-center gap-1.5 text-[11px]">
          <a href={video.url} target="_blank" rel="noopener noreferrer" title={t('library.video.voir')}
             className="flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-gold hover:bg-gold/15">
            <Video className="h-3 w-3 shrink-0" />
            <span className="truncate">{libelle(video.variantes)}</span>
          </a>
          {onPoser && (
            <button type="button" title={t('library.video.retirer')} onClick={() => onPoser(video.variantes, null)}>
              <X className="h-3 w-3 text-muted-foreground hover:text-foreground" />
            </button>
          )}
        </div>
      ))}
      {onPoser && !brouillon && (
        <button type="button" onClick={() => setBrouillon({ url: '', variantes: [] })}
                className="flex w-fit items-center gap-1 rounded-md px-1 py-0.5 text-[11px] text-muted-foreground hover:text-foreground">
          <Plus className="h-3 w-3" /> {t('library.video.ajouter')}
        </button>
      )}
      {onPoser && brouillon && (
        <div className="flex flex-col gap-1.5 rounded-md border border-border/80 p-2">
          <Input
            value={brouillon.url}
            onChange={e => setBrouillon(b => b && { ...b, url: e.target.value })}
            placeholder={t('library.video.lien')}
            aria-label={t('library.video.lien')}
            className="h-7 text-xs"
            autoFocus
            onKeyDown={e => { if (e.key === 'Enter') poser(); if (e.key === 'Escape') setBrouillon(null); }}
          />
          <div className="flex flex-wrap items-center gap-1">
            {brouillon.variantes.map(v => (
              <button key={v} type="button" title={t('library.video.retirerLaVariante')}
                      onClick={() => setBrouillon(b => b && { ...b, variantes: b.variantes.filter(x => x !== v) })}
                      className="rounded-md border border-gold/35 bg-gold/15 px-1.5 py-0.5 text-[11px] font-semibold text-gold">
                {v} ×
              </button>
            ))}
            <select
              value=""
              aria-label={t('library.video.variante')}
              onChange={e => {
                const v = e.target.value;
                if (v) setBrouillon(b => b && (b.variantes.includes(v) ? b : { ...b, variantes: [...b.variantes, v] }));
              }}
              className="h-6 rounded-md border border-border/80 bg-transparent px-1 text-[11px] text-muted-foreground"
            >
              <option value="">{t('library.video.variante')}</option>
              {variantes.filter(v => !brouillon.variantes.includes(v)).map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1">
            <Button size="sm" className="h-6 bg-gold px-2 text-[11px] text-gold-foreground hover:bg-gold/90" onClick={poser}>
              {t('library.video.poser')}
            </Button>
            <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => setBrouillon(null)}>
              {t('common.annuler')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** À QUI SERT L'EXERCICE : un interrupteur à deux segments, « Renfo » et
 *  « Kiné », à côté du nom. Les deux allumés, il est partagé ; un seul, il n'est
 *  que dans cette liste-là.
 *  ⚠️ Il en reste toujours une : éteindre la dernière ne fait rien — un exercice
 *  qui ne sert à personne n'est pas un état de la bibliothèque. */
export function domaineApresBascule(domaine: Domaine, pastille: 'coach' | 'kine'): Domaine {
  const allumees = new Set<'coach' | 'kine'>(domaine === 'les_deux' ? ['coach', 'kine'] : [domaine]);
  if (allumees.has(pastille)) allumees.delete(pastille); else allumees.add(pastille);
  if (allumees.size === 0) return domaine;
  return allumees.size === 2 ? 'les_deux' : [...allumees][0];
}

function DomaineSelector({ domaine, onChange }: { domaine: Domaine; onChange?: (domaine: Domaine) => void }) {
  const { t } = useTranslation();
  return (
    <div className="inline-flex shrink-0 overflow-hidden rounded-md border border-border/80" title={t('library.domaine.aide')}>
      {(['coach', 'kine'] as const).map((pastille, rang) => {
        const active = domaine === pastille || domaine === 'les_deux';
        return (
          <button
            key={pastille}
            type="button"
            aria-pressed={active}
            disabled={!onChange}
            onClick={() => {
              const suivant = domaineApresBascule(domaine, pastille);
              if (onChange && suivant !== domaine) onChange(suivant);
            }}
            className={cn(
              'px-2 py-0.5 text-[11px] font-semibold transition-colors',
              rang > 0 && 'border-l border-border/80',
              active ? 'bg-gold/15 text-gold' : 'text-muted-foreground',
              onChange && !active && 'hover:text-foreground',
            )}
          >
            {t(`library.domaine.${pastille}`)}
          </button>
        );
      })}
    </div>
  );
}

/** Sélecteur des mouvements principaux qu'un renforcement supporte
 *  (`supports` = noms de lifts de compétition, texte libre côté serveur). */
function SupportsSelector({ lifts, supports, onChange }: {
  lifts: string[];
  supports: string[];
  onChange?: (supports: string[]) => void;
}) {
  const toggle = (name: string) => {
    if (!onChange) return;
    onChange(supports.includes(name) ? supports.filter(s => s !== name) : [...supports, name]);
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      {lifts.map(name => {
        const active = supports.includes(name);
        return (
          <button
            key={name}
            type="button"
            title={name}
            onClick={() => toggle(name)}
            disabled={!onChange}
            className={cn(
              'rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors',
              active
                ? 'border-gold/35 bg-gold/15 text-gold'
                : 'border-border/80 bg-muted/20 text-muted-foreground',
              onChange && !active && 'hover:border-gold/25 hover:text-foreground',
            )}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}

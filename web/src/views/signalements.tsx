import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { HeartPulse } from 'lucide-react';
import type { TFunction } from 'i18next';

import { usePatients, useRangerLeSuivi } from '@/api/hooks/use-pole-sante';
import { useSignalements } from '@/api/hooks/use-signalements';
import { useAthleteSelection } from '@/lib/athlete-selection';
import { todayIso } from '@/lib/dates';
import { daysBetween, formatLong, formatShort } from '@/lib/dates-ui';
import { couleurDIntensite } from '@/lib/douleurs/intensite';
import { libelleDExercice } from '@/lib/douleurs/libelles';
import { toastSaveError } from '@/lib/save-error';
import type { Patient, Signalement } from '@/api/types';
import { cn } from '@/lib/utils';

/** LE PÔLE SANTÉ — « qui a mal en ce moment, et qui je suis ».
 *
 *  TROIS LISTES, UNE À LA FOIS : les signalements, les suivis en cours, les
 *  suivis terminés. Des onglets à gauche, la liste en pleine largeur, et les
 *  MÊMES colonnes dans les trois — deux cadres côte à côte de hauteurs
 *  différentes laissaient un vide que personne ne s'expliquait.
 *
 *  COACH ET KINÉ y lisent chacun LEURS athlètes : c'est le lien qui décide côté
 *  serveur. Les deux onglets de patients sont au KINÉ — brokkr ne rend des
 *  patients qu'à celui qui en suit.
 *
 *  ⚠️ « SUIVI TERMINÉ » RANGE, IL NE RETIRE RIEN : le patient change d'onglet,
 *  son kiné garde ses accès, et son signalement paraît encore — avec sa puce.
 */

/** Le repère de l'écran guichet : une intensité forte se voit sans lire. */
export function tonIntensite(valeur: unknown, max: number): string {
  if (typeof valeur !== 'number') return 'text-muted-foreground';
  const part = valeur / max;
  if (part >= 0.7) return 'text-destructive';
  if (part >= 0.4) return 'text-[var(--serie-poids)]';
  return 'text-muted-foreground';
}

type Onglet = 'signalements' | 'enCours' | 'termines';

/** ⚠️ LES MÊMES COLONNES DANS LES TROIS LISTES : nom, intensité, détail, séances
 *  kiné, puis la puce ou l'interrupteur. Au téléphone la ligne se replie — le
 *  détail passe dessous. */
const COLONNES = 'lg:grid lg:grid-cols-[150px_48px_minmax(0,1fr)_110px_120px] lg:gap-x-4 '
  + '2xl:grid-cols-[180px_56px_minmax(0,1fr)_170px_120px]';

/** « aujourd'hui », « hier », « il y a 4 jours » — la fraîcheur d'une note. */
function ilYA(jour: string, t: TFunction): string {
  const ecart = daysBetween(jour, todayIso());
  if (ecart <= 0) return t('poleSante.aujourdhui');
  return ecart === 1 ? t('poleSante.hier') : t('poleSante.ilYA', { count: ecart });
}

function Rangee({ nom, onOuvrir, intensite, detail, seances, fin }: {
  nom: string;
  /** Absent : le nom n'ouvre rien — une fiche que la sélection ne connaît pas. */
  onOuvrir?: () => void;
  intensite?: number;
  detail: string;
  /** Absent (et non vide) : la liste n'a pas de séances à montrer, et le détail
   *  prend la place de leur colonne. */
  seances?: ReactNode;
  fin?: ReactNode;
}) {
  return (
    <li className={cn('flex min-h-13 flex-wrap items-center gap-x-3 border-t border-border py-1.5 lg:py-0', COLONNES)}>
      {onOuvrir ? (
        // `flex items-center` : au doigt le lien fait 44 px de haut, et son texte
        // reste sur la ligne de l'intensité au lieu de monter en tête.
        <Link to="/kine" onClick={onOuvrir}
              className="flex min-w-0 flex-1 items-center text-sm font-semibold text-foreground hover:text-gold lg:flex-none">
          <span className="truncate">{nom}</span>
        </Link>
      ) : (
        <span className="min-w-0 flex-1 truncate text-sm font-semibold lg:flex-none">{nom}</span>
      )}
      <span className="font-mono text-sm font-medium tabular-nums empty:hidden lg:empty:block"
            style={intensite != null ? { color: couleurDIntensite(intensite) } : undefined}>
        {intensite != null && `${intensite}/10`}
      </span>
      <span className={cn('order-last basis-full truncate text-sm text-muted-foreground empty:hidden lg:order-none lg:basis-auto lg:empty:block',
                          seances === undefined && 'lg:col-span-2')}>
        {detail}
      </span>
      {seances !== undefined && (
        <span className="font-mono text-sm tabular-nums empty:hidden lg:empty:block">{seances}</span>
      )}
      <span className="flex items-center justify-end empty:hidden lg:empty:flex">{fin}</span>
    </li>
  );
}

function Interrupteur({ coche, libelle, onChange }: { coche: boolean; libelle: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={coche} aria-label={libelle} onClick={() => onChange(!coche)}
            className="group flex h-12 w-12 items-center justify-end">
      <span className={cn('flex h-6 w-[42px] items-center rounded-full p-[3px] transition-colors',
                          coche ? 'justify-end bg-gold' : 'justify-start bg-muted')}>
        <span className={cn('h-[18px] w-[18px] rounded-full', coche ? 'bg-gold-foreground' : 'bg-muted-foreground')} />
      </span>
    </button>
  );
}

function detailDuSignalement(s: Signalement, t: TFunction): string {
  return s.douleurs.map(d => [
    d.nom,
    // « ÇA REVIENT » : ce qui distingue une gêne d'un jour d'une douleur qui
    // s'installe. Le compte vient du serveur.
    d.recurrente ? t('douleurs.recurrente', { count: d.logs }) : null,
    d.commentaire,
    ...d.exercices.map(e => `${t('douleurs.sur')} ${libelleDExercice(e)}`),
  ].filter(Boolean).join(' · ')).join(' — ');
}

function detailDuPatient(p: Patient, t: TFunction): string {
  return [
    p.douleur && `${p.douleur.nom} · ${ilYA(p.douleur.date, t)}`,
    p.suiviTermineLe && t('poleSante.termineLe', { date: formatShort(p.suiviTermineLe.slice(0, 10)) }),
  ].filter(Boolean).join(' · ');
}

const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function SignalementsView() {
  const { t } = useTranslation();
  const [onglet, setOnglet] = useState<Onglet>('signalements');
  const [jours, setJours] = useState<7 | 30 | 90>(30);
  const [recherche, setRecherche] = useState('');
  const { data: signalements = [], isLoading } = useSignalements(jours);
  const { data: patients = [] } = usePatients();
  const ranger = useRangerLeSuivi();
  const sel = useAthleteSelection();

  // Cliquer un nom OUVRE cet athlète, puis va sur son suivi. Sans la sélection,
  // /kine afficherait l'athlète précédemment choisi — un écran qui répond à côté.
  const ouvrir = (athleteId: string) => {
    const cible = sel.athletes.find(a => a.id === athleteId);
    return cible ? () => sel.setSelectedId(cible.id) : undefined;
  };

  const parJour = useMemo(() => {
    const groupes = new Map<string, Signalement[]>();
    for (const s of signalements) {
      const liste = groupes.get(s.date);
      if (liste) liste.push(s);
      else groupes.set(s.date, [s]);
    }
    return [...groupes.entries()];
  }, [signalements]);

  const enCours = useMemo(() => patients.filter(p => !p.suiviTermineLe), [patients]);
  const termines = useMemo(() => patients.filter(p => p.suiviTermineLe), [patients]);
  // Les onglets de patients sont au kiné : celui qui en suit, ou qui pourrait.
  const aDesPatients = Boolean(sel.me?.isKine) || patients.length > 0;
  const onglets: { cle: Onglet; nombre: number }[] = [
    { cle: 'signalements', nombre: signalements.length },
    ...(aDesPatients ? [{ cle: 'enCours' as const, nombre: enCours.length },
                        { cle: 'termines' as const, nombre: termines.length }] : []),
  ];
  const liste = onglet === 'enCours' ? enCours : termines;
  const visibles = liste.filter(p => sansAccent(`${p.firstName} ${p.lastName}`).includes(sansAccent(recherche)));

  const changer = (cle: Onglet) => { setOnglet(cle); setRecherche(''); };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <HeartPulse className="h-5 w-5 text-[var(--serie-poids)]" />
        {t('poleSante.titre')}
      </h1>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
        <div role="tablist" aria-label={t('poleSante.sections')}
             className="flex overflow-hidden rounded-lg border border-border lg:w-56 lg:shrink-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:rounded-none lg:border-0">
          {onglets.map(({ cle, nombre }) => (
            <button key={cle} type="button" role="tab" id={`onglet-${cle}`} aria-selected={onglet === cle}
                    aria-controls="panneau-pole-sante" onClick={() => changer(cle)}
                    className={cn(
                      'flex h-12 min-w-0 flex-1 items-center justify-center gap-2 border-r border-border px-2 text-sm last:border-r-0',
                      'lg:flex-none lg:justify-between lg:rounded-lg lg:border-r-0 lg:px-3.5',
                      onglet === cle ? 'bg-gold/15 font-semibold text-gold' : 'text-muted-foreground hover:text-foreground')}>
              <span className="truncate lg:hidden">{t(`poleSante.onglets.${cle}Court`)}</span>
              <span className="hidden truncate lg:inline">{t(`poleSante.onglets.${cle}`)}</span>
              <span className="font-mono text-[13px] font-normal tabular-nums">{nombre}</span>
            </button>
          ))}
        </div>

        <section id="panneau-pole-sante" role="tabpanel" aria-labelledby={`onglet-${onglet}`}
                 className="min-w-0 flex-1 rounded-xl border border-border bg-card px-4 pb-2 lg:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <h2 className="text-base font-semibold uppercase tracking-tight text-gold">
              {t(`poleSante.onglets.${onglet}`)}
            </h2>
            {onglet === 'signalements' ? (
              <div className="flex overflow-hidden rounded-lg border border-border">
                {([7, 30, 90] as const).map(n => (
                  <button key={n} type="button" onClick={() => setJours(n)} aria-pressed={jours === n}
                          className={cn('h-11 border-r border-border px-4 text-sm last:border-r-0',
                                        jours === n ? 'bg-gold/15 font-semibold text-gold'
                                                    : 'text-muted-foreground hover:text-foreground')}>
                    {n} j
                  </button>
                ))}
              </div>
            ) : (
              <input type="search" value={recherche} onChange={e => setRecherche(e.target.value)}
                     placeholder={t('poleSante.chercher')} aria-label={t('poleSante.chercher')}
                     // 16 px minimum : en dessous, iOS zoome à la mise au point.
                     className="h-11 w-full rounded-lg border border-border bg-background px-3.5 text-base sm:w-72" />
            )}
          </div>

          {onglet === 'signalements' ? (
            isLoading ? (
              <p className="border-t border-border py-4 text-sm text-muted-foreground">{t('common.loading')}</p>
            ) : parJour.length === 0 ? (
              // Un vide qui se LIT comme une bonne nouvelle, pas comme une panne.
              <p className="border-t border-border py-4 text-sm text-muted-foreground">{t('signalements.aucun')}</p>
            ) : (
              parJour.map(([date, lignes]) => (
                <section key={date}>
                  <h3 className="border-t border-border pb-1.5 pt-3.5 font-mono text-[13px] tabular-nums text-muted-foreground">
                    <time dateTime={date}>{formatLong(date)}</time>
                  </h3>
                  <ul>
                    {lignes.map(s => (
                      <Rangee key={`${s.athleteId}:${s.date}`}
                              nom={`${s.firstName} ${s.lastName}`} onOuvrir={ouvrir(s.athleteId)}
                              // La plus forte en tête : c'est l'ordre du serveur.
                              intensite={s.douleurs[0]?.intensite}
                              detail={detailDuSignalement(s, t)}
                              fin={s.suiviKineTermine && (
                                <span className="rounded-full border border-border px-2.5 py-0.5 text-[13px] text-muted-foreground">
                                  {t('poleSante.suiviTermine')}
                                </span>
                              )} />
                    ))}
                  </ul>
                </section>
              ))
            )
          ) : (
            <>
              <div aria-hidden className={cn('hidden min-h-9 items-center border-t border-border py-1.5 text-[13px] leading-tight text-muted-foreground', COLONNES)}>
                <span>{t('poleSante.colonnes.athlete')}</span>
                <span>{t('poleSante.colonnes.douleur')}</span>
                <span />
                <span>{onglet === 'enCours' && t('poleSante.colonnes.seances')}</span>
                <span className="text-right">{t('poleSante.colonnes.suivi')}</span>
              </div>
              <ul>
                {visibles.map(p => {
                  const nom = `${p.firstName} ${p.lastName}`;
                  const s = p.seancesKine;
                  return (
                    <Rangee key={p.athleteId} nom={nom} onOuvrir={ouvrir(p.athleteId)}
                            intensite={p.douleur?.intensite} detail={detailDuPatient(p, t)}
                            seances={p.suiviTermineLe ? undefined : (s ? (
                              <span className={s.faites === s.prevues ? 'text-success' : undefined}
                                    title={t('poleSante.colonnes.seances')}>
                                <span className="lg:hidden">{t('poleSante.seancesCourt', s)}</span>
                                <span className="hidden lg:inline">{s.faites}/{s.prevues}</span>
                              </span>
                            ) : <span className="hidden text-muted-foreground lg:inline">—</span>)}
                            fin={<Interrupteur coche={!p.suiviTermineLe}
                                               libelle={t('poleSante.suiviEnCoursPour', { nom })}
                                               onChange={v => ranger.mutate(
                                                 { athleteId: p.athleteId, termine: !v }, { onError: toastSaveError })} />} />
                  );
                })}
              </ul>
              {visibles.length === 0 && (
                <p className="border-t border-border py-4 text-sm text-muted-foreground">
                  {recherche ? t('poleSante.personne')
                    : t(onglet === 'enCours' ? 'poleSante.aucunEnCours' : 'poleSante.aucunTermine')}
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

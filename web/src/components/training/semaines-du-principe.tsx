import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Principle, RegleDeSemaine } from '@/api/types';
import { nombre } from '@/lib/objectif-depuis-ligne';
import {
  arrondiAuDisque, avecLaRegle, pasDeDisque, regleDeLaSemaine, semaineDuPic, semainesProjetees,
  type SemaineProjetee,
} from '@/lib/regles-par-semaine';
import { cn } from '@/lib/utils';

const virgule = (v: string | number) => String(v).replace('.', ',');

/** LES SEMAINES D'UN PRINCIPE, ET SES EXCEPTIONS (FRE-272) — S1 à SN telles que la
 *  génération les produirait sur le prescrit. Cliquer une semaine (S2 et
 *  suivantes) y pose ou retire une exception : ses séries, ou sa charge en
 *  pourcentage de la semaine d'avant. Rien n'est écrit ailleurs que dans la trame. */
export function SemainesDuPrincipe({ p, semaines, disques, onRegles }: {
  p: Principle; semaines: number; disques: readonly number[];
  onRegles: (regles: RegleDeSemaine[]) => void;
}) {
  const { t } = useTranslation();
  const [ouverte, setOuverte] = useState<number | null>(null);
  const projetees = semainesProjetees(p, semaines, disques);
  if (!projetees || semaines < 2) return null;
  const pic = semaineDuPic(p, semaines);
  const departNegatif = (nombre(projetees[0].weight) ?? 0) < 0;
  const semaine = ouverte !== null && ouverte <= semaines ? ouverte : null;

  return (
    <div className="basis-full space-y-1.5" data-semaines>
      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
        {projetees.map(s => (
          <Pastille key={s.semaine} s={s} reps={p.reps} pic={pic < semaines && s.semaine === pic}
                    ouverte={s.semaine === semaine}
                    onClick={s.semaine > 1 ? () => setOuverte(s.semaine === semaine ? null : s.semaine) : undefined} />
        ))}
      </div>
      {departNegatif && <p className="text-[11px] text-warning">{t('base.departNegatif')}</p>}
      {semaine !== null && (
        <Exception key={semaine} p={p} semaine={semaine} projetees={projetees} disques={disques}
                   onRegles={onRegles} onFermer={() => setOuverte(null)} />
      )}
    </div>
  );
}

function Pastille({ s, reps, pic, ouverte, onClick }: {
  s: SemaineProjetee; reps: string | null; pic: boolean; ouverte: boolean; onClick?: () => void;
}) {
  const { t } = useTranslation();
  const exception = !!s.regle;
  const etiquettes = [
    s.regle?.sets != null ? t('base.regleSeries', { count: s.regle.sets }) : null,
    s.regle?.loadPercent != null ? t('base.reglePourcent', { pct: s.regle.loadPercent, n: s.semaine - 1 }) : null,
    pic ? t('base.pic') : null,
  ].filter(Boolean);
  const contenu = (
    <>
      <span className={cn('text-[11px] font-semibold', exception ? 'text-gold' : 'text-muted-foreground')}>
        {s.semaine === 1 ? t('base.semaineDeTrame') : `S${s.semaine}`}
      </span>
      <span className="font-mono text-[11px] text-foreground/80">{s.sets || '—'}×{reps || '—'}</span>
      <span className="font-mono text-xs font-semibold" data-charge>{s.weight !== null ? `${virgule(s.weight)}${nombre(s.weight) !== null ? ' kg' : ''}` : '—'}</span>
      {etiquettes.length > 0 && <span className="text-[10px] leading-tight text-muted-foreground">{etiquettes.join(' · ')}</span>}
      {onClick && !exception && (
        <span className="text-[10px] text-gold opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {t('base.ajouterException')}
        </span>
      )}
    </>
  );
  const cls = cn('group flex min-w-[76px] flex-col items-start gap-0.5 rounded-md border px-2 py-1 text-left',
    exception ? 'border-gold/60 bg-gold/10' : 'border-border bg-background/60',
    ouverte && 'ring-1 ring-gold');
  if (!onClick) return <div className={cls} data-semaine={s.semaine}>{contenu}</div>;
  return (
    <button type="button" onClick={onClick} aria-expanded={ouverte} data-semaine={s.semaine}
            aria-label={t('base.exceptionDeLaSemaine', { n: s.semaine })}
            className={cn(cls, 'hover:border-gold/60')}>
      {contenu}
    </button>
  );
}

function Exception({ p, semaine, projetees, disques, onRegles, onFermer }: {
  p: Principle; semaine: number; projetees: SemaineProjetee[]; disques: readonly number[];
  onRegles: (regles: RegleDeSemaine[]) => void; onFermer: () => void;
}) {
  const { t } = useTranslation();
  const regle = regleDeLaSemaine(p, semaine);
  const avant = projetees[semaine - 2];
  const apres = projetees[semaine - 1];
  const chargeAvant = nombre(avant.weight);
  const [enPourcent, setEnPourcent] = useState(regle?.loadPercent != null);
  // ⚠️ La saisie vit ici tant qu'elle n'est pas une règle valide : brokkr refuse
  // une règle hors bornes, et la trame part par la file hors ligne.
  const [pctTape, setPctTape] = useState(regle?.loadPercent != null ? String(regle.loadPercent) : '');
  const [seriesTapees, setSeriesTapees] = useState(regle?.sets != null ? String(regle.sets) : '');

  const ecrire = (sets: number | null, loadPercent: number | null) =>
    onRegles(avecLaRegle(p.weekRules ?? [], semaine, { sets, loadPercent }));
  const entier = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v) : null);
  const series = entier(seriesTapees);
  const seriesValides = series !== null && series >= 1 && series <= 50 ? series : null;
  const pct = entier(pctTape);
  const pctValide = enPourcent && pct !== null && pct >= 1 && pct <= 100 ? pct : null;
  const pctHorsBornes = enPourcent && pctTape.trim() !== '' && pctValide === null;

  const saisirSeries = (v: string) => {
    setSeriesTapees(v);
    const n = entier(v);
    if (v.trim() === '' || (n !== null && n >= 1 && n <= 50)) ecrire(v.trim() === '' ? null : n, regle?.loadPercent ?? null);
  };
  const saisirPct = (v: string) => {
    setPctTape(v);
    const n = entier(v);
    if (v.trim() === '' || (n !== null && n >= 1 && n <= 100)) ecrire(regle?.sets ?? null, v.trim() === '' ? null : n);
  };
  const choisirIncrement = () => { setEnPourcent(false); ecrire(seriesValides, null); };
  const choisirPourcent = () => { setEnPourcent(true); if (pctValide !== null) ecrire(seriesValides, pctValide); };

  const explication = pctValide !== null && chargeAvant !== null
    ? t('base.explicationPourcent', {
      pct: pctValide, avant: virgule(chargeAvant),
      brut: virgule(Math.round(chargeAvant * pctValide) / 100),
      arrondi: virgule(arrondiAuDisque((chargeAvant * pctValide) / 100, pasDeDisque(p.name, disques))),
    })
    : null;

  return (
    <div className="space-y-2 rounded-md border border-gold/40 bg-gold/5 p-2.5 text-xs" data-exception={semaine}>
      <p className="font-semibold text-gold">{t('base.exceptionDeLaSemaine', { n: semaine })}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-0.5">
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{t('base.series')}</span>
          <input inputMode="numeric" value={seriesTapees} onChange={e => saisirSeries(e.target.value)}
                 placeholder={t('base.commeLaSemaine', { n: semaine - 1, v: avant.sets || '—' })}
                 className="h-7 w-36 rounded-md border border-border bg-background px-1.5 font-mono text-xs outline-none focus:border-gold" />
        </label>
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{t('session.charge')}</span>
          <div className="flex items-center gap-1" role="radiogroup" aria-label={t('session.charge')}>
            <button type="button" role="radio" aria-checked={!enPourcent} onClick={choisirIncrement}
                    className={cn('h-7 rounded-md border px-2', !enPourcent ? 'border-gold/60 bg-gold/15 text-gold' : 'border-border text-muted-foreground hover:text-foreground')}>
              {(p.increment ?? '').trim() ? t('base.avecIncrement', { inc: virgule(p.increment ?? '') }) : t('base.sansIncrement')}
            </button>
            <button type="button" role="radio" aria-checked={enPourcent} onClick={choisirPourcent}
                    disabled={chargeAvant === null} title={chargeAvant === null ? t('base.pourcentSansCharge') : undefined}
                    className={cn('h-7 rounded-md border px-2 disabled:opacity-40', enPourcent ? 'border-gold/60 bg-gold/15 text-gold' : 'border-border text-muted-foreground hover:text-foreground')}>
              {t('base.pourcentDe', { n: semaine - 1 })}
            </button>
            {enPourcent && (
              <span className="flex items-center gap-1">
                <input inputMode="numeric" value={pctTape} onChange={e => saisirPct(e.target.value)} autoFocus
                       aria-label={t('base.pourcentDe', { n: semaine - 1 })}
                       className={cn('h-7 w-12 rounded-md border bg-background px-1 text-center font-mono text-xs outline-none',
                         pctHorsBornes ? 'border-destructive' : 'border-border focus:border-gold')} />
                <span className="text-muted-foreground">%</span>
              </span>
            )}
          </div>
        </div>
      </div>
      {pctHorsBornes && <p className="text-[11px] text-destructive">{t('base.pourcentHorsBornes')}</p>}
      <div className="space-y-0.5 text-[11px]">
        <p>
          <span className="text-muted-foreground">{t('base.semaineDeviendra', { n: semaine })} </span>
          <span className="font-mono font-semibold">
            {apres.sets || '—'}×{p.reps || '—'} · {apres.weight !== null ? virgule(apres.weight) : '—'}{nombre(apres.weight) !== null ? ' kg' : ''}
          </span>
          {explication && <span className="text-muted-foreground"> — {explication}</span>}
        </p>
        {enPourcent && <p className="text-muted-foreground">{t('base.pourcentDuFait', { n: semaine - 1 })}</p>}
      </div>
      <div className="flex gap-2">
        {regle && (
          <button type="button" onClick={() => { onRegles(avecLaRegle(p.weekRules ?? [], semaine, null)); onFermer(); }}
                  className="h-7 rounded-md border border-border px-2 text-muted-foreground hover:border-destructive/50 hover:text-destructive">
            {t('base.retirerException')}
          </button>
        )}
        <button type="button" onClick={onFermer}
                className="h-7 rounded-md border border-border px-2 text-muted-foreground hover:text-foreground">
          {t('base.fermerException')}
        </button>
      </div>
    </div>
  );
}

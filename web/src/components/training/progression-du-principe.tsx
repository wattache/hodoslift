import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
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

/** Le résumé d'une progression (« 5 → 12,5 ») et son nombre d'exceptions ;
 *  `null` quand il n'y a rien à projeter. */
export function resumeDeProgression(p: Principle, semaines: number, disques: readonly number[],
                                    t: (k: string, o?: Record<string, unknown>) => string): { resume: string; exceptions: number } | null {
  const projetees = semainesProjetees(p, semaines, disques);
  if (!projetees || semaines < 2) return null;
  const charges = projetees.map(s => nombre(s.weight));
  const premiere = charges[0];
  const derniere = charges[charges.length - 1];
  const resume = premiere !== null && derniere !== null
    ? `${virgule(premiere)} → ${virgule(derniere)}`
    : `${t('base.semaineN', { n: 1 })} → ${t('base.semaineN', { n: semaines })}`;
  return { resume, exceptions: (p.weekRules ?? []).filter(r => r.week <= semaines).length };
}

/** LA PROGRESSION SUR LA RANGÉE : une barre par semaine et les charges, en
 *  petit. Une semaine qui porte une exception est en or plein. Au-delà de cinq
 *  semaines, les charges se résument à la première et la dernière. Un clic
 *  ouvre la fenêtre. */
export function ApercuDeProgression({ p, semaines, disques, onOuvrir }: {
  p: Principle; semaines: number; disques: readonly number[]; onOuvrir: () => void;
}) {
  const { t } = useTranslation();
  const projetees = semainesProjetees(p, semaines, disques);
  const synthese = resumeDeProgression(p, semaines, disques, t);
  if (!projetees || !synthese) return null;
  const charges = projetees.map(s => nombre(s.weight));
  const chiffres = charges.filter((c): c is number => c !== null);
  const min = chiffres.length ? Math.min(...chiffres) : 0;
  const max = chiffres.length ? Math.max(...chiffres) : 0;
  const toutes = chiffres.length === charges.length && charges.length <= 5;
  return (
    <button type="button" onClick={onOuvrir} title={t('base.ouvrirProgression', { nom: p.name || t('base.sansNom') })}
            className="flex h-6 items-center gap-1.5 rounded-md px-1 transition-colors hover:bg-accent">
      <span aria-hidden className="flex h-4 items-end gap-[2px]">
        {projetees.map((s, i) => {
          const c = charges[i];
          return (
            <span key={s.semaine} className={cn('w-[3px] rounded-[1px]', s.regle ? 'bg-gold' : 'bg-gold/45')}
                  style={{ height: c === null || max === min ? 7 : 4 + Math.round(((c - min) / (max - min)) * 12) }} />
          );
        })}
      </span>
      <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">
        {toutes
          ? projetees.map((s, i) => (
              <span key={s.semaine} className={cn(s.regle && 'text-gold')}>
                {i > 0 && <span className="mx-[3px] text-muted-foreground/40">·</span>}{virgule(charges[i]!)}
              </span>
            ))
          : synthese.resume}
      </span>
    </button>
  );
}

/** LA PROGRESSION D'UN PRINCIPE (FRE-272) — la fenêtre qu'ouvre le menu de la
 *  ligne : les semaines du bloc, et les exceptions qu'on y pose (les séries
 *  d'une semaine, ou sa charge en pourcentage de la semaine d'avant). Chaque
 *  saisie valide s'écrit aussitôt dans la trame ; rien d'autre n'est écrit. */
export function ProgressionDuPrincipe({ p, semaines, disques, onRegles, ouverte, onOuverte }: {
  p: Principle; semaines: number; disques: readonly number[];
  onRegles: (regles: RegleDeSemaine[]) => void;
  ouverte: boolean; onOuverte: (ouverte: boolean) => void;
}) {
  const { t } = useTranslation();
  // Les lignes gardent leur saisie en cours ; « retirer les exceptions » les
  // remonte, sans quoi elles réafficheraient ce qui vient d'être retiré.
  const [generation, setGeneration] = useState(0);
  const projetees = semainesProjetees(p, semaines, disques);
  const synthese = resumeDeProgression(p, semaines, disques, t);
  if (!projetees || !synthese) return null;

  const regles = (p.weekRules ?? []).filter(r => r.week <= semaines);
  const premiere = nombre(projetees[0].weight);
  const derniere = nombre(projetees[projetees.length - 1].weight);
  const resume = synthese.resume;
  const pic = semaineDuPic(p, semaines);
  const nom = p.name || t('base.sansNom');
  const increment = (p.increment ?? '').trim();
  const departNegatif = (premiere ?? 0) < 0;
  const enPourcent = regles.some(r => r.loadPercent != null);
  const setOuverte = onOuverte;

  return (
    <>
      <DialogPrimitive.Root open={ouverte} onOpenChange={setOuverte}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 ease-ui duration-150" />
          <DialogPrimitive.Content data-progression-du-principe
            className="lisere-or fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[500px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 ease-ui duration-150">
            <div className="flex items-start justify-between gap-3 px-6 pb-4 pt-5">
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold">
                  {t('base.progressionSurSemaines', { n: semaines })}
                </span>
                <DialogPrimitive.Title className="truncate font-display text-3xl font-semibold leading-none tracking-wide">
                  {nom}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description asChild>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <Pastille>{p.sets || '—'}×{p.reps || '—'}</Pastille>
                    {increment && <Pastille>{t('base.parSemaine', { inc: virgule(increment) })}</Pastille>}
                    <Pastille or>{premiere !== null && derniere !== null ? `${resume} kg` : resume}</Pastille>
                  </div>
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close aria-label={t('base.fermer')}
                className="-mr-2 -mt-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground">
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>
            <Filet />
            {departNegatif && <p className="px-6 pt-3 text-[11px] text-warning">{t('base.departNegatif')}</p>}

            <div className="flex flex-col px-6 py-2.5">
              {projetees.map((s, i) => (
                <LigneDeSemaine key={`${generation}-${s.semaine}`} p={p} s={s} avant={i > 0 ? projetees[i - 1] : null}
                                derniere={i === projetees.length - 1} pic={pic < semaines && s.semaine === pic}
                                disques={disques} onRegles={onRegles} />
              ))}
            </div>

            <Filet faible />
            <div className="flex items-center justify-between gap-3 px-6 pb-4 pt-3.5">
              {regles.length > 0 ? (
                <div className="flex flex-col items-start gap-0.5">
                  <button type="button" onClick={() => { onRegles([]); setGeneration(g => g + 1); }}
                          className="text-xs text-muted-foreground underline decoration-border underline-offset-[3px] hover:text-foreground">
                    {t('base.retirerLesExceptions')}
                  </button>
                  {enPourcent && <span className="text-[11px] text-muted-foreground/80">{t('base.pourcentDuFaitCourt')}</span>}
                </div>
              ) : (
                <span className="text-xs text-muted-foreground/80">{t('base.caseVide')}</span>
              )}
              <DialogPrimitive.Close
                className="h-9 shrink-0 rounded-[10px] border border-gold/70 bg-gold/10 px-5 text-[13px] font-semibold tracking-wide text-gold shadow-[0_0_18px_color-mix(in_oklab,var(--gold)_15%,transparent)] hover:bg-gold/20">
                {t('base.termine')}
              </DialogPrimitive.Close>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}


function Pastille({ or = false, children }: { or?: boolean; children: React.ReactNode }) {
  return (
    <span className={cn('flex h-[22px] items-center rounded-full px-2.5 font-mono text-[11px]',
      or ? 'bg-gold/12 text-gold ring-1 ring-inset ring-gold/35' : 'bg-muted text-muted-foreground')}>
      {children}
    </span>
  );
}

const Filet = ({ faible = false }: { faible?: boolean }) => (
  <div aria-hidden className={cn('mx-6 h-px bg-gradient-to-r from-transparent to-transparent', faible ? 'via-gold/35' : 'via-gold/55')} />
);

/** Une semaine : ses séries et sa charge telles que la génération les écrirait,
 *  et, de S2 à SN, l'exception qu'on y pose. */
function LigneDeSemaine({ p, s, avant, derniere, pic, disques, onRegles }: {
  p: Principle; s: SemaineProjetee; avant: SemaineProjetee | null; derniere: boolean; pic: boolean;
  disques: readonly number[]; onRegles: (regles: RegleDeSemaine[]) => void;
}) {
  const { t } = useTranslation();
  const trame = avant === null;
  const regle = regleDeLaSemaine(p, s.semaine);
  const exception = !!regle;
  const charge = nombre(s.weight);
  const chargeAvant = avant ? nombre(avant.weight) : null;
  const ecart = charge !== null && chargeAvant !== null ? Math.round((charge - chargeAvant) * 100) / 100 : null;
  const detail = [
    trame ? t('base.laTrame') : ecart !== null ? `${ecart < 0 ? '−' : '+'}${virgule(Math.abs(ecart))}` : null,
    pic ? t('base.pic') : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="grid grid-cols-[20px_44px_minmax(0,1fr)_auto] gap-2.5" data-semaine={s.semaine}>
      <div className="relative flex items-center justify-center" aria-hidden>
        <span className={cn('absolute left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-gold/35 to-gold/15',
          trame ? 'top-1/2' : 'top-0', derniere ? 'bottom-1/2' : 'bottom-0')} />
        <span className={cn('relative rounded-full',
          trame ? 'h-[7px] w-[7px] border border-muted-foreground bg-card'
            : exception ? 'h-[9px] w-[9px] bg-gold shadow-[0_0_0_3px_color-mix(in_oklab,var(--gold)_18%,transparent),0_0_12px_color-mix(in_oklab,var(--gold)_60%,transparent)]'
              : 'h-[7px] w-[7px] bg-gold/45')} />
      </div>

      <div className="flex flex-col justify-center gap-px py-3">
        <span className={cn('text-sm font-semibold tracking-wide',
          exception ? 'text-gold' : trame ? 'text-muted-foreground' : 'text-foreground')}>
          {t('base.semaineN', { n: s.semaine })}
        </span>
        <span className={cn('font-mono text-[10px]', ecart !== null && ecart < 0 ? 'text-warning' : 'text-muted-foreground/80')}>
          {detail || ' '}
        </span>
      </div>

      <div className="flex min-w-0 flex-col justify-center gap-1 py-2">
        {!avant
          ? <span className="text-xs italic text-muted-foreground/80">{t('base.departDeLaTrame')}</span>
          : <Exception p={p} semaine={s.semaine} regle={regle} avant={avant} disques={disques} onRegles={onRegles} />}
      </div>

      <div className="flex flex-col items-end justify-center gap-0.5">
        <span data-charge className={cn('whitespace-nowrap font-mono text-lg font-medium tracking-tight',
          exception ? 'text-gold [text-shadow:0_0_14px_color-mix(in_oklab,var(--gold)_35%,transparent)]'
            : trame ? 'text-muted-foreground' : 'text-foreground')}>
          {s.weight !== null ? virgule(s.weight) : '—'}
          {charge !== null && <>{' '}<span className="text-[11px] font-normal text-muted-foreground">kg</span></>}
        </span>
        <span className="font-mono text-[11px] text-muted-foreground">{s.sets || '—'}×{p.reps || '—'}</span>
      </div>
    </div>
  );
}

/** L'exception d'une semaine : ses séries, et sa charge — l'incrément, ou un
 *  pourcentage de la semaine d'avant. */
function Exception({ p, semaine, regle, avant, disques, onRegles }: {
  p: Principle; semaine: number; regle: RegleDeSemaine | null; avant: SemaineProjetee;
  disques: readonly number[]; onRegles: (regles: RegleDeSemaine[]) => void;
}) {
  const { t } = useTranslation();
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

  const increment = (p.increment ?? '').trim();
  const explication = pctValide !== null && chargeAvant !== null
    ? t('base.explicationPourcent', {
      pct: pctValide, avant: virgule(chargeAvant),
      brut: virgule(Math.round(chargeAvant * pctValide) / 100),
      arrondi: virgule(arrondiAuDisque((chargeAvant * pctValide) / 100, pasDeDisque(p.name, disques))),
    })
    : null;
  const choix = (actif: boolean) => cn('h-[26px] whitespace-nowrap rounded-[7px] px-2.5 font-mono text-[11px] transition-colors disabled:opacity-40',
    actif ? 'bg-gradient-to-b from-gold/25 to-gold/10 text-gold ring-1 ring-inset ring-gold/45' : 'text-muted-foreground hover:text-foreground');
  const champ = (actif: boolean, erreur = false) => cn('h-[26px] rounded-md bg-background text-center font-mono text-[13px] outline-none ring-1 ring-inset focus:ring-gold',
    erreur ? 'ring-destructive' : actif ? 'text-gold ring-gold/60' : 'ring-border');

  return (
    <>
      <div data-exception={semaine}
           className={cn('inline-flex h-9 max-w-full items-center self-start rounded-[10px] bg-background/70 ring-1 ring-inset',
             regle ? 'ring-gold/35 shadow-[0_0_16px_color-mix(in_oklab,var(--gold)_7%,transparent)]' : 'ring-border')}>
        <label className="flex items-center gap-1.5 pl-2 pr-2.5">
          <input inputMode="numeric" value={seriesTapees} onChange={e => saisirSeries(e.target.value)}
                 placeholder={avant.sets || '—'} aria-label={t('base.seriesDeLaSemaine', { n: semaine })}
                 className={cn(champ(regle?.sets != null), 'w-[30px]')} />
          <span className="text-[11px] lowercase text-muted-foreground">{t('base.series')}</span>
        </label>
        <span aria-hidden className="my-1.5 w-px self-stretch bg-border" />
        <div role="radiogroup" aria-label={t('session.charge')} className="flex items-center gap-0.5 px-1">
          <button type="button" role="radio" aria-checked={!enPourcent} onClick={choisirIncrement} className={choix(!enPourcent)}>
            {increment ? `+${virgule(increment)} kg` : t('base.inchangee', { n: semaine - 1 })}
          </button>
          <button type="button" role="radio" aria-checked={enPourcent} onClick={choisirPourcent}
                  disabled={chargeAvant === null} title={chargeAvant === null ? t('base.pourcentSansCharge') : undefined}
                  className={choix(enPourcent)}>
            {t('base.pourcentDe', { n: semaine - 1 })}
          </button>
          {enPourcent && (
            <input inputMode="numeric" value={pctTape} onChange={e => saisirPct(e.target.value)} autoFocus placeholder="90"
                   aria-label={t('base.pourcentDe', { n: semaine - 1 })}
                   className={cn(champ(true, pctHorsBornes), 'ml-0.5 w-9')} />
          )}
        </div>
      </div>
      {(pctHorsBornes || explication) && (
        <span className={cn('text-[11px] italic', pctHorsBornes ? 'text-destructive' : 'text-muted-foreground')}>
          {pctHorsBornes ? t('base.pourcentHorsBornes') : explication}
        </span>
      )}
    </>
  );
}

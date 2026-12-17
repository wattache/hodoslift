import '@fontsource/fraunces/500.css';
import '@fontsource/fraunces/500-italic.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import './historique.css';

import { Fragment, useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { StyleHistorique } from '@/api/types';
import { STYLES_HISTORIQUE } from '@/lib/preference-style-historique';

import { nombre, type RepsDeSerie, type SemaineDuVolet } from './lecture';

/** LE VOLET D'HISTORIQUE DESSINÉ : les chiffres, ou la charge et le RPE sur un
 *  seul graphe — charge sur l'échelle de gauche, RPE sur celle de droite, le
 *  visé en pointillé (maquette `maquette-historique-styles.html`).
 *
 *  Le style ne change que l'habillage : les couleurs et les polices vivent dans
 *  `historique.css`, la forme des courbes et des points ici. Les mêmes chiffres
 *  sont écrits dans chaque style — la couleur n'en porte jamais seule le sens. */

type Forme = 'droite' | 'lisse' | 'main';
type Point = 'coeur' | 'rond' | 'anneau' | 'losange';

const DESSIN: Record<StyleHistorique, { forme: Forme; point: Point; lueur?: number; aire?: boolean; chiffres: 'liste' | 'tableau' }> = {
  neon: { forme: 'droite', point: 'coeur', lueur: 2.6, aire: true, chiffres: 'liste' },
  editorial: { forme: 'lisse', point: 'rond', chiffres: 'liste' },
  carnet: { forme: 'main', point: 'anneau', chiffres: 'liste' },
  aurore: { forme: 'lisse', point: 'rond', lueur: 4, aire: true, chiffres: 'liste' },
  noir_or: { forme: 'droite', point: 'anneau', chiffres: 'tableau' },
  synthwave: { forme: 'droite', point: 'losange', lueur: 3, aire: true, chiffres: 'liste' },
};

export const chiffresEnTableau = (style: StyleHistorique) => DESSIN[style].chiffres === 'tableau';

const ecart = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.round((a - b) * 100) / 100);
/** La dernière semaine NOTÉE avant la i-ème : l'écart se compte contre elle. */
const precedenteNotee = (semaines: SemaineDuVolet[], i: number) =>
  semaines.slice(0, i).reverse().find(s => s.notee && s.charge !== null);
const signe = (n: number) => `${n > 0 ? '+' : '−'}${nombre(Math.abs(n))}`;

/* ── Les chiffres ─────────────────────────────────────────────────────────── */

function CetteSemaine({ s }: { s: SemaineDuVolet }) {
  const { t } = useTranslation();
  const detail = [s.volume, s.chargeLue && `${s.chargeLue} kg`, s.vise !== null && t('seanceAthlete.vise', { rpe: nombre(s.vise) })]
    .filter(Boolean).join(' · ');
  return (
    <div className="hs-cette">
      <b>{s.label}</b><span className="q">{t('seanceAthlete.voletHistorique.cetteSemaine')}</span><span className="d">{detail}</span>
    </div>
  );
}

export function Chiffres({ semaines, style }: { semaines: SemaineDuVolet[]; style: StyleHistorique }) {
  return DESSIN[style].chiffres === 'tableau' ? <Tableau semaines={semaines} /> : <Liste semaines={semaines} />;
}

/** « 4·4·3·3 », l'écart au prescrit en or. */
export function RepsParSerie({ reps }: { reps: RepsDeSerie[] }) {
  return <>{reps.map((r, i) => <Fragment key={i}>{i > 0 && '·'}{r.ecart ? <i>{r.valeur}</i> : r.valeur}</Fragment>)}</>;
}

/** Sous la rangée d'une semaine : ce que l'athlète a écrit, puis son mot. */
function SousLaSemaine({ s }: { s: SemaineDuVolet }) {
  const { t } = useTranslation();
  return (
    <>
      <span className="hs-suite-g" />
      <div className="hs-suite">
        {(s.repsParSerie || s.repos) && (
          <div className="l2">
            {s.repsParSerie && <span>{t('seanceAthlete.voletHistorique.reps')} <b><RepsParSerie reps={s.repsParSerie} /></b></span>}
            {s.repos && <span>{t('seanceAthlete.voletHistorique.repos')} <b>{s.repos}</b></span>}
          </div>
        )}
        {s.mot && <p className="hs-mot">{s.mot}</p>}
      </div>
    </>
  );
}

const aUneSuite = (s: SemaineDuVolet) => s.repsParSerie !== null || s.repos !== null || s.mot !== null;

function Liste({ semaines }: { semaines: SemaineDuVolet[] }) {
  const { t } = useTranslation();
  const courante = semaines[semaines.length - 1];
  const passees = semaines.slice(0, -1);
  return (
    <div className="hs-panneau">
      <CetteSemaine s={courante} />
      <div className="hs-liste">
        {passees.map((s, i) => ({ s, gain: ecart(s.charge, precedenteNotee(passees, i)?.charge ?? null) })).reverse().map(({ s, gain }) => (
          <Fragment key={s.label}>
            {s.notee ? (
              <div className={`hs-ln${aUneSuite(s) ? ' a-suite' : ''}`} data-semaine={s.label}>
                <span className="s">{s.label}</span>
                <span className="v">{s.volume}</span>
                <span className="k">{s.chargeLue ?? '—'}{s.chargeLue && <small>kg</small>}</span>
                <span className="e">{gain ? signe(gain) : ''}</span>
                <span className="rs">
                  {s.rpes.map((r, j) => <span key={j} className={s.vise !== null && r > s.vise ? 'fort' : undefined}>{nombre(r)}</span>)}
                </span>
                <span className="vi">{s.vise !== null ? nombre(s.vise) : ''}</span>
              </div>
            ) : (
              <div className={`hs-ln pas-notee${aUneSuite(s) ? ' a-suite' : ''}`} data-semaine={s.label}>
                <span className="s">{s.label}</span>
                <span className="v">{s.volume}</span>
                <span className="q">{t('seanceAthlete.voletHistorique.pasNotee')}</span>
              </div>
            )}
            {aUneSuite(s) && <SousLaSemaine s={s} />}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function Tableau({ semaines }: { semaines: SemaineDuVolet[] }) {
  const { t } = useTranslation();
  const style = { '--n': semaines.length } as React.CSSProperties;
  return (
    <div className="hs-panneau hs-tableau-defile">
      <div className="hs-tableau" style={style}>
        <span />
        {semaines.map(s => <span key={s.label} className={`th${s.courante ? ' ici' : ''}${s.notee ? '' : ' pas-notee'}`}>{s.label}</span>)}
        <span className="tl">{t('seanceAthlete.voletHistorique.series')}</span>
        {semaines.map(s => <span key={s.label} className="tv">{s.volume}</span>)}
        <span className="tl">kg</span>
        {semaines.map(s => <span key={s.label} className={`tk${s.courante ? ' prevu' : ''}`} data-semaine={s.label}>{s.charge !== null ? nombre(s.charge) : '—'}</span>)}
        <span className="tl">{t('seanceAthlete.voletHistorique.ecart')}</span>
        {semaines.map((s, i) => { const g = ecart(s.charge, precedenteNotee(semaines, i)?.charge ?? null); return <span key={s.label} className="te">{g ? signe(g) : '·'}</span>; })}
        <span className="tl">RPE</span>
        {semaines.map(s => (
          <span key={s.label} className={`trs${s.courante ? ' prevu' : ''}`}>
            {s.rpes.map((r, j) => <span key={j} className={s.vise !== null && r > s.vise ? 'fort' : undefined}>{nombre(r)}</span>)}
          </span>
        ))}
        <span className="tl">{t('seanceAthlete.voletHistorique.visePetit')}</span>
        {semaines.map(s => <span key={s.label} className="tvi">{s.vise !== null ? nombre(s.vise) : ''}</span>)}
        {semaines.some(s => s.repsParSerie) && <>
          <span className="tl">{t('seanceAthlete.voletHistorique.reps')}</span>
          {semaines.map(s => <span key={s.label} className="tr">{s.repsParSerie && <RepsParSerie reps={s.repsParSerie} />}</span>)}
        </>}
        {semaines.some(s => s.repos) && <>
          <span className="tl">{t('seanceAthlete.voletHistorique.repos')}</span>
          {semaines.map(s => <span key={s.label} className="tr">{s.repos ?? ''}</span>)}
        </>}
      </div>
      {semaines.some(s => s.mot) && (
        <div className="hs-mots">
          {[...semaines].reverse().filter(s => s.mot).map(s => (
            <p key={s.label} className="hs-mot" data-semaine={s.label}><b>{s.label}</b>{s.mot}</p>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── La courbe ────────────────────────────────────────────────────────────── */

type XY = [number, number];

/** Un écart de tracé reproductible : la même courbe « à la main » à chaque rendu. */
const tremble = (i: number) => (Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1) - 0.5;

function chemin(pts: XY[], forme: Forme): string {
  if (!pts.length) return '';
  const f = (n: number) => n.toFixed(1);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  if (forme === 'lisse' && pts.length > 2) {
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
      d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
    }
    return d;
  }
  for (let i = 1; i < pts.length; i++) {
    const [xa, ya] = pts[i - 1], [xb, yb] = pts[i];
    d += forme === 'main'
      ? ` Q${f((xa + xb) / 2 + tremble(i) * 4)},${f((ya + yb) / 2 + tremble(i + 7) * 6)} ${f(xb)},${f(yb)}`
      : ` L${f(xb)},${f(yb)}`;
  }
  return d;
}

function Marque({ x, y, genre, classe, creux }: { x: number; y: number; genre: Point; classe: string; creux: boolean }) {
  const c = `${classe}${creux ? ' creux' : ''}`;
  if (genre === 'losange') return <path d={`M${x},${y - 5.5} L${x + 5.5},${y} L${x},${y + 5.5} L${x - 5.5},${y}Z`} className={c} />;
  if (genre === 'anneau') return <circle cx={x} cy={y} r={4.5} className={`${classe} creux`} />;
  if (genre === 'coeur') return (<><circle cx={x} cy={y} r={3.8} className={c} />{!creux && <circle cx={x} cy={y} r={1.6} className="coeur" />}</>);
  return <circle cx={x} cy={y} r={4.2} className={c} />;
}

/** Des graduations rondes : trois à cinq sur l'étendue. */
function graduations(bas: number, haut: number): number[] {
  const pas = [1, 2.5, 5, 10, 20, 25, 50, 100].find(p => (haut - bas) / p <= 4) ?? 100;
  const out: number[] = [];
  for (let v = Math.ceil(bas / pas) * pas; v <= haut; v += pas) out.push(Math.round(v * 100) / 100);
  return out;
}

export function Courbe({ semaines, style }: { semaines: SemaineDuVolet[]; style: StyleHistorique }) {
  const { t } = useTranslation();
  const id = useId().replace(/:/g, '');
  const { forme, point, lueur, aire } = DESSIN[style];
  const n = semaines.length;
  const W = 340, x0 = 44, x1 = W - 44, haut = 30, bas = 266;
  const xs = semaines.map((_, i) => x0 + (n > 1 ? (i * (x1 - x0)) / (n - 1) : (x1 - x0) / 2));
  const yH = haut + 28, yB = bas - 10;

  const charges = semaines.map(s => s.charge).filter((c): c is number => c !== null);
  const cMin = charges.length ? Math.min(...charges) : 0, cMax = charges.length ? Math.max(...charges) : 1;
  const marge = Math.max(2.5, (cMax - cMin) * 0.12);
  const cBas = cMin - marge, cHaut = cMax + marge;
  const yc = (c: number) => yB - ((c - cBas) / (cHaut - cBas)) * (yB - yH);

  const rpeDe = (s: SemaineDuVolet) => s.rpe ?? (s.courante ? s.vise : null);
  const rpesVus = semaines.flatMap(s => [rpeDe(s), s.vise]).filter((r): r is number => r !== null);
  const rBas = Math.min(6.5, Math.floor((Math.min(...rpesVus, 10) - 0.5) * 2) / 2);
  const yr = (r: number) => yB - ((r - rBas) / (10 - rBas)) * (yB - yH);

  const iFaits = semaines.map((s, i) => (s.courante ? -1 : i)).filter(i => i >= 0);
  const ptsC = iFaits.filter(i => semaines[i].charge !== null).map(i => [xs[i], yc(semaines[i].charge!)] as XY);
  // Le RPE de la semaine en cours, une fois noté, est un réalisé : la courbe le rejoint.
  const ptsR = semaines.flatMap((s, i) => (s.rpe !== null ? [[xs[i], yr(s.rpe)] as XY] : []));
  const ptsV = semaines.map((s, i) => (s.vise !== null ? [xs[i], yr(s.vise)] as XY : null)).filter((p): p is XY => p !== null);
  const ici = n - 1;
  const courante = semaines[ici];
  const versLePrevu = ptsC.length > 0 && courante.charge !== null;
  const filtre = lueur ? `url(#lu${id})` : undefined;
  // Au-delà de sept semaines, les valeurs ne s'écrivent qu'aux deux bouts et
  // sur la semaine en cours ; la bande des séries, qu'où elles changent.
  const serre = n > 7;
  const ecrite = (i: number) => !serre || i === 0 || i >= n - 2;

  return (
    <div className="hs-panneau">
      <div className="hs-legende" aria-hidden>
        {charges.length > 0 && <span><i className="c" />{t('seanceAthlete.voletHistorique.charge')}</span>}
        <span><i className="r" />{t('seanceAthlete.voletHistorique.rpeRessenti')}</span>
        {ptsV.length > 0 && <span><i className="v" />{t('seanceAthlete.voletHistorique.rpeVise')}</span>}
        {versLePrevu && <span><i className="p" />{t('seanceAthlete.voletHistorique.prevu')}</span>}
      </div>
      <svg className="hs-dv" viewBox={`0 0 ${W} ${bas + 28}`} role="img" aria-label={t('seanceAthlete.voletHistorique.courbeDecrite')}>
        <defs>
          {lueur && (
            // ⚠️ EN COORDONNÉES DU DESSIN : réglée sur la boîte du trait, la lueur
            // d'un trait horizontal (deux RPE égaux) a zéro de haut, et l'efface.
            <filter id={`lu${id}`} filterUnits="userSpaceOnUse" x={0} y={0} width={W} height={bas + 28}>
              <feGaussianBlur stdDeviation={lueur} result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          )}
          <linearGradient id={`ai${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="aire-haut" /><stop offset="1" className="aire-bas" />
          </linearGradient>
        </defs>
        {semaines.map((s, i) => {
          const change = i > 0 && s.volume !== semaines[i - 1].volume;
          if (serre && i > 0 && !change) return null;
          return <text key={`v${s.label}`} x={xs[i]} y={14} textAnchor="middle" className={`vol${change ? ' neuf' : ''}`}>{s.volume}</text>;
        })}
        <rect x={xs[ici] - 21} y={haut - 8} width={42} height={bas - haut + 34} className="col" />
        {charges.length > 0 && graduations(cBas, cHaut).map(v => (
          <g key={`g${v}`}>
            <line x1={x0 - 12} x2={x1 + 12} y1={yc(v)} y2={yc(v)} className="gr" />
            <text x={2} y={yc(v) + 3.5} className="axl">{nombre(v)}</text>
          </g>
        ))}
        {graduations(rBas, 10).filter(r => Number.isInteger(r)).map(r => (
          <text key={`r${r}`} x={W - 2} y={yr(r) + 3.5} textAnchor="end" className="axr">{r}</text>
        ))}
        {charges.length > 0 && <text x={2} y={haut + 8} className="axl tit">kg</text>}
        <text x={W - 2} y={haut + 8} textAnchor="end" className="axr tit">RPE</text>
        {aire && ptsC.length > 1 && (
          <path d={`${chemin(ptsC, forme)} L${ptsC[ptsC.length - 1][0]},${yB + 10} L${ptsC[0][0]},${yB + 10} Z`} fill={`url(#ai${id})`} className="aire" />
        )}
        <path d={chemin(ptsV, forme === 'main' ? 'droite' : forme)} className="lv" />
        <path d={chemin(ptsC, forme)} className="lc" filter={filtre} />
        <path d={chemin(ptsR, forme)} className="lr" filter={filtre} />
        {versLePrevu && (
          <path d={`M${ptsC[ptsC.length - 1][0]},${ptsC[ptsC.length - 1][1]} L${xs[ici]},${yc(courante.charge!)}`} className="lc prevu" />
        )}
        {semaines.map((s, i) => {
          const c = s.charge, r = rpeDe(s);
          const a = c !== null ? yc(c) : null, b = r !== null ? yr(r) : null;
          // La plus haute des deux valeurs s'écrit au-dessus, l'autre en dessous.
          const chargeEnHaut = a !== null && (b === null || a <= b);
          const prevu = s.courante;
          return (
            <g key={s.label} data-semaine={s.label}>
              <g filter={filtre}>
                {a !== null && <Marque x={xs[i]} y={a} genre={point} classe="pc" creux={prevu} />}
                {b !== null && <Marque x={xs[i]} y={b} genre={point} classe="pr" creux={prevu && s.rpe === null} />}
              </g>
              {ecrite(i) && a !== null && (
                <text x={xs[i]} y={chargeEnHaut ? a - 11 : a + 19} textAnchor="middle" className={`vc${prevu ? ' prevu' : ''}`}>{nombre(c!)}</text>
              )}
              {ecrite(i) && b !== null && (
                <text x={xs[i]} y={chargeEnHaut ? b + 19 : b - 11} textAnchor="middle" className={`vr${prevu && s.rpe === null ? ' prevu' : ''}`}>{nombre(r!)}</text>
              )}
              <text x={xs[i]} y={bas + 20} textAnchor="middle" className={`sem${prevu ? ' ici' : ''}${s.notee ? '' : ' pas-notee'}`}>{s.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Ce que la courbe dit, en mots : la charge gagnée, le RPE qui l'a suivie. */
export function Lecture({ semaines }: { semaines: SemaineDuVolet[] }) {
  const { t } = useTranslation();
  const passees = semaines.filter(s => !s.courante);
  const courante = semaines[semaines.length - 1];
  const avecCharge = passees.filter(s => s.charge !== null);
  const avecRpe = passees.filter(s => s.rpe !== null);
  const premiere = avecCharge[0], derniere = avecCharge[avecCharge.length - 1];
  const gain = premiere && derniere && premiere !== derniere ? ecart(derniere.charge, premiere.charge) : null;
  const n = premiere && derniere ? derniere.numero - premiere.numero : 0;
  const rpe = avecRpe.length > 1
    ? t('seanceAthlete.voletHistorique.rpeDeA', { de: nombre(avecRpe[0].rpe!), a: nombre(avecRpe[avecRpe.length - 1].rpe!) })
    : avecRpe.length === 1 ? t('seanceAthlete.voletHistorique.rpeUn', { rpe: nombre(avecRpe[0].rpe!) }) : null;
  const vise = courante.vise !== null ? t('seanceAthlete.voletHistorique.viseCetteSemaine', { rpe: nombre(courante.vise) }) : null;
  const suite = [rpe, vise].filter(Boolean).join(' · ');
  return (
    <p className="hs-lecture">
      {gain !== null && (
        <b>{gain === 0 ? t('seanceAthlete.voletHistorique.memeCharge', { count: n, n })
          : t('seanceAthlete.voletHistorique.gain', { count: n, n, kg: signe(gain) })}</b>
      )}
      {gain !== null && suite && <br />}
      {suite}
    </p>
  );
}

/* ── Le choix du style ────────────────────────────────────────────────────── */

export function ChoixDuStyle({ style, onChoisir }: { style: StyleHistorique; onChoisir: (s: StyleHistorique) => void }) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t('seanceAthlete.voletHistorique.style')} className="hs-styles">
      {STYLES_HISTORIQUE.map(s => (
        <button key={s} type="button" role="radio" aria-checked={s === style} onClick={() => onChoisir(s)}
                className={`hs-pastille hs-${s}`}>
          <span className="echantillon" aria-hidden><i className="c" /><i className="r" /></span>
          {t(`seanceAthlete.voletHistorique.styles.${s}`)}
        </button>
      ))}
    </div>
  );
}

export function BoutonStyle({ ouvert, onBasculer }: { ouvert: boolean; onBasculer: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="hs-bouton-style" aria-expanded={ouvert} onClick={onBasculer}
            aria-label={t('seanceAthlete.voletHistorique.style')}>
      <svg viewBox="0 0 20 20" aria-hidden>
        <circle cx="10" cy="10" r="7.2" />
        <circle cx="7" cy="8" r="1.3" className="plein" /><circle cx="11.5" cy="6.6" r="1.3" className="plein" />
        <circle cx="13.6" cy="10.6" r="1.3" className="plein" />
      </svg>
    </button>
  );
}

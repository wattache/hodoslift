import type { ReactNode } from 'react';

import { fr } from './seance';
import { useLarge } from './briques';

export interface PropsGraphe {
  etiquettes: string[]; valeurs: (number | null)[]; nom: string; unite?: string; h?: number; w?: number;
  barres?: boolean; cible?: number | null; min?: number; max?: number;
  couleur?: (v: number, i: number) => string | undefined;
  /** Écrit la valeur au-dessus du point, et retire l'échelle. */
  valeurSeule?: boolean;
}

/** Des colonnes ou une ligne, une seule échelle. Le présent en menthe, l'écart en
 *  orange, les trous en tirets : une absence de mesure ne se relie pas en plein. */
export function Graphe({ etiquettes: l, valeurs, nom, unite = '', h = 190, w = 760, barres, cible, min, max, couleur, valeurSeule: val }: PropsGraphe) {
  const large = useLarge();
  if (!large) { w = Math.min(w, 350); h = Math.min(h, 190); }
  const v = valeurs;
  const vs = v.filter((x): x is number => x !== null);
  if (!vs.length) return <p className="mut" style={{ padding: '34px 0' }}>Pas encore de mesure. La première démarre le graphique.</p>;
  const lo = Math.min(...vs, cible ?? Infinity);
  const hi = Math.max(...vs, cible ?? -Infinity);
  const m = min ?? (barres && lo - (hi - lo) * 2 <= 0 ? 0 : lo - (hi - lo || 1) * (barres ? 1.2 : 0.25));
  const M = (max ?? hi) + (max ? 0 : (hi - m) * 0.06 || 1);
  const g = val ? 8 : 44, b = 26, t = 24;
  const X = (i: number) => g + (w - g - 8) * (i + 0.5) / l.length;
  const Y = (x: number) => h - b - (h - b - t) * (x - m) / (M - m || 1);
  const pas = Math.ceil(l.length / (w / (w < 400 ? 74 : 90)));
  const bw = Math.min(64, (w - g) / l.length * 0.78);
  const r = Math.min(6, bw / 2);
  const coin = (x: number) => Math.min(r, h - b - Y(x));
  const dn = v.reduce<number>((d, x, i) => (x === null ? d : i), -1);
  const paliers = [lo, (lo + hi) / 2, hi].filter((x, i, a) => a.indexOf(x) === i);
  let plein = '', tirets = '', avant = -1;
  v.forEach((x, i) => {
    if (x === null) return;
    if (avant >= 0) { const q = `M${X(avant)} ${Y(v[avant]!)}L${X(i)} ${Y(x)}`; if (i - avant > 1) tirets += q; else plein += q; }
    avant = i;
  });
  const points: ReactNode[] = v.map((x, i) => x === null || i === dn || (l.length > 20 && !couleur?.(x, i)) ? null
    : <circle key={i} cx={X(i)} cy={Y(x)} r={3.5} fill={couleur?.(x, i) ?? 'var(--goldt)'} />);
  return (
    <svg style={{ width: '100%', height: 'auto', display: 'block' }} viewBox={`0 0 ${w} ${h}`} fontSize={13} role="img" aria-label={nom}>
      {!val && paliers.map(x => (
        <g key={x}><path d={`M${g} ${Y(x)}H${w - 6}`} stroke="var(--line)" /><text x={g - 8} y={Y(x) + 4} textAnchor="end" fill="var(--ter)">{fr(Math.round(x * 10) / 10)}</text></g>
      ))}
      {barres
        ? v.map((x, i) => x === null || h - b - Y(x) < 1 ? null
          : <path key={i} d={`M${X(i) - bw / 2} ${h - b}V${Y(x) + coin(x)}q0-${coin(x)} ${r}-${coin(x)}h${bw - 2 * r}q${r} 0 ${r} ${coin(x)}V${h - b}z`}
                  fill={couleur?.(x, i) ?? (i === dn ? 'var(--gold)' : 'var(--off)')} />)
        : (
          <>
            <path d={tirets} stroke="var(--ter)" strokeWidth={1.5} strokeDasharray="4 4" />
            <path d={plein} stroke="var(--goldt)" strokeWidth={2} strokeLinecap="round" />
            {points}
            <circle cx={X(dn)} cy={Y(v[dn]!)} r={6} fill={couleur?.(v[dn]!, dn) ?? 'var(--goldt)'} />
          </>
        )}
      {val && v.map((x, i) => x !== null && (l.length <= (w < 400 ? 8 : 18) || i === dn)
        ? <text key={i} x={X(i)} y={Y(x) - 9} textAnchor="middle" fontWeight={600} fill={couleur?.(x, i) === 'var(--hot)' ? 'var(--hot)' : i === dn ? 'var(--goldt)' : 'var(--fg)'}>{fr(x)}</text> : null)}
      {cible != null && (
        <><path d={`M${g} ${Y(cible)}H${w - 6}`} stroke="var(--ter)" strokeDasharray="5 4" /><text x={g + 4} y={Y(cible) - 6} fill="var(--mut)">visé {fr(cible)}</text></>
      )}
      {l.map((x, i) => (l.length - 1 - i) % pas ? null
        : <text key={i} x={X(i)} y={h - 7} textAnchor={i === l.length - 1 && l.length > 20 ? 'end' : 'middle'} fill={i === l.length - 1 ? 'var(--fg)' : 'var(--ter)'}>{x}</text>)}
      {l.map((x, i) => (
        <rect key={i} x={X(i) - (w - g) / l.length / 2} y={0} width={(w - g) / l.length} height={h} fill="transparent">
          <title>{`${x}\n${v[i] === null ? 'Rien de noté' : `${nom} : ${fr(v[i]!)} ${unite}`}`}</title>
        </rect>
      ))}
    </svg>
  );
}

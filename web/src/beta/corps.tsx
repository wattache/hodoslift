import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  CADRE, codeDeZone, coteDuCorps, COTES_DU_TRACE, estTouchable, slugDuTrace, zonesDeLaVue, type Vue,
} from '@/lib/anatomie/zones';
import { nomDeZone } from '@/lib/douleurs/libelles';

/** De « gênant » à « empêche de bouger » : trois teintes, les mêmes partout. */
export const force = (n: number) => (n >= 7 ? 'm3' : n >= 4 ? 'm2' : 'm1');

const codesDe = (v: Vue) => zonesDeLaVue(v).filter(estTouchable).flatMap(z =>
  COTES_DU_TRACE.flatMap(c => (z.path[c] ?? []).map((_, i) => codeDeZone(slugDuTrace(v, z, c, i), coteDuCorps(v, c)))));

/** Le côté où la douleur se voit. */
export const vueDe = (zones: readonly string[]): Vue => {
  const face = new Set(codesDe('face'));
  return zones.length === 0 || zones.some(z => face.has(z)) ? 'face' : 'dos';
};

/** Le corps, zones colorées par la note. Sans `onChoisir`, il se lit seulement.
 *  `eteintes` : les zones des autres douleurs pendant qu'on corrige celles d'une seule.
 *  `marques` : une note écrite sur le corps, une par douleur, à sa première zone visible. */
export function Corps({ vue, mal, h = 236, choisies = [], eteintes = [], onChoisir, marques }: {
  vue: Vue; mal: Record<string, number>; h?: number; choisies?: readonly string[]; eteintes?: readonly string[]; onChoisir?: (code: string) => void;
  marques?: readonly { zones: readonly string[]; n: number }[];
}) {
  const { t } = useTranslation();
  const svg = useRef<SVGSVGElement>(null);
  const [pastilles, setPastilles] = useState<{ x: number; y: number; n: number }[]>([]);
  useLayoutEffect(() => {
    const chemins = [...(svg.current?.querySelectorAll<SVGPathElement>('[data-z]') ?? [])];
    setPastilles((marques ?? []).flatMap(m => {
      const p = chemins.find(e => m.zones.includes(e.dataset.z!));
      if (!p) return [];
      const b = p.getBBox();
      return [{ x: b.x + b.width / 2, y: b.y + b.height / 2, n: m.n }];
    }));
  }, [vue, marques]);
  return (
    <svg ref={svg} className="corpsf" style={{ height: h }} viewBox={CADRE[vue]} role={onChoisir ? 'group' : 'img'} aria-label={vue === 'face' ? 'Corps de face' : 'Corps de dos'}>
      {zonesDeLaVue(vue).flatMap(z => COTES_DU_TRACE.flatMap(c => (z.path[c] ?? []).map((d, i) => {
        const cle = `${z.slug}-${c}-${i}`;
        if (!estTouchable(z)) return <path key={cle} className="dec" d={d} />;
        const code = codeDeZone(slugDuTrace(vue, z, c, i), coteDuCorps(vue, c));
        const prise = choisies.includes(code);
        const teinte = prise ? 'on' : eteintes.includes(code) ? 'et' : code in mal ? force(mal[code]) : '';
        if (!onChoisir) return <path key={cle} data-z={code} d={d} className={prise ? 'z on' : teinte} />;
        return (
          <path key={cle} data-z={code} d={d} className={`z ${teinte}`} role="button" tabIndex={0} aria-pressed={prise} aria-label={nomDeZone(code, t)}
                onClick={() => onChoisir(code)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChoisir(code); } }} />
        );
      })))}
      {pastilles.map((p, i) => (
        <g key={i} className={`mk ${force(p.n)}`} aria-hidden><circle cx={p.x} cy={p.y} r={27} /><text x={p.x} y={p.y}>{p.n}</text></g>
      ))}
    </svg>
  );
}

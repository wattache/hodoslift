import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

import './feuille.css';
import { rendreLaFrappe } from './briques';
import { Ic } from './icones';

const calme = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

/** LA FEUILLE DU BAS, au téléphone : elle monte sous le pouce, et se ferme d'un geste vers
 *  le bas, de la croix, ou en touchant au-dessus.
 *
 *  Un champ n'écrit qu'à la sortie : la feuille rend le focus AVANT de partir, sinon la
 *  dernière frappe partirait avec elle. */
export function Feuille({ titre, sous, avant, apres, pied, label, vue, onFermer, children }: {
  titre: ReactNode; sous?: ReactNode; avant?: ReactNode; apres?: ReactNode; pied?: ReactNode; label?: string;
  /** Ce qu'elle montre : quand il change, elle grandit ou rétrécit jusqu'à sa nouvelle hauteur. */
  vue?: string; onFermer: () => void; children: ReactNode;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const parti = useRef(false);
  const partir = () => {
    if (parti.current) return;
    parti.current = true;
    rendreLaFrappe();
    if (!el || calme()) { onFermer(); return; }
    el.style.transition = '';
    el.style.transform = 'translateY(105%)';
    setTimeout(onFermer, 200);
  };
  const finir = useRef(partir);
  finir.current = partir;

  // Le clavier d'un iPhone recouvre le bas de la page sans la réduire : la feuille monte d'autant.
  useEffect(() => {
    const v = window.visualViewport;
    if (!v || !el) return;
    const suivre = () => el.style.setProperty('--clavier', `${Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop))}px`);
    suivre();
    v.addEventListener('resize', suivre); v.addEventListener('scroll', suivre);
    return () => { v.removeEventListener('resize', suivre); v.removeEventListener('scroll', suivre); };
  }, [el]);

  // Le doigt la tire de n'importe où : tant que son contenu défile, c'est lui qui bouge ; arrivé en haut, c'est elle.
  useEffect(() => {
    if (!el) return;
    let g: { y: number; dernier: number; t: number; v: number; corps: Element | null; pris: boolean } | null = null;
    let glisse = false;
    const debut = (y: number, cible: EventTarget | null) => {
      glisse = false;
      if (cible instanceof Element && el.contains(cible) && !cible.closest('input,select,textarea,[role=dialog]:not(.fe)')) g = { y, dernier: y, t: performance.now(), v: 0, corps: cible.closest('.fe-c'), pris: false };
    };
    const bouge = (y: number, e: Event) => {
      if (!g) return;
      const d = y - g.y;
      const t = performance.now();
      if (!g.pris) {
        if (Math.abs(d) < 6) return;
        if (g.corps && g.corps.scrollHeight > g.corps.clientHeight + 1 && (d < 0 || g.corps.scrollTop > 0)) { g = null; return; }
        Object.assign(g, { pris: true, y, dernier: y });
        return;
      }
      if (e.cancelable) e.preventDefault();
      if (t > g.t) g.v = .6 * (y - g.dernier) / (t - g.t) + .4 * g.v;
      Object.assign(g, { dernier: y, t });
      el.style.transition = 'none';
      el.style.transform = `translateY(${d > 0 ? d : d * .12}px)`;
    };
    const fin = () => {
      const f = g;
      g = null;
      if (!f?.pris) return;
      glisse = true;
      const d = f.dernier - f.y;
      const vitesse = performance.now() - f.t > 90 ? 0 : f.v;
      if (vitesse > .45 || (d > el.offsetHeight / 3 && vitesse > -.2)) finir.current(); else { el.style.transition = ''; el.style.transform = ''; }
    };
    const pose = (e: TouchEvent) => debut(e.touches[0].clientY, e.target);
    const tire = (e: TouchEvent) => bouge(e.touches[0].clientY, e);
    const presse = (e: PointerEvent) => { if (e.pointerType === 'mouse') debut(e.clientY, e.target); };
    const deplace = (e: PointerEvent) => { if (e.pointerType === 'mouse') bouge(e.clientY, e); };
    const leve = (e: PointerEvent) => { if (e.pointerType === 'mouse') fin(); };
    // Lâcher la feuille sur un bouton n'est pas l'avoir touché.
    const clic = (e: MouseEvent) => { if (glisse) { glisse = false; e.stopPropagation(); e.preventDefault(); } };
    el.addEventListener('touchstart', pose, { passive: true }); el.addEventListener('touchmove', tire, { passive: false });
    el.addEventListener('touchend', fin); el.addEventListener('touchcancel', fin);
    el.addEventListener('pointerdown', presse); el.addEventListener('click', clic, true);
    window.addEventListener('pointermove', deplace); window.addEventListener('pointerup', leve);
    return () => {
      el.removeEventListener('touchstart', pose); el.removeEventListener('touchmove', tire);
      el.removeEventListener('touchend', fin); el.removeEventListener('touchcancel', fin);
      el.removeEventListener('pointerdown', presse); el.removeEventListener('click', clic, true);
      window.removeEventListener('pointermove', deplace); window.removeEventListener('pointerup', leve);
    };
  }, [el]);

  const hauteur = useRef(0);
  useLayoutEffect(() => {
    if (!el) return;
    const h = el.offsetHeight;
    if (hauteur.current && Math.abs(hauteur.current - h) > 2 && !calme()) el.animate([{ height: `${hauteur.current}px` }, { height: `${h}px` }], { duration: 240, easing: 'cubic-bezier(.32,.72,0,1)' });
    const o = new ResizeObserver(() => { if (!el.getAnimations().length) hauteur.current = el.offsetHeight; });
    o.observe(el);
    return () => o.disconnect();
  }, [el, vue]);

  return (
    <Dialog.Root open onOpenChange={o => { if (!o) partir(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fen-voile" />
        {/* Ouvrir ne prend pas le focus d'un champ : au téléphone, il lèverait le clavier. */}
        <Dialog.Content ref={setEl} className="fe" aria-describedby={undefined} {...(label ? { 'aria-label': label, 'aria-labelledby': undefined } : {})} onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}>
          <div className="fe-poig" />
          <div className="fe-t">{avant}<div><Dialog.Title asChild><h3>{titre}</h3></Dialog.Title>{sous}</div>{apres}
            <button type="button" className="i" aria-label="Fermer" onClick={partir}><Ic n="x" /></button></div>
          <div className="fe-c">{children}</div>
          {pied && <div className="fe-p">{pied}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

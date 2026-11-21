import { useId } from 'react';

const TRAIT = 'M7.4 21.4 L10.6 18 L13.2 20.4 L16 16 L18.8 18.6 L24.6 12.4';

/** LE SYMBOLE, EN LIGNE — un disque or, la courbe qui monte et son repère.
 *
 *  ⚠️ LES COULEURS SONT FIGÉES, et c'est voulu : le disque or se lit sur la
 *  barre latérale CLAIRE comme sur la sombre. La courbe est ivoire, mais c'est
 *  sa RÉSERVE — le fond qui passe au travers du disque — qui la dessine ; sur
 *  fond clair elle se lit donc encore.
 *
 *  ⚠️ LES MASQUES PORTENT UN IDENTIFIANT PAR INSTANCE. Le symbole paraît
 *  plusieurs fois sur une page ; deux masques de même `id`, et le navigateur
 *  prend le premier venu.
 *
 *  Le tracé est celui de `brandkit/logo/svg/symbole-or.svg`, recopié dans
 *  `public/marque/` (symbole, favicon, icônes) pour les usages hors React. Ils
 *  bougent ensemble.
 */
export function SymboleHodos({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 32 32" className={className} role="img" aria-label="HodosLift">
      <title>HodosLift</title>
      <mask id={`hl-${id}`}>
        <rect width="32" height="32" fill="#fff" />
        <circle cx="16" cy="16" r="11.6" fill="none" stroke="#000" strokeWidth="1.3" />
        <path d={TRAIT} fill="none" stroke="#000" strokeWidth="3.9" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx="16" cy="16" r="3.9" fill="#000" />
      </mask>
      <circle cx="16" cy="16" r="15" fill="#D4A843" mask={`url(#hl-${id})`} />
      <mask id={`hl-${id}-n`}>
        <rect width="32" height="32" fill="#fff" />
        <circle cx="16" cy="16" r="1.5" fill="#000" />
      </mask>
      <g mask={`url(#hl-${id}-n)`}>
        <path d={TRAIT} fill="none" stroke="#EEECF2" strokeWidth="2.3" strokeLinejoin="miter" />
        <circle cx="16" cy="16" r="3.1" fill="#EEECF2" />
      </g>
    </svg>
  );
}

/** LE NOM, « Lift » en or : le reste suit la couleur du texte qui l'entoure. */
export function NomHodosLift() {
  return <>Hodos<span className="text-gold">Lift</span></>;
}

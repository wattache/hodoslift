import brut from './icones.svg?raw';

/** Les symboles de la maquette, montés une fois : `<Ic n="…">` les cite. */
export function PlancheDIcones() {
  return <div hidden dangerouslySetInnerHTML={{ __html: brut }} />;
}

export function Ic({ n, tourne }: { n: string; tourne?: number }) {
  return (
    <svg className="ic" aria-hidden style={tourne ? { transform: `rotate(${tourne}deg)` } : undefined}>
      <use href={`#${n}`} />
    </svg>
  );
}

/** Le symbole de la marque, aux couleurs du thème de la bêta. */
export function Symbole() {
  return (
    <svg className="ic" viewBox="0 0 32 32" aria-hidden>
      <mask id="hl-marque">
        <rect width="32" height="32" fill="#fff" />
        <circle cx="16" cy="16" r="11.6" fill="none" stroke="#000" strokeWidth="1.3" />
        <path d={TRAIT} fill="none" stroke="#000" strokeWidth="3.9" strokeLinejoin="round" strokeLinecap="round" />
      </mask>
      <circle cx="16" cy="16" r="15" fill="var(--gold)" mask="url(#hl-marque)" />
      <path d={TRAIT} fill="none" stroke="var(--fg)" strokeWidth="2.3" />
      <circle cx="16" cy="16" r="3.1" fill="var(--fg)" />
    </svg>
  );
}

const TRAIT = 'M7.4 21.4 L10.6 18 L13.2 20.4 L16 16 L18.8 18.6 L24.6 12.4';

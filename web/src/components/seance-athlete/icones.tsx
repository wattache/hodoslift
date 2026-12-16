/** Les pictogrammes des maquettes, trait pour trait : 16 px, trait de 1.7. */

const Svg = ({ children, vue = 16 }: { children: React.ReactNode; vue?: number }) => (
  <svg className="ic" viewBox={`0 0 ${vue} ${vue}`} aria-hidden focusable="false">{children}</svg>
);

export const ChevronBas = () => <Svg><path d="M4 6l4 4 4-4" /></Svg>;
export const ChevronHaut = () => <Svg><path d="M4 10l4-4 4 4" /></Svg>;
export const ChevronGauche = () => <Svg><path d="M10 4L6 8l4 4" /></Svg>;
export const ChevronDroite = () => <Svg><path d="M6 4l4 4-4 4" /></Svg>;
export const Horloge = () => <Svg><circle cx="8" cy="9" r="5" /><path d="M8 6.5V9l1.6 1.2M6.5 2h3" /></Svg>;
export const Croix = () => <Svg><path d="M4 4l8 8M12 4l-8 8" /></Svg>;
export const Cible = () => <Svg><circle cx="8" cy="8" r="5.5" /><circle cx="8" cy="8" r="2" /></Svg>;
export const Coche = () => <Svg><path d="M3.5 8.5l3 3 6-7" /></Svg>;
export const NuageBarre = () => <Svg><path d="M4.5 12h7a3 3 0 00.4-6 4 4 0 00-7.6-1M2 2l12 12" /></Svg>;
export const Alerte = () => <Svg><circle cx="8" cy="8" r="6" /><path d="M8 5v3.5M8 11h.01" /></Svg>;
export const Lecture = () => <Svg><path d="M5 3.5v9l7-4.5z" /></Svg>;
export const Calendrier = () => (
  <Svg vue={32}><rect x="5" y="7" width="22" height="20" rx="3" /><path d="M5 13h22M11 4v6M21 4v6" /></Svg>
);

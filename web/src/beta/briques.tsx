import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Popover from '@radix-ui/react-popover';

import type { ExerciseEditing } from '@/api/types';
import { DEFILE_HORS_FENETRE } from '@/lib/defile-hors-fenetre';
import { Ic } from './icones';
import { series } from './seance';

export function Carte({ titre, droite, c = 'c12', tab, className = '', children, style }: {
  titre?: ReactNode; droite?: ReactNode; c?: string; tab?: boolean; className?: string; children: ReactNode; style?: CSSProperties;
}) {
  return (
    <section className={`card ${tab ? 'tab' : ''} ${c} ${className}`} style={style}>
      {titre && <div className="ch"><h3>{titre}</h3>{droite}</div>}
      {children}
    </section>
  );
}

export function Seg<T extends string>({ valeur, choix, onChoisir, label, plein, disabled }: {
  valeur: T | null; choix: readonly (readonly [T, ReactNode])[]; onChoisir: (v: T) => void; label: string; plein?: boolean; disabled?: boolean;
}) {
  return (
    <div className={`seg ${plein ? 'pl' : ''}`} role="group" aria-label={label}>
      {choix.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={valeur === v} disabled={disabled} onClick={() => onChoisir(v)}>{t}</button>
      ))}
    </div>
  );
}

export function Vide({ ic = 'halt', titre, children, action }: { ic?: string; titre: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card vide c12">
      <span className="i r rd"><Ic n={ic} /></span>
      <h2>{titre}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Recherche({ valeur, onChange, invite }: { valeur: string; onChange: (v: string) => void; invite: string }) {
  return (
    <span className="rech">
      <Ic n="cherche" />
      <input className="in" type="search" value={valeur} onChange={e => onChange(e.target.value)} placeholder={invite} aria-label={invite} />
    </span>
  );
}

/** « 2 sur 4 », le temps que l'exercice est en cours ; rien avant, ni après. */
export function EnCours({ x }: { x: ExerciseEditing }) {
  const S = series(x);
  const n = S.filter(s => s.faite).length;
  return n && n < S.length ? <span className="mut pt">{n} sur {S.length}</span> : null;
}

/* ── Menus ── */
export type Entree =
  | { h: string }
  | { t: ReactNode; ic?: string; f: () => void; x?: boolean; on?: boolean; off?: boolean; garde?: boolean };

type Entrees = (Entree | null | false | undefined)[];

export function Menu({ entrees, children, align = 'start', recherche }: {
  /** Une fonction quand la liste est longue : elle ne se construit qu'à l'ouverture. */
  entrees: Entrees | (() => Entrees); children: ReactNode; align?: 'start' | 'end' | 'center'; recherche?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [q, setQ] = useState('');
  const plie = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const L = (!ouvert ? [] : typeof entrees === 'function' ? entrees() : entrees).filter((e): e is Entree => !!e)
    .filter(e => !q || ('t' in e && typeof e.t === 'string' && plie(e.t).includes(plie(q))));
  return (
    <Popover.Root open={ouvert} onOpenChange={o => { setOuvert(o); setQ(''); }}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="pop" align={align} sideOffset={6} collisionPadding={10} {...DEFILE_HORS_FENETRE}>
          {recherche && <input className="q" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={recherche} aria-label={recherche}
            onKeyDown={e => {
              if (e.key !== 'Enter') return;
              const p = L.find(x => 'f' in x && !x.off);
              if (p && 'f' in p) { setOuvert(false); p.f(); }
            }} />}
          {L.map((e, i) => 'h' in e
            ? <h5 key={i}>{e.h}</h5>
            : (
              <button key={i} type="button" disabled={e.off} className={`m ${e.x ? 'x' : ''} ${e.on ? 'on' : ''}`}
                      onClick={() => { if (!e.garde) setOuvert(false); e.f(); }}>
                {e.ic && <Ic n={e.ic} />}{e.t}
              </button>
            ))}
          {recherche && L.length === 0 && <p className="ter" style={{ padding: '8px 13px' }}>Rien à ce nom</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Un champ s'écrit quand on le quitte : fermer en cliquant à côté le quitte d'abord. */
export function rendreLaFrappe() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/* ── Fenêtre ── */
export function Fenetre({ ouverte, onFermer, titre, aide, className = '', children }: {
  ouverte: boolean; onFermer: () => void; titre: ReactNode; aide?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <Dialog.Root open={ouverte} onOpenChange={o => { if (!o) { rendreLaFrappe(); onFermer(); } }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fen-voile" />
        <Dialog.Content className={`fen ${className}`} aria-describedby={undefined}>
          <Dialog.Title asChild><h3>{titre}</h3></Dialog.Title>
          {aide && <p>{aide}</p>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Une question à une réponse écrite. */
export function FenetreTexte({ titre, aide, label, valeur = '', ok = 'Enregistrer', long, onFermer, onValider }: {
  titre: ReactNode; aide?: ReactNode; label: string; valeur?: string; ok?: string; long?: boolean; onFermer: () => void; onValider: (v: string) => void;
}) {
  const [v, setV] = useState(valeur);
  const valider = () => { onValider(v.trim()); onFermer(); };
  return (
    <Fenetre ouverte onFermer={onFermer} titre={titre} aide={aide}>
      <form onSubmit={e => { e.preventDefault(); valider(); }}>
        <label>{label}
          {long
            ? <textarea className="in" style={{ marginTop: 6 }} rows={4} autoFocus value={v} onChange={e => setV(e.target.value)} />
            : <input autoFocus value={v} onChange={e => setV(e.target.value)} />}
        </label>
        <div className="f">
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o">{ok}</button>
        </div>
      </form>
    </Fenetre>
  );
}

/** Un champ qui n'écrit qu'à la sortie, ou à Entrée. */
export function Champ({ valeur, onValider, className = '', label, colonne, ...p }: {
  /** Entrée passe au champ suivant de la même colonne. */
  colonne?: string;
  valeur: string; onValider: (v: string) => void; className?: string; label: string;
  inputMode?: 'decimal' | 'numeric' | 'text'; placeholder?: string; disabled?: boolean; style?: CSSProperties; type?: string; onFocus?: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void; list?: string; min?: string;
}) {
  const [v, setV] = useState(valeur);
  const ref = useRef<HTMLInputElement>(null);
  const annule = useRef(false);
  useEffect(() => { setV(valeur); }, [valeur]);
  useAvantDePartir(v !== valeur && !annule.current, () => onValider(v.trim()));
  return (
    <input ref={ref} {...p} data-colonne={colonne} className={className} aria-label={label} value={v} onChange={e => setV(e.target.value)}
           onFocus={e => { if (p.type !== 'date') e.target.select(); p.onFocus?.(); }}
           onBlur={() => {
             if (annule.current) { annule.current = false; setV(valeur); return; }
             if (v !== valeur) onValider(v.trim());
           }}
           onKeyDown={e => {
             if (e.key === 'Escape') { annule.current = true; ref.current?.blur(); }
             p.onKeyDown?.(e);
             if (e.key === 'Enter' && !e.defaultPrevented) {
               e.preventDefault();
               const L = colonne ? [...document.querySelectorAll<HTMLInputElement>(`[data-colonne="${colonne}"]`)] : [];
               const suivant = L[L.indexOf(e.currentTarget) + 1];
               if (suivant) suivant.focus(); else e.currentTarget.blur();
             }
           }} />
  );
}

/** Un champ s'écrit quand on le quitte ; fermer l'onglet ne le quitte pas. La saisie part donc
 *  AVANT la garde de `patchs-en-attente`, qui retient l'onglet tant qu'il reste à enregistrer. */
export function useAvantDePartir(aEcrire: boolean, ecrire: () => void) {
  const dernier = useRef(ecrire);
  dernier.current = ecrire;
  useEffect(() => {
    if (!aEcrire) return;
    let parti = false;
    const partir = () => { if (!parti) { parti = true; dernier.current(); } };
    const cache = () => { if (document.visibilityState === 'hidden') partir(); };
    window.addEventListener('beforeunload', partir, { capture: true });
    document.addEventListener('visibilitychange', cache);
    return () => { window.removeEventListener('beforeunload', partir, { capture: true }); document.removeEventListener('visibilitychange', cache); };
  }, [aEcrire]);
}

/** Une note longue : écrite à la sortie du champ. */
export function Zone({ valeur, onValider, label, placeholder, disabled, autoFocus }: {
  valeur: string; onValider: (v: string) => void; label: string; placeholder?: string; disabled?: boolean; autoFocus?: boolean;
}) {
  const [v, setV] = useState(valeur);
  useEffect(() => { setV(valeur); }, [valeur]);
  useAvantDePartir(v !== valeur, () => onValider(v.trim()));
  return <textarea className="in" aria-label={label} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} value={v}
                   onChange={e => setV(e.target.value)} onBlur={() => { if (v !== valeur) onValider(v.trim()); }} />;
}

export const plur = (n: number, m: string) => `${n} ${m}${n > 1 ? 's' : ''}`;

/** La largeur du cadre de l'app : c'est elle, et non la fenêtre, qui dit « téléphone ». */
export function useLarge(max = 760): boolean {
  const [petit, setPetit] = useState(() => window.innerWidth <= max);
  useEffect(() => {
    const m = window.matchMedia(`(max-width:${max}px)`);
    const lire = () => setPetit(m.matches);
    lire();
    m.addEventListener('change', lire);
    return () => m.removeEventListener('change', lire);
  }, [max]);
  return !petit;
}

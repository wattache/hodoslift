import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { mmss } from './seance';

const CLE = 'eitri-beta-repos';
interface Repos { total: number; fin: number; reste: number | null }
const lire = (): Repos | null => {
  try {
    const r = JSON.parse(localStorage.getItem(CLE) ?? 'null') as Repos | null;
    return r && (r.reste !== null || r.fin > Date.now()) ? r : null;
  } catch { return null; }
};

/** Le repos en cours. Il tient sur une heure de fin, pas sur un décompte : quitter l'app ne l'arrête pas. */
export function useRepos() {
  const [repos, setRepos] = useState<Repos | null>(lire);
  const poser = (r: Repos | null) => {
    try { if (r) localStorage.setItem(CLE, JSON.stringify(r)); else localStorage.removeItem(CLE); } catch { /* sans disque, il vit à l'écran */ }
    setRepos(r);
  };
  return { repos, poser, lancer: (s: number) => { if (s > 0) poser({ total: s, fin: Date.now() + s * 1000, reste: null }); } };
}

export function CarteDuRepos({ repos, poser }: { repos: Repos; poser: (r: Repos | null) => void }) {
  const [, battre] = useState(0);
  const finir = useRef(poser);
  finir.current = poser;
  useEffect(() => {
    if (repos.reste !== null) return;
    const id = window.setInterval(() => {
      if (repos.fin <= Date.now()) { finir.current(null); if (document.visibilityState === 'visible') toast('Repos terminé'); } else battre(n => n + 1);
    }, 250);
    return () => window.clearInterval(id);
  }, [repos]);
  const s = Math.max(0, repos.reste ?? Math.ceil((repos.fin - Date.now()) / 1000));
  const pause = repos.reste !== null;
  return (
    <div className="card repos">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>Repos</b><span className="mut">sur {mmss(String(repos.total))}</span></div>
      <div className="tps" role="timer">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</div>
      <div className="pr"><i style={{ width: `${Math.min(100, (s / repos.total) * 100)}%` }} /></div>
      <div className="ma">
        <button type="button" className="b" onClick={() => poser(pause ? { ...repos, fin: Date.now() + s * 1000, reste: null } : { ...repos, reste: s })}>{pause ? 'Reprendre' : 'Pause'}</button>
        <button type="button" className="b" onClick={() => poser({ total: repos.total + 30, fin: repos.fin + 30_000, reste: pause ? s + 30 : null })}>+30 s</button>
        <button type="button" className="b" onClick={() => poser(null)}>Passer</button>
      </div>
    </div>
  );
}

import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { Fenetre } from './briques';
import { Ic } from './icones';
import { fr } from './seance';

interface Props {
  titre: string; unite: string; valeur: string; pas: number;
  /** Le champ accepte autre chose qu'un nombre : « PDC », « 8+2 ». */
  texte?: boolean; onFermer: () => void; onValider: (v: string) => void;
}

export function Clavier({ aide, ...p }: Props & { aide?: string }) {
  return <Fenetre ouverte onFermer={p.onFermer} titre={p.titre} aide={aide} className="clav"><Touches {...p} /></Fenetre>;
}

/** De grosses touches pour une charge ou des répétitions ; le vrai clavier marche aussi. */
export function Touches({ titre, unite, valeur, pas, texte, onFermer, onValider }: Props) {
  const [v, setV] = useState(valeur.replace('.', ','));
  const [neuf, setNeuf] = useState(true);
  const [lettres, setLettres] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const nombre = Number(v.replace(',', '.')) || 0;
  const ajouter = (d: number) => { setV(fr(Math.max(0, nombre + d))); setNeuf(true); };
  const taper = (t: string) => { setV((neuf ? '' : v) + t); setNeuf(false); };
  // Le téléphone ne relit `inputMode` qu'au focus, et n'ouvre son clavier que dans le geste lui-même.
  const changerDeClavier = () => {
    flushSync(() => setLettres(!lettres));
    champ.current?.blur();
    champ.current?.focus();
  };
  return (
    <form onSubmit={e => { e.preventDefault(); onValider(v.trim()); onFermer(); }}>
      <div className="eq"><input ref={champ} className="in" autoFocus inputMode={lettres ? 'text' : 'none'} autoComplete="off" aria-label={titre} value={v} onFocus={e => e.target.select()} onChange={e => { setV(e.target.value); setNeuf(false); }} /><span>{unite}</span></div>
      {!lettres && (
        <>
          <div className="tch p2"><button type="button" className="b" onClick={() => ajouter(-pas)}>−{fr(pas)}</button><button type="button" className="b" onClick={() => ajouter(pas)}>+{fr(pas)}</button></div>
          <div className="tch">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0'].map(t => <button key={t} type="button" className="b" onClick={() => taper(t)}>{t}</button>)}
            <button type="button" className="b" aria-label="Effacer" onClick={() => { setV(v.slice(0, -1)); setNeuf(false); }}><Ic n="suppr" /></button>
          </div>
        </>
      )}
      {texte && <button type="button" className="b g lettres" style={{ width: '100%', marginTop: 8 }} onClick={changerDeClavier}>{lettres ? 'Revenir aux chiffres' : 'Clavier du téléphone'}</button>}
      <div className="f"><button type="button" className="b" onClick={onFermer}>Annuler</button><button className="b o" style={{ flex: 1 }}>Valider</button></div>
    </form>
  );
}

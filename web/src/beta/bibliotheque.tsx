import { useMemo, useState } from 'react';

import type { LibraryCategory, LibraryEntry } from '@/api/types';
import { useCreateLibraryEntry, useLibrary, usePatchLibraryEntry, usePoserLaVideo } from '@/api/hooks/use-library';
import { useMe } from '@/api/hooks/use-me';
import { toastSaveError } from '@/lib/save-error';
import { domaineApresBascule } from '@/views/library';
import { Fenetre, FenetreTexte, Menu, Recherche, Seg, Vide } from './briques';
import { Burger } from './coque';
import { Ic } from './icones';
import { nomEx } from './seance';
import './lot-d.css';

const GENRES: readonly (readonly [LibraryCategory, string])[] = [
  ['exercices', 'Exercices'], ['variantes', 'Variantes'], ['tempos', 'Tempos'], ['assistances', 'Assistances'], ['formats', 'Formats'],
];
type Filtre = 'tous' | 'comp' | 'coach' | 'kine';

const estAuCoach = (e: LibraryEntry) => !e.competition && e.domaine !== 'kine';
const estAuKine = (e: LibraryEntry) => !e.competition && (e.domaine === 'kine' || e.domaine === 'les_deux');
const FILTRES: Record<Filtre, (e: LibraryEntry) => boolean> = {
  tous: () => true, comp: e => !!e.competition, coach: estAuCoach, kine: estAuKine,
};
const plie = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** La bibliothèque : une table par genre. Le mouvement de compétition ne « fait
 *  progresser » rien et n'a pas de métier : ces deux colonnes le laissent vide. */
export function Bibliotheque() {
  const { data: me } = useMe();
  const { data: lib, isLoading } = useLibrary();
  const patch = usePatchLibraryEntry();
  const poserLaVideo = usePoserLaVideo();
  const [genre, setGenre] = useState<LibraryCategory>('exercices');
  const [choisi, setFiltre] = useState<Filtre | null>(null);
  // Un kiné qui n'est pas coach arrive sur ses exercices.
  const filtre: Filtre = choisi ?? (me?.isKine && !me.isCoach ? 'kine' : 'tous');
  const [q, setQ] = useState('');
  const [ajout, setAjout] = useState(false);
  const [renomme, setRenomme] = useState<LibraryEntry | null>(null);
  const [filme, setFilme] = useState<LibraryEntry | null>(null);

  const ecrit = !!me?.isCoach || !!me?.isKine || !!me?.isAdmin;
  const entrees = useMemo(() => lib?.[genre] ?? [], [lib, genre]);
  const mouvements = useMemo(() => (lib?.exercices ?? []).filter(e => e.competition).map(e => e.name), [lib]);
  const exos = genre === 'exercices';
  const L = entrees.filter(e => (!exos || FILTRES[filtre](e)) && plie(e.name).includes(plie(q.trim())));
  const ecrire = (id: string, p: Parameters<typeof patch.mutate>[0]['patch']) => patch.mutate({ id, patch: p }, { onError: toastSaveError });

  return (
    <div className="pg">
      <h1 className="cd"><Burger />Bibliothèque
        {ecrit && <span className="r1"><button type="button" className="b o" onClick={() => setAjout(true)}>{exos ? 'Ajouter un exercice' : 'Ajouter'}</button></span>}
      </h1>
      <div className="row">
        <Seg label="Type" valeur={genre} onChoisir={setGenre} choix={GENRES.map(([v, t]) => [v, `${t} ${lib?.[v]?.length ?? ''}`] as const)} />
        {exos && <Seg label="Filtre" valeur={filtre} onChoisir={setFiltre}
                      choix={[['tous', 'Tous'], ['comp', 'Compétition'], ['coach', 'Coach'], ['kine', 'Kiné']]} />}
        <div className="r1"><Recherche valeur={q} onChange={setQ} invite="Chercher" /></div>
      </div>

      {L.length > 0 ? (
        <div className="card tab">
          <table className={`t ${exos ? 't-lib' : 't-nom'}`}>
            <thead><tr><th>Nom</th>{exos && <><th>Fait progresser</th><th>Proposé à</th><th>Vidéos</th></>}{ecrit && <th><span className="sr-only">Renommer</span></th>}</tr></thead>
            <tbody>
              {L.map(e => (
                <tr key={e.id} data-entree={e.name}>
                  <td><b>{nomEx(e.name)}</b>{e.competition && <span className="tag or">Compétition</span>}</td>
                  {exos && (
                    <>
                      <td>{estAuCoach(e) && <Soutiens entree={e} mouvements={mouvements} onChange={ecrit ? supports => ecrire(e.id, { supports }) : undefined} />}</td>
                      <td>{!e.competition && <Metiers entree={e} onChange={ecrit ? domaine => ecrire(e.id, { domaine }) : undefined} />}</td>
                      <td>
                        {(e.videos ?? []).map(v => (
                          <Menu key={v.variantes.join('|')} entrees={[
                            { t: 'Voir la vidéo', ic: 'film', f: () => { window.open(v.url, '_blank', 'noopener,noreferrer'); } },
                            ecrit && { t: 'Retirer la vidéo', ic: 'bin', x: true, f: () => poserLaVideo.mutate({ id: e.id, variantes: v.variantes, url: null }, { onError: toastSaveError }) },
                          ]}>
                            <button type="button" className="fil bleu"><Ic n="film" />{v.variantes.length ? v.variantes.join(' + ') : 'Sans variante'}</button>
                          </Menu>
                        ))}
                        {ecrit && <button type="button" className="fil ter" aria-label={`Ajouter une vidéo à ${e.name}`} onClick={() => setFilme(e)}><Ic n="plus" />Vidéo</button>}
                      </td>
                    </>
                  )}
                  {ecrit && <td className="n"><button type="button" className="i" aria-label={`Renommer ${e.name}`} onClick={() => setRenomme(e)}><Ic n="pen" /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !isLoading && (
        <Vide ic="lib" titre={q ? 'Rien à ce nom' : 'Rien ici'}>{ecrit ? 'Ajoute-le, il sera proposé dans les séances.' : undefined}</Vide>
      )}

      {ajout && <Ajout genre={genre} filtre={filtre} nom={q} mouvements={mouvements} onFermer={() => setAjout(false)} />}
      {renomme && <FenetreTexte titre="Renommer" label="Nom" valeur={renomme.name} onFermer={() => setRenomme(null)}
                                onValider={v => { if (v && v !== renomme.name) ecrire(renomme.id, { name: v }); }} />}
      {filme && <AjoutVideo entree={filme} variantes={(lib?.variantes ?? []).map(v => v.name)} onFermer={() => setFilme(null)}
                            onPoser={(variantes, url) => poserLaVideo.mutate({ id: filme.id, variantes, url }, { onError: toastSaveError })} />}
    </div>
  );
}

function Soutiens({ entree, mouvements, onChange }: { entree: LibraryEntry; mouvements: string[]; onChange?: (s: string[]) => void }) {
  const s = entree.supports ?? [];
  const texte = s.length ? s.map(nomEx).join(', ') : <span className="ter">Aucun mouvement</span>;
  if (!onChange) return <>{texte}</>;
  return (
    <Menu entrees={mouvements.map(m => ({ t: m, on: s.includes(m), garde: true, f: () => onChange(s.includes(m) ? s.filter(x => x !== m) : [...s, m]) }))}>
      <button type="button" className="fil" aria-label={`Ce que ${entree.name} fait progresser`}>{texte}<Ic n="chev" /></button>
    </Menu>
  );
}

function Metiers({ entree, onChange }: { entree: LibraryEntry; onChange?: (d: NonNullable<LibraryEntry['domaine']>) => void }) {
  const domaine = entree.domaine ?? 'coach';
  if (!onChange) return <span className="mut">{domaine === 'les_deux' ? 'Coach et kiné' : domaine === 'kine' ? 'Kiné' : 'Coach'}</span>;
  return (
    <span className="duo-b">
      {(['coach', 'kine'] as const).map(p => (
        <button key={p} type="button" className="b p" aria-pressed={domaine === p || domaine === 'les_deux'}
                onClick={() => { const d = domaineApresBascule(domaine, p); if (d !== domaine) onChange(d); }}>
          {p === 'coach' ? 'Coach' : 'Kiné'}
        </button>
      ))}
    </span>
  );
}

function Ajout({ genre, filtre, nom, mouvements, onFermer }: {
  genre: LibraryCategory; filtre: Filtre; nom: string; mouvements: string[]; onFermer: () => void;
}) {
  const creer = useCreateLibraryEntry();
  const [v, setV] = useState(nom);
  const [sorte, setSorte] = useState<'comp' | 'coach' | 'kine'>(filtre === 'tous' ? 'coach' : filtre);
  const [supports, setSupports] = useState<string[]>([]);
  const exos = genre === 'exercices';
  const valider = () => {
    if (!v.trim()) return;
    creer.mutate({
      category: genre, name: v.trim(),
      ...(exos ? { competition: sorte === 'comp' } : {}),
      ...(exos && sorte === 'coach' && supports.length ? { supports } : {}),
      ...(exos && sorte === 'kine' ? { domaine: 'kine' as const } : {}),
    }, { onError: toastSaveError });
    onFermer();
  };
  return (
    <Fenetre ouverte onFermer={onFermer} titre={exos ? 'Ajouter un exercice' : `Ajouter aux ${GENRES.find(g => g[0] === genre)![1].toLowerCase()}`}>
      <form onSubmit={e => { e.preventDefault(); valider(); }}>
        <label>Nom<input autoFocus value={v} onChange={e => setV(e.target.value)} /></label>
        {exos && (
          <div className="fen-bl"><Seg plein label="Sorte d'exercice" valeur={sorte} onChoisir={setSorte}
                                       choix={[['coach', 'Coach'], ['kine', 'Kiné'], ['comp', 'Compétition']]} /></div>
        )}
        {exos && sorte === 'coach' && (
          <div className="lab fen-bl">Fait progresser
            <div className="ma">
              {mouvements.map(m => (
                <button key={m} type="button" className="b p" aria-pressed={supports.includes(m)}
                        onClick={() => setSupports(s => s.includes(m) ? s.filter(x => x !== m) : [...s, m])}>{m}</button>
              ))}
            </div>
          </div>
        )}
        <div className="f">
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o" disabled={!v.trim()}>Ajouter</button>
        </div>
      </form>
    </Fenetre>
  );
}

/** Une vidéo par combinaison de variantes : la reposer remplace la précédente. */
function AjoutVideo({ entree, variantes, onPoser, onFermer }: {
  entree: LibraryEntry; variantes: string[]; onPoser: (variantes: string[], url: string) => void; onFermer: () => void;
}) {
  const [url, setUrl] = useState('');
  const [V, setV] = useState<string[]>([]);
  return (
    <Fenetre ouverte onFermer={onFermer} titre="Ajouter une vidéo" aide={entree.name}>
      <form onSubmit={e => { e.preventDefault(); if (!url.trim()) return; onPoser(V, url.trim()); onFermer(); }}>
        <label>Lien YouTube<input autoFocus value={url} onChange={e => setUrl(e.target.value)} placeholder="https://youtu.be/…" /></label>
        <label>Variantes montrées
          <select className="in" value="" onChange={e => { const v = e.target.value; if (v) setV(l => l.includes(v) ? l : [...l, v]); }}>
            <option value="">{V.length ? 'Ajouter une variante' : 'Sans variante'}</option>
            {variantes.filter(v => !V.includes(v)).map(v => <option key={v}>{v}</option>)}
          </select>
        </label>
        {V.length > 0 && (
          <div className="ma">
            {V.map(v => <button key={v} type="button" className="b p" aria-label={`Retirer ${v}`} onClick={() => setV(l => l.filter(x => x !== v))}>{v}<Ic n="x" /></button>)}
          </div>
        )}
        <div className="f">
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o" disabled={!url.trim()}>Ajouter</button>
        </div>
      </form>
    </Fenetre>
  );
}

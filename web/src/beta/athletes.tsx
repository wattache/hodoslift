import { useMemo, useState } from 'react';

import { useCompetitions } from '@/api/hooks/use-competitions';
import { useGuichet } from '@/api/hooks/use-guichet';
import { nextCompetitionOf } from '@/lib/athlete';
import { Recherche, Seg, Vide } from './briques';
import { AVoir } from './a-voir';
import { AjouterAthlete, Burger, nomComplet, useAVoir, useOuvrirAthlete } from './coque';
import { useRegard } from './contexte';
import { addDays, AUJ, court, daysBetween, maju, nomDuJour } from './dates';
import { Ic } from './icones';
import { sansAccent } from './seance';
import { useEnCours, type AthleteEnCours } from './use-en-cours';

type Filtre = 'tous' | 'voir' | 'mal' | 'suite' | 'arch';
type Tri = 'nom' | 'bloc' | 'comp' | 'der' | 'assid';

const COLONNES = 11;
/** Le lundi de la semaine d'un jour. */
const lundi = (iso: string) => addDays(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));

export function Athletes() {
  const r = useRegard();
  const { kineSeul } = r;
  const aVoir = useAVoir();
  const { data: file } = useGuichet();
  const { data: enCours } = useEnCours(r.staff);
  const { data: comps = [] } = useCompetitions();
  const ouvrir = useOuvrirAthlete();
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [tri, setTri] = useState<Tri>('nom');
  const [q, setQ] = useState('');
  const [ajout, setAjout] = useState(false);

  const S0 = addDays(lundi(AUJ()), -14);
  const rang = (d: string) => Math.floor(daysBetween(S0, d) / 7);

  const lignes = useMemo(() => {
    const par = new Map((enCours ?? []).map(e => [e.athleteId, e]));
    return r.athletes.map(a => {
      const e = par.get(a.id);
      const v = aVoir.get(a.id);
      return {
        a, e, v, nom: nomComplet(a), comp: nextCompetitionOf(comps, a),
        assid: e && e.seancesPrevues > 0 ? Math.round(100 * Math.min(1, e.seancesFaites / e.seancesPrevues)) : null,
      };
    });
  }, [r.athletes, enCours, aVoir, comps]);

  type Ligne = (typeof lignes)[number];
  const F: Record<Filtre, (l: Ligne) => boolean> = {
    tous: l => !l.a.archiveLe,
    voir: l => !l.a.archiveLe && !!l.v,
    mal: l => !l.a.archiveLe && !!l.v?.douleur,
    suite: l => !l.a.archiveLe && !!l.e && l.e.suivante !== 'prete',
    arch: l => !!l.a.archiveLe,
  };
  const n = (f: Filtre) => lignes.filter(F[f]).length;
  const cle: Record<Tri, (l: Ligne) => string | number> = {
    nom: l => sansAccent(l.nom),
    bloc: l => sansAccent(l.e?.blockName ?? 'zz') + (l.e?.semaine ?? 0),
    comp: l => l.comp?.startDate ?? 'z',
    der: l => l.e?.derniereSeance ?? '',
    assid: l => l.assid ?? -1,
  };
  const L = lignes
    .filter(l => F[filtre](l) && sansAccent(`${l.nom} ${l.e?.blockName ?? ''} ${l.comp?.name ?? ''}`).includes(sansAccent(q)))
    .sort((x, y) => { const f = cle[tri]; return f(x) > f(y) ? 1 : f(x) < f(y) ? -1 : 0; });

  const Th = ({ v, children, c }: { v: Tri; children: string; c?: string }) => (
    <th className={c} aria-sort={tri === v ? 'ascending' : undefined}><button type="button" onClick={() => setTri(v)}>{children}{tri === v ? ' ↓' : ''}</button></th>
  );
  const choix: (readonly [Filtre, string])[] = [
    ['tous', `Tous ${n('tous')}`],
    ...(kineSeul ? [] : [['voir', `À voir ${file?.dossiers.length ?? 0}`] as const]),
    ['mal', `Douleur ${n('mal')}`],
    ...(kineSeul ? [] : [['suite', `À écrire ${n('suite')}`] as const]),
    ['arch', `Archivés ${n('arch')}`],
  ];

  return (
    <div className="pg aths">
      <h1 className="cd"><Burger />{kineSeul ? 'Patients' : 'Athlètes'}<span className="nb">{n('tous')}</span>
        {r.me?.isCoach && <span className="r1"><button type="button" className="b o" onClick={() => setAjout(true)}>Ajouter un athlète</button></span>}
      </h1>
      <div className="row">
        <Seg valeur={filtre} choix={choix} onChoisir={setFiltre} label="Filtre" />
        <div className="r1"><Recherche valeur={q} onChange={setQ} invite="Nom, bloc, compétition" /></div>
      </div>
      {filtre === 'voir' && !kineSeul ? <AVoir q={q} />
        : L.length === 0 ? (
          <Vide ic="cherche" titre={r.loading ? 'Chargement…' : q ? `Personne pour « ${q} »` : 'Personne ici'}
                action={q ? <button type="button" className="b" onClick={() => setQ('')}>Effacer</button> : undefined}>
            {r.loading ? '' : q ? "Vérifie l'orthographe, ou regarde dans les archivés." : 'Rien à signaler de ce côté.'}
          </Vide>
        ) : (
          <div className="card tab"><div className="def"><table className="t cl">
            <thead><tr>
              <Th v="nom">Athlète</Th><Th v="bloc">Bloc</Th>
              <th style={{ width: '32%' }}>
                <div className="fri" style={{ gridTemplateColumns: `repeat(${COLONNES},minmax(0,1fr))` }}>
                  {Array.from({ length: COLONNES }, (_, i) => <span key={i} className={i === 2 ? 'ac' : 'ter'}>{i % 2 ? '' : court(addDays(S0, i * 7))}</span>)}
                </div>
              </th>
              <Th v="comp">Compétition</Th><Th v="der">Dernière séance</Th><Th v="assid" c="n">30 jours</Th><th>Semaine suivante</th><th />
            </tr></thead>
            <tbody>{L.map(({ a, e, v, nom, comp, assid }) => {
              const recente = !!e?.derniereSeance && daysBetween(e.derniereSeance, AUJ()) < 7;
              return (
                <tr key={a.id} onClick={() => ouvrir(a.id, '/training')}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="nomb">{nom}</button>
                    {v?.douleur && <span className="tag ho" style={{ marginLeft: 8 }}>Douleur {v.note}</span>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }} className="mut">{e?.semaine ? `${e.blockName || 'Bloc'}, ${e.semaine}/${e.semaines}` : enCours ? 'À écrire' : ''}</td>
                  <td><Frise e={e} colonneComp={comp ? rang(comp.startDate) : null} rang={rang} /></td>
                  <td style={{ whiteSpace: 'nowrap' }} className="mut">{comp?.name}</td>
                  <td className={recente ? 'mut' : 'hot'}>
                    {!e ? '' : recente ? maju(nomDuJour(e.derniereSeance!)) : e.derniereSeance ? <span className="hot">{court(e.derniereSeance)}</span> : 'Aucune'}
                  </td>
                  <td className={`n ${assid !== null && assid < 80 ? 'hot' : ''}`}>{assid === null ? '' : `${assid} %`}</td>
                  <td>{e && (e.suivante === 'prete' || kineSeul
                    ? <span className={`pill ${e.suivante === 'prete' ? 'ok' : 'hs'}`}><i />{e.suivante === 'prete' ? 'Prête' : e.suivante === 'masquee' ? 'Masquée' : 'À écrire'}</span>
                    : <button type="button" className="b p" style={{ whiteSpace: 'nowrap' }}><i className="d0" style={{ margin: 0 }} />{e.suivante === 'masquee' ? 'Continuer' : 'Écrire'}</button>)}
                  </td>
                  <td className="n"><Ic n="chev" tourne={-90} /></td>
                </tr>
              );
            })}</tbody>
          </table></div></div>
        )}
      {ajout && <AjouterAthlete onFermer={() => setAjout(false)} />}
    </div>
  );
}

/** Onze semaines, deux passées : ce qui est écrit, maintenant, et la compétition. */
function Frise({ e, colonneComp, rang }: { e?: AthleteEnCours; colonneComp: number | null; rang: (d: string) => number }) {
  const ecrites = new Map((e?.frise ?? []).map(w => [rang(w.debut), w.masquee]));
  return (
    <div className="fri" style={{ gridTemplateColumns: `repeat(${COLONNES},minmax(0,1fr))` }} aria-hidden>
      {Array.from({ length: COLONNES }, (_, i) => {
        const la = ecrites.has(i);
        return <i key={i} className={i === colonneComp ? 'cp' : !la ? '' : i < 2 ? 'd' : i === 2 ? 't0' : ecrites.get(i) ? 'v' : 'f'} />;
      })}
    </div>
  );
}

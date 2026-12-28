import { useNavigate } from 'react-router-dom';

import { useGuichet, useMarquerRelue, useMarquerSignalementVu } from '@/api/hooks/use-guichet';
import type { DossierDuGuichet, DossierSeance } from '@/api/types';
import { nomAffiche } from '@/lib/athlete';
import { Vide } from './briques';
import { useRegard } from './contexte';
import { AUJ, court, daysBetween } from './dates';
import { fr, nomEx, sansAccent, tonnes } from './seance';

const cleDe = (d: DossierDuGuichet) => `${d.type}-${d.athlete.athleteId}-${d.type === 'seance' ? d.sessionId : d.type === 'semaine' ? d.weekId : d.date}`;
const quand = (d: string | null) => (!d ? '' : daysBetween(d, AUJ()) === 0 ? "aujourd'hui" : court(d));

/** Ce qui attend le coach, dans l'ordre que rend brokkr. « Vu » est une coche : ouvrir n'est pas lire. */
export function AVoir({ q }: { q: string }) {
  const { data, isLoading } = useGuichet();
  const r = useRegard();
  const navigate = useNavigate();
  const relire = useMarquerRelue();
  const vu = useMarquerSignalementVu();
  const L = (data?.dossiers ?? []).filter(d => sansAccent(`${d.athlete.firstName} ${d.athlete.lastName}`).includes(sansAccent(q)));
  if (!L.length) return <Vide titre={isLoading ? 'Chargement…' : q ? `Personne pour « ${q} »` : 'Tout est vu'}>{isLoading || q ? '' : 'Rien ne t’attend.'}</Vide>;

  const ouvrir = (d: DossierDuGuichet) => {
    r.setSelectedId(d.athlete.athleteId);
    void navigate(d.type === 'douleur' ? '/kine' : `/training?week=${d.weekId}${d.type === 'seance' ? `&session=${d.sessionId}` : ''}`);
  };
  return (
    <div className="card avoir">{L.map(d => (
      <article key={cleDe(d)}>
        <div>
          <b>{nomAffiche(d.athlete.firstName)} {nomAffiche(d.athlete.lastName)}</b>
          {d.type === 'douleur' && <>
            <p>{d.douleurs.map((x, i) => <span key={i}>{i > 0 && ', '}{x.nom} <b className={(x.intensite ?? 0) >= 4 ? 'hot' : ''}>{x.intensite} sur 10</b></span>)}</p>
            {d.douleurs.map((x, i) => x.commentaire && <p key={i} className="mut">« {x.commentaire} »</p>)}
          </>}
          {d.type === 'seance' && <Seance d={d} />}
          {d.type === 'semaine' && <p>Semaine {d.weekNumber} à écrire <span className="mut">{d.blockName}</span></p>}
        </div>
        <span className="ter qd">{quand(d.type === 'semaine' ? null : d.date)}</span>
        <div className="ge">
          <button type="button" className={d.type === 'semaine' ? 'b o' : 'b'} onClick={() => ouvrir(d)}>{d.type === 'semaine' ? 'Écrire' : 'Ouvrir'}</button>
          {d.type === 'seance' && <button type="button" className="b" disabled={relire.isPending} onClick={() => relire.mutate({ programId: d.programId, sessionId: d.sessionId })}>Vu</button>}
          {d.type === 'douleur' && <button type="button" className="b" disabled={vu.isPending} onClick={() => vu.mutate({ athleteId: d.athlete.athleteId, date: d.date })}>Vu</button>}
        </div>
      </article>
    ))}</div>
  );
}

function Seance({ d }: { d: DossierSeance }) {
  const trop = d.rpeRessenti != null && d.rpeVise != null && d.rpeRessenti > d.rpeVise + 0.05;
  return (
    <>
      <p>{d.name} <span className="mut">{d.blockName}, semaine {d.weekNumber}</span></p>
      <p className="mut">
        {d.seriesTenues} séries sur {d.seriesTotal}{d.tonnageKg ? `, ${tonnes(d.tonnageKg)}` : ''}
        {d.rpeRessenti != null && <>, <b className={trop ? 'hot' : ''}>RPE {fr(d.rpeRessenti)}</b>{d.rpeVise != null && ` visé ${fr(d.rpeVise)}`}</>}
      </p>
      <p className="ter pt">{d.exercices.map(x => [nomEx(x.name), x.charge && `${x.charge.replace('.', ',')} kg`, x.rpe && `RPE ${x.rpe.replace('.', ',')}`].filter(Boolean).join(' ')).join(' · ')}</p>
      {d.retours.map((r, i) => <p key={i} className="mut">« {r} »</p>)}
    </>
  );
}

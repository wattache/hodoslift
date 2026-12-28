import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usePatients, useRangerLeSuivi } from '@/api/hooks/use-pole-sante';
import { useSignalements } from '@/api/hooks/use-signalements';
import { useTranslation } from 'react-i18next';
import { libelleDExercice } from '@/lib/douleurs/libelles';
import { toastSaveError } from '@/lib/save-error';
import { Recherche, Seg, Vide } from './briques';
import { useRegard } from './contexte';
import { Burger } from './coque';
import { court } from './dates';
import { Ic } from './icones';
import { alerte } from './kine';
import './lot-c.css';

type Section = 'sig' | 'enc' | 'ter';

const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Le pôle santé : une liste à la fois, elle doit tenir à 40 patients suivis et 100 anciens. */
export function Sante() {
  const { t } = useTranslation();
  const r = useRegard();
  const navigate = useNavigate();
  const [section, setSection] = useState<Section>('sig');
  const [jours, setJours] = useState<'7' | '30' | '90'>('30');
  const [q, setQ] = useState('');
  const { data: signalements = [], isLoading } = useSignalements(Number(jours) as 7 | 30 | 90);
  const { data: patients = [], isLoading: patientsArrivent } = usePatients();
  const ranger = useRangerLeSuivi();

  const connus = useMemo(() => new Set(r.athletes.map(a => a.id)), [r.athletes]);
  const ouvrir = (id: string) => { r.setSelectedId(id); void navigate('/kine'); };

  const cherche = sansAccent(q.trim());
  const garde = (p: { firstName: string; lastName: string }) => sansAccent(`${p.firstName} ${p.lastName}`).includes(cherche);
  const releves = signalements.filter(garde).sort((a, b) => b.date.localeCompare(a.date)).flatMap(s => s.douleurs.map((d, i) => ({ s, d, i })));
  const enc = patients.filter(p => !p.suiviTermineLe && garde(p));
  const ter = patients.filter(p => p.suiviTermineLe && garde(p));
  const avecPatients = Boolean(r.me?.isKine) || patients.length > 0;
  const vue: Section = avecPatients ? section : 'sig';
  const liste = vue === 'enc' ? enc : ter;

  /** Un athlète que ma sélection ne connaît pas n'a pas de fiche à ouvrir. */
  const nom = (p: { athleteId: string; firstName: string; lastName: string }) => {
    const n = `${p.firstName} ${p.lastName}`;
    return connus.has(p.athleteId) ? <button type="button" className="nomb">{n}</button> : <b>{n}</b>;
  };
  const surLaLigne = (id: string) => (connus.has(id) ? () => ouvrir(id) : undefined);

  const choix: [Section, string][] = [['sig', `Relevés ${releves.length}`], ['enc', `Suivis en cours ${enc.length}`], ['ter', `Suivis terminés ${ter.length}`]];
  const vide = vue === 'sig' ? !releves.length : !liste.length;
  const attend = vue === 'sig' ? isLoading : patientsArrivent;

  return (
    <div className="pg">
      <h1 className="cd"><Burger />Pôle santé</h1>
      <div className="row">
        {avecPatients && <Seg valeur={vue} choix={choix} onChoisir={setSection} label="Section" />}
        <div className="r1">
          {vue === 'sig' && <Seg valeur={jours} choix={[['7', '7 j'], ['30', '30 j'], ['90', '90 j']]} onChoisir={setJours} label="Période" />}
          <Recherche valeur={q} onChange={setQ} invite="Chercher un athlète" />
        </div>
      </div>

      {vide ? !attend && (
        <Vide ic="coeur" titre="Personne ici">
          {q ? 'Aucun athlète à ce nom.' : vue === 'sig' ? 'Aucune douleur notée sur cette période.' : vue === 'enc' ? 'Aucun suivi en cours.' : 'Aucun suivi terminé.'}
        </Vide>
      ) : (
        <div className="card tab">
          <div className="def">
            {vue === 'sig' ? (
              <table className="t cl">
                <thead><tr><th>Date</th><th>Athlète</th><th>Où</th><th>Douleur</th><th>Note</th></tr></thead>
                <tbody>
                  {releves.map(({ s, d, i }) => (
                    <tr key={`${s.athleteId}:${s.date}:${i}`} onClick={surLaLigne(s.athleteId)}>
                      <td style={{ whiteSpace: 'nowrap' }}><b>{court(s.date)}</b></td>
                      <td>{nom(s)}{s.suiviKineTermine && <> <span className="tag">Suivi terminé</span></>}</td>
                      <td className="mut">{d.nom}</td>
                      <td className={alerte(d.intensite)} style={{ whiteSpace: 'nowrap' }}>{d.intensite} sur 10</td>
                      <td className="mut note">
                        {d.commentaire || (d.exercices.length || d.recurrente ? '' : '–')}
                        {d.exercices.map((e, k) => <span key={k} className="pt" style={{ display: 'block' }}>{t('douleurs.sur')} {libelleDExercice(e)}</span>)}
                        {d.recurrente && <span className="pt" style={{ display: 'block' }}>{t('douleurs.recurrente', { count: d.logs })}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="t cl">
                <thead><tr><th>Athlète</th><th>Douleur</th><th>{vue === 'enc' ? 'Séances kiné de la semaine' : 'Terminé'}</th><th aria-label="Suivi" /></tr></thead>
                <tbody>
                  {liste.map(p => (
                    <tr key={p.athleteId} onClick={surLaLigne(p.athleteId)}>
                      <td>{nom(p)}</td>
                      <td>{p.douleur
                        ? <>{p.douleur.nom}, <b className={alerte(p.douleur.intensite)}>{p.douleur.intensite} sur 10</b> <span className="pt">le {court(p.douleur.date)}</span></>
                        : <span className="ter">Aucune</span>}</td>
                      <td className="mut">{vue === 'ter' ? court(p.suiviTermineLe)
                        : p.seancesKine ? `${p.seancesKine.faites} sur ${p.seancesKine.prevues} faites` : 'Rien de prévu'}</td>
                      <td className="n" onClick={e => e.stopPropagation()}>
                        <button type="button" className="b p" style={{ whiteSpace: 'nowrap' }}
                                disabled={ranger.isPending && ranger.variables?.athleteId === p.athleteId}
                                onClick={() => ranger.mutate({ athleteId: p.athleteId, termine: !p.suiviTermineLe }, { onError: toastSaveError })}>
                          {p.suiviTermineLe ? <><Ic n="undo" />Reprendre le suivi</> : 'Terminer le suivi'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

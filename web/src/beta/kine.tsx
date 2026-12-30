import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  useBilanModelesDisponibles, useBilans, useCreerBilan, useSupprimerBilan,
} from '@/api/hooks/use-bilans';
import { useDouleurs, useLogsDeDouleur, useModifierDouleur, useNoterDouleur } from '@/api/hooks/use-douleurs';
import { useMe } from '@/api/hooks/use-me';
import {
  useCorrigerNoteKine, useCreerNoteKine, useNotesKine, useSupprimerNoteKine,
} from '@/api/hooks/use-notes-kine';
import type { Douleur } from '@/api/types';
import { useChoixDuKine } from '@/components/kine/choix-du-kine';
import { DeclarerOuNoter } from '@/components/kine/declarer-ou-noter';
import { useConfirm } from '@/components/ui/confirm-dialog';
import type { Vue } from '@/lib/anatomie/zones';
import { cleDIntensite, VALEURS } from '@/lib/douleurs/intensite';
import { libelleDExercice, nomDesZones } from '@/lib/douleurs/libelles';
import { basculer } from '@/lib/douleurs/selection';
import { toastSaveError } from '@/lib/save-error';
import { Carte, FenetreTexte, Menu, plur, Seg, Vide } from './briques';
import { useRegard } from './contexte';
import { Corps, force, vueDe } from './corps';
import { AUJ, court, long } from './dates';
import { Ic } from './icones';
import './lot-c.css';

const teinteDe = (n: number) => force(n).replace('m', 'n');
export const alerte = (n: number) => (n >= 7 ? 'red' : n >= 4 ? 'hot' : '');

type Onglet = 'douleurs' | 'bilans' | 'notes';

/** Le suivi kiné d'un athlète. L'onglet vit dans l'URL : revenir d'un bilan ramène à la liste. */
export function Kine() {
  const { t } = useTranslation();
  const r = useRegard();
  const athleteId = r.canView ? (r.selected?.id ?? null) : null;
  const [params, setParams] = useSearchParams();
  if (!athleteId) return <Vide ic="coeur" titre="Aucun athlète choisi" />;

  const vues: [Onglet, string][] = [
    ['douleurs', t('douleurs.titre')],
    ...(r.canMedical ? [['bilans', 'Bilans'] as [Onglet, string]] : []),
    ...(r.suivisIds.has(athleteId) ? [['notes', 'Notes de suivi'] as [Onglet, string]] : []),
  ];
  const demande = params.get('vue');
  const vue = vues.find(([v]) => v === demande)?.[0] ?? 'douleurs';
  const barre = vues.length > 1 && (
    <div className="row">
      <Seg valeur={vue} choix={vues} label="Suivi kiné" onChoisir={v => setParams(v === 'douleurs' ? {} : { vue: v }, { replace: true })} />
    </div>
  );
  if (vue === 'bilans') return <Bilans key={athleteId} athleteId={athleteId} barre={barre} />;
  if (vue === 'notes') return <Notes key={athleteId} athleteId={athleteId} barre={barre} />;
  return <Douleurs key={athleteId} athleteId={athleteId} ecrit={r.isSelf} prenom={r.selected?.firstName ?? ''} barre={barre} />;
}

/* ── Douleurs ── */

function Douleurs({ athleteId, ecrit, prenom, barre }: { athleteId: string; ecrit: boolean; prenom: string; barre: React.ReactNode }) {
  const { t } = useTranslation();
  const { data: douleurs = [], isLoading } = useDouleurs(athleteId);
  const modifier = useModifierDouleur(athleteId);
  const vivantes = useMemo(() => douleurs.filter(d => !d.fin), [douleurs]);
  const finies = douleurs.filter(d => d.fin);

  const [selection, setSelection] = useState<string[]>([]);
  /** La douleur dont on corrige les zones : tant qu'elle est là, toucher le corps ne déclare rien. */
  const [sujet, setSujet] = useState<{ id: string; nom: string; zones: string[] } | null>(null);
  const [cote, setCote] = useState<Vue | null>(null);
  const [zoom, setZoom] = useState(1);
  const corps = useRef<HTMLElement>(null);
  const vue = cote ?? vueDe(vivantes.flatMap(d => d.zones));

  const mal = useMemo(() => {
    const m: Record<string, number> = {};
    for (const d of vivantes) for (const z of d.zones) m[z] = Math.max(m[z] ?? 0, d.derniere?.intensite ?? 0);
    return m;
  }, [vivantes]);

  const marques = useMemo(() => vivantes.flatMap(d => (d.derniere ? [{ zones: d.zones, n: d.derniere.intensite }] : [])), [vivantes]);

  const toucher = (code: string) => {
    if (sujet) setSujet({ ...sujet, zones: basculer(sujet.zones, code) });
    else setSelection(basculer(selection, code));
  };
  const fermer = () => setSelection([]);
  const enregistrerLesZones = () => {
    if (!sujet?.zones.length) return;
    modifier.mutate({ id: sujet.id, zones: sujet.zones }, { onError: toastSaveError, onSuccess: () => setSujet(null) });
  };

  const titre = ecrit ? 'Où as-tu mal ?'
    : vivantes.length === 1 ? vivantes[0].nom
      : vivantes.length ? `${plur(vivantes.length, 'douleur')} en cours` : 'Aucune douleur en cours';
  const declare = ecrit && !sujet && selection.length > 0;

  return (
    <>
      <div className="tl"><h2>{titre}</h2></div>
      {barre}
      <div className={`corps ${declare || sujet ? 'avec-feuille' : ''}`}>
        <section ref={corps} className="card c5">
          <div className="ch">
            <Seg valeur={vue} choix={[['face', 'Face'], ['dos', 'Dos']]} onChoisir={setCote} label="Vue" />
            {ecrit && <span className="mut" style={{ marginLeft: 'auto' }}>{sujet ? 'Corrige les zones' : 'Touche la zone'}</span>}
          </div>
          <div className="zoom barv">
            <button type="button" className="i" aria-label="Agrandir" disabled={zoom >= 2.5} onClick={() => setZoom(z => z + 0.5)}><Ic n="plus" /></button>
            <button type="button" className="i" aria-label="Réduire" disabled={zoom <= 1} onClick={() => setZoom(z => z - 0.5)}><Ic n="moins" /></button>
          </div>
          <div className="kt">
            <Corps vue={vue} mal={sujet ? {} : mal} h={560 * zoom} choisies={sujet ? sujet.zones : selection}
                   eteintes={sujet ? vivantes.filter(d => d.id !== sujet.id).flatMap(d => d.zones) : []}
                   onChoisir={ecrit ? toucher : undefined} marques={sujet || selection.length ? undefined : marques} />
          </div>
          <div className="ter cote-d"><span>{vue === 'face' ? 'Droite' : 'Gauche'}</span><span>{vue === 'face' ? 'Gauche' : 'Droite'}</span></div>
        </section>

        <div className="col c7">
          {declare && (
            <section className="card feuille">
              <div className="repris">
                {/* Pas de `key` sur les zones : en toucher une de plus effacerait la note déjà saisie. */}
                <DeclarerOuNoter athleteId={athleteId} zones={selection} vivantes={vivantes} jour={AUJ()} onFini={fermer} onAnnuler={fermer} />
              </div>
            </section>
          )}
          {sujet && (
            <Carte titre={`Zones de « ${sujet.nom} »`} className="feuille">
              <p className="mut">{sujet.zones.length ? nomDesZones(sujet.zones, t) : 'Touche au moins une zone.'}</p>
              <div className="ma">
                <button type="button" className="b" onClick={() => setSujet(null)}>Annuler</button>
                <button type="button" className="b o" disabled={!sujet.zones.length || modifier.isPending} onClick={enregistrerLesZones}>Terminé</button>
              </div>
            </Carte>
          )}
          {vivantes.map(d => (
            <EnCours key={d.id} d={d} athleteId={athleteId} ecrit={ecrit} nomme={ecrit || vivantes.length > 1}
                     onZones={sujet ? undefined : () => { fermer(); setCote(vueDe(d.zones)); setSujet({ id: d.id, nom: d.nom, zones: d.zones }); corps.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }} />
          ))}
          {!isLoading && vivantes.length === 0 && !declare && (
            <Vide ic="coeur" titre={ecrit ? 'Rien à signaler' : 'Aucune douleur suivie'}>
              {ecrit ? 'Si quelque chose tire, touche la zone sur le corps.' : `${prenom} les signale depuis son téléphone.`}
            </Vide>
          )}
          {finies.length > 0 && (
            <Carte titre="Terminées">
              {finies.map(d => <Finie key={d.id} d={d} athleteId={athleteId} />)}
            </Carte>
          )}
        </div>
      </div>
    </>
  );
}

function EnCours({ d, athleteId, ecrit, nomme, onZones }: {
  d: Douleur; athleteId: string; ecrit: boolean; nomme: boolean; onZones?: () => void;
}) {
  const { t } = useTranslation();
  const modifier = useModifierDouleur(athleteId);
  const [tout, setTout] = useState(false);
  const der = d.derniere;
  const mot = der ? t(cleDIntensite(der.intensite)).toLowerCase() : 'pas encore notée';
  return (
    <>
      <section className="card">
        <div className="tete-d">
          {der && <span><b className={`big ${teinteDe(der.intensite)}`}>{der.intensite}</b><span className="un">/ 10</span></span>}
          <span>
            <b>{nomme ? `${d.nom}, ${mot}` : mot}</b><br />
            <span className="mut">
              {der && (der.date === AUJ() ? "Notée aujourd'hui" : `Notée le ${court(der.date)}`)}
              {d.recurrente && `, ${d.logs} fois en tout`}
            </span>
          </span>
        </div>
        {ecrit && <Aujourdhui d={d} athleteId={athleteId} />}
      </section>
      {d.logs > 0 && <Releves athleteId={athleteId} douleurId={d.id} tout={tout || d.logs <= 6} />}
      {(d.logs > 6 || ecrit) && (
        <div className="ma" style={{ marginTop: 0 }}>
          {d.logs > 6 && <button type="button" className="b" aria-expanded={tout} onClick={() => setTout(!tout)}>{tout ? 'Voir les derniers' : `Voir les ${d.logs}`}</button>}
          {ecrit && onZones && <button type="button" className="b" onClick={onZones}>Modifier les zones</button>}
          {ecrit && (
            <button type="button" className="b" disabled={modifier.isPending}
                    onClick={() => modifier.mutate({ id: d.id, fin: AUJ() }, { onError: toastSaveError })}>Ça ne fait plus mal</button>
          )}
        </div>
      )}
    </>
  );
}

/** La note du jour. Toucher un chiffre l'écrit ; le reste ne part qu'avec un chiffre posé aujourd'hui. */
function Aujourdhui({ d, athleteId }: { d: Douleur; athleteId: string }) {
  const { t } = useTranslation();
  const noter = useNoterDouleur(athleteId);
  const choixDuKine = useChoixDuKine(athleteId, true);
  const duJour = d.derniere?.date === AUJ() ? d.derniere : null;
  const [note, setNote] = useState(duJour?.intensite ?? null);
  const [comm, setComm] = useState(duJour?.commentaire ?? '');
  const [entraine, setEntraine] = useState<boolean | undefined>(duJour?.entrainement ?? undefined);

  // Un PUT remplace la note entière : deux écritures croisées perdraient la plus récente.
  const file = useRef<Promise<unknown>>(Promise.resolve());
  const ecrire = (intensite: number, e: boolean | undefined, apres?: () => void) => {
    file.current = file.current
      .then(() => noter.mutateAsync({ id: d.id, jour: AUJ(), intensite, commentaire: comm.trim() || null, entrainement: e }))
      .then(apres, toastSaveError);
  };
  const ecrit = duJour?.commentaire ?? '';

  return (
    <div style={{ marginTop: 16 }}>
      <b>Et aujourd'hui ?</b>
      <div className="note10" role="group" aria-label={`Douleur aujourd'hui, ${d.nom}`} style={{ margin: '8px 0 10px' }}>
        {VALEURS.map(n => (
          <button key={n} type="button" aria-pressed={note === n} aria-label={`${n} sur 10`}
                  onClick={() => { setNote(n); ecrire(n, entraine, () => choixDuKine.apresLeSignalement()); }}>{n}</button>
        ))}
      </div>
      <input className="in" value={comm} maxLength={500} placeholder="Un commentaire, si tu veux" aria-label="Commentaire"
             onChange={e => setComm(e.target.value)}
             onBlur={() => { if (note != null && comm.trim() !== ecrit) ecrire(note, entraine); }} />
      <div className="ma" role="group" aria-label="Entraîné ce jour-là ?">
        {[true, false].map(v => (
          <button key={String(v)} type="button" className="b p" aria-pressed={entraine === v}
                  onClick={() => { const e = entraine === v ? undefined : v; setEntraine(e); if (note != null) ecrire(note, e); }}>
            {v ? t('douleurs.jourEntraine') : t('douleurs.jourSans')}
          </button>
        ))}
      </div>
      {choixDuKine.feuille}
    </div>
  );
}

function Releves({ athleteId, douleurId, tout }: { athleteId: string; douleurId: string; tout: boolean }) {
  const { t } = useTranslation();
  const { data: logs = [] } = useLogsDeDouleur(athleteId, douleurId);
  if (!logs.length) return null;
  return (
    <section className="card tab">
      <div className="def">
        <table className="t">
          <thead><tr><th>Date</th><th>Douleur</th><th>Note</th></tr></thead>
          <tbody>
            {(tout ? logs : logs.slice(0, 5)).map(l => (
              <tr key={l.date}>
                <td style={{ whiteSpace: 'nowrap' }}><b>{court(l.date)}</b></td>
                <td className={alerte(l.intensite)} style={{ whiteSpace: 'nowrap' }}>{l.intensite} sur 10</td>
                <td className="mut note">
                  {l.commentaire || (l.exercices.length ? '' : '–')}
                  {l.exercices.map((e, i) => <span key={i} className="pt" style={{ display: 'block' }}>{t('douleurs.sur')} {libelleDExercice(e)}</span>)}
                  {l.entrainement != null && <span className="pt" style={{ display: 'block' }}>{l.entrainement ? t('douleurs.jourEntraine') : t('douleurs.jourSans')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Finie({ d, athleteId }: { d: Douleur; athleteId: string }) {
  const { t } = useTranslation();
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <div className="li">
        <b className="g1">{d.nom}<br /><small>{nomDesZones(d.zones, t)}. Notée {d.logs} fois, finie le {court(d.fin)}</small></b>
        {d.logs > 0 && <button type="button" className="b p" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>{ouvert ? 'Fermer' : 'Relevés'}</button>}
      </div>
      {ouvert && <Releves athleteId={athleteId} douleurId={d.id} tout />}
    </>
  );
}

/* ── Bilans ── */

function Bilans({ athleteId, barre }: { athleteId: string; barre: React.ReactNode }) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { data: bilans = [], isLoading } = useBilans(athleteId);
  const { data: dispo } = useBilanModelesDisponibles(athleteId);
  const creer = useCreerBilan(athleteId);
  const supprimer = useSupprimerBilan(athleteId);
  const modeles = dispo?.modeles ?? [];

  const commencer = (modeleId: string) => {
    if (creer.isPending) return;
    creer.mutate({ modeleId, date: AUJ(), antecedents: null }, {
      onError: toastSaveError, onSuccess: b => void navigate(`/kine/bilans/${b.id}`),
    });
  };
  const effacer = async (id: string, date: string) => {
    if (!await confirm({ title: `Supprimer le bilan du ${long(date)} ?`, description: 'Les résultats déjà saisis partent avec lui.' })) return;
    supprimer.mutate(id, { onError: toastSaveError });
  };
  const nouveau = <><Ic n="plus" />Nouveau bilan</>;

  return (
    <>
      <div className="tl">
        <h2>Bilans</h2>
        <div className="r1">
          {modeles.length === 1 && <button type="button" className="b o" disabled={creer.isPending} onClick={() => commencer(modeles[0].id)}>{nouveau}</button>}
          {modeles.length > 1 && (
            <Menu align="end" entrees={modeles.map(m => ({ t: `${m.nom}, ${plur(m.nbTests, 'test')}`, f: () => commencer(m.id) }))}>
              <button type="button" className="b o" disabled={creer.isPending}>{nouveau}</button>
            </Menu>
          )}
        </div>
      </div>
      {barre}
      {bilans.length > 0 ? (
        <section className="card tab">
          <div className="def">
            <table className="t cl">
              <thead><tr><th>Date</th><th>Modèle</th><th>État</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {bilans.map(b => {
                  const fini = b.statut === 'finalise';
                  return (
                    <tr key={b.id} onClick={() => void navigate(`/kine/bilans/${b.id}`)}>
                      <td><button type="button" className="nomb">{long(b.date)}</button></td>
                      <td className="mut">{b.modeleNom}</td>
                      <td>{fini ? <span className="pill ok"><i />Terminé</span> : <span className="pill hs"><i />{b.testsRenseignes} sur {b.testsTotal} tests</span>}</td>
                      <td className="n" onClick={fini ? undefined : e => e.stopPropagation()}>
                        {fini ? <svg className="ic chv" aria-hidden><use href="#chev" /></svg> : (
                          <button type="button" className="i" aria-label={`Supprimer le bilan du ${long(b.date)}`} onClick={() => void effacer(b.id, b.date)}><Ic n="bin" /></button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : !isLoading && (
        <Vide ic="doc" titre="Aucun bilan">{modeles.length ? "Pars d'un modèle pour faire le premier." : 'Aucun modèle de bilan disponible pour le moment.'}</Vide>
      )}
    </>
  );
}

/* ── Notes de suivi ── */

export function Notes({ athleteId, barre }: { athleteId: string; barre: React.ReactNode }) {
  const confirm = useConfirm();
  const { data: notes = [] } = useNotesKine(athleteId);
  const { data: me } = useMe();
  const creer = useCreerNoteKine(athleteId);
  const corriger = useCorrigerNoteKine(athleteId);
  const supprimer = useSupprimerNoteKine(athleteId);
  const [brouillon, setBrouillon] = useState('');
  const [enEdition, setEnEdition] = useState<{ id: string; contenu: string } | null>(null);

  const ajouter = () => {
    const v = brouillon.trim();
    if (v && !creer.isPending) creer.mutate(v, { onSuccess: () => setBrouillon(''), onError: toastSaveError });
  };
  const effacer = async (id: string, date: string) => {
    if (!await confirm({ title: `Supprimer la note du ${date} ?`, description: 'Elle ne pourra pas être récupérée.' })) return;
    supprimer.mutate(id, { onError: toastSaveError });
  };

  return (
    <>
      <div className="tl"><h2>Notes de suivi</h2><p>Visibles de toi seulement</p></div>
      {barre}
      <div className="corps">
        <section className="card c8">
          <textarea className="in" value={brouillon} onChange={e => setBrouillon(e.target.value)} placeholder="Ce que tu observes aujourd'hui" aria-label="Nouvelle note" />
          <button type="button" className="b o" style={{ margin: '12px 0 10px' }} disabled={!brouillon.trim() || creer.isPending} onClick={ajouter}>Ajouter la note</button>
          {notes.map(n => {
            const date = long(n.creeLe);
            // Les deux horodatages naissent à quelques microsecondes d'écart : on compare à la seconde.
            // Une note est signée : le serveur refuse à un autre kiné de la corriger.
            const laMienne = n.kineUid === me?.uid;
            const modifiee = Math.abs(+new Date(n.modifieLe) - +new Date(n.creeLe)) > 1000;
            return (
              <div key={n.id} className="li haut">
                <span className="g1"><small>{date}{me && !laMienne && ", d'un autre kiné"}{modifiee && `, modifiée le ${long(n.modifieLe)}`}</small><br /><span className="txt">{n.contenu}</span></span>
                {laMienne && <button type="button" className="i" aria-label={`Corriger la note du ${date}`} onClick={() => setEnEdition({ id: n.id, contenu: n.contenu })}><Ic n="pen" /></button>}
                {laMienne && <button type="button" className="i" aria-label={`Supprimer la note du ${date}`} onClick={() => void effacer(n.id, date)}><Ic n="bin" /></button>}
              </div>
            );
          })}
        </section>
      </div>
      {enEdition && (
        <FenetreTexte titre="Corriger la note" label="Note" valeur={enEdition.contenu} long onFermer={() => setEnEdition(null)}
                      onValider={v => {
                        const contenu = v.trim();
                        if (contenu && contenu !== enEdition.contenu) corriger.mutate({ noteId: enEdition.id, contenu }, { onError: toastSaveError });
                        setEnEdition(null);
                      }} />
      )}
    </>
  );
}

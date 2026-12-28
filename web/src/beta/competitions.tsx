import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import type { CompAttempt, Competition as Compet, CoachAvailabilityStatus, Flight, WeightCategories } from '@/api/types';
import {
  newCompetitionId, useAthletesInscriptibles, useCompetitionAvailability, useCompetitions, useDeleteCompetition,
  usePatchCompetition, usePutCompetition, useSetCoachAvailability, useWeightCategories,
} from '@/api/hooks/use-competitions';
import { useMe } from '@/api/hooks/use-me';
import { nomDuGroupe, nomSuivant } from '@/components/competition/nom-du-groupe';
import type { Attempt, Comp, Participant, SetAttempt } from '@/components/competition/types';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { athleteFullName, isUpcoming } from '@/lib/athlete';
import {
  TIER_DEFS, chainedInheritedTiers, chargeAnnoncee, classementAuRis, classementDuGroupe, computeScore, createEmptyParticipant,
  flightsEnLice, ordreDuTour, plancherDAnnonce, premierTourOuvert,
} from '@/lib/comp-helpers';
import { DEFAULT_COMP_MOVEMENTS } from '@/lib/constants';
import { formatRange } from '@/lib/dates-ui';
import { REGLEMENTS, getNorepReasons, norepLabel, reglementLabel, type Reglement } from '@/lib/norep-reasons';
import { annonceLibre, annoncer, horsPlan, jugerLEssai, planDeLEssai } from '@/lib/plateau';
import { formatRis, type RisGender } from '@/lib/ris-score';
import { toastSaveError } from '@/lib/save-error';
import { Champ, Fenetre, Seg, Vide, plur } from './briques';
import { Burger } from './coque';
import { AUJ, daysBetween, jourCourt } from './dates';
import { Ic } from './icones';
import './lot-d.css';
import './competitions.css';

const fr = (n: number) => String(n).replace('.', ',');
const ris = (n: number | null | undefined) => formatRis(n ?? null).replace('.', ',');
const kg = (v: string) => { const n = parseFloat(v.replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0; };
const meilleur = (A: Pick<CompAttempt, 'result' | 'weight'>[]) => A.filter(a => a.result === 'rep').reduce((m, a) => Math.max(m, a.weight), 0);
const ETATS = { rep: 'Validé', norep: 'Refusé' } as const;
const SCENARIOS = { pessimistic: 'Prudent', realistic: 'Réaliste', optimistic: 'Ambitieux' } as const;
/** Du prudent à l'ambitieux, autour du réaliste qui se lit en grand. */
const bornes = (x: Participant['projection']) => x && (x.pessimistic > 0 || x.optimistic > 0)
  ? `${x.pessimistic ? fr(x.pessimistic) : '–'} à ${x.optimistic ? fr(x.optimistic) : '–'}` : '';

/* ── La liste ── */

export function Competitions() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const confirmer = useConfirm();
  const { data: me } = useMe();
  const { data: C = [], isLoading } = useCompetitions();
  const creer = usePutCompetition();
  const supprimer = useDeleteCompetition();
  const [vue, setVue] = useState<'avenir' | 'passees'>('avenir');
  const [ajout, setAjout] = useState(false);
  const ecrit = !!me?.isCoach || !!me?.isAdmin;
  const auj = AUJ();
  const venir = vue === 'avenir';
  const L = C.filter(c => isUpcoming(c, auj) === venir)
    .sort((a, b) => (venir ? 1 : -1) * a.startDate.localeCompare(b.startDate));

  const retirer = async (c: Compet) => {
    if (await confirmer({ title: t('competition.supprimerLaCompetition', { nom: c.name }), description: t('competition.participantsPartentAvec') })) {
      supprimer.mutate(c.id, { onError: toastSaveError });
    }
  };
  // Une compétition passée se résume à son meilleur RIS, servi par brokkr ; sans RIS, au total soulevé.
  const resultat = (c: Compet) => {
    const R = c.participants.map(p => p.ris).filter((r): r is number => r != null);
    if (R.length) return `RIS ${ris(Math.max(...R))}`;
    const total = c.participants.reduce((s, p) => s + p.movements.reduce((x, m) => x + meilleur(m.attempts), 0), 0);
    return total > 0 ? `${fr(total)} kg` : '';
  };
  const dans = (c: Compet) => { const n = daysBetween(auj, c.startDate); return n > 1 ? `Dans ${n} jours` : n === 1 ? 'Demain' : n === 0 ? "Aujourd'hui" : 'En cours'; };

  return (
    <div className="pg">
      <h1 className="cd"><Burger />Compétitions
        {ecrit && <span className="r1"><button type="button" className="b o" onClick={() => setAjout(true)}>Nouvelle compétition</button></span>}
      </h1>
      <div className="row"><Seg label="Période" valeur={vue} onChoisir={setVue} choix={[['avenir', 'À venir'], ['passees', 'Passées']]} /></div>
      {L.length > 0 ? (
        <div className="card tab">
          <table className="t cl t-comp">
            <thead><tr><th>Compétition</th><th>Date</th><th>Lieu</th><th>Athlètes</th><th className="n">{venir ? 'Échéance' : 'Meilleur résultat'}</th><th><span className="sr-only">Ouvrir</span></th></tr></thead>
            <tbody>
              {L.map(c => (
                <tr key={c.id} onClick={() => void navigate(`/competitions/${c.id}`)}>
                  <td><button type="button" className="nomb">{c.name}</button></td>
                  <td>{formatRange(c.startDate, c.endDate)}</td>
                  <td className="mut">{c.location}</td>
                  <td className="mut">{plur(c.participants.length, 'athlète')}</td>
                  <td className="n"><b>{venir ? dans(c) : resultat(c)}</b></td>
                  <td className="n">
                    {ecrit && <button type="button" className="i" aria-label={`Supprimer ${c.name}`} onClick={e => { e.stopPropagation(); void retirer(c); }}><Ic n="bin" /></button>}
                    <svg className="ic chv" aria-hidden><use href="#chev" /></svg>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !isLoading && (
        <Vide ic="cup" titre={venir ? 'Aucune compétition à venir' : 'Aucune compétition passée'}>{ecrit && venir ? 'Elle donnera le compte à rebours de tes athlètes.' : undefined}</Vide>
      )}
      {ajout && (
        <FenetreCompetition titre="Nouvelle compétition" ok="Créer" onFermer={() => setAjout(false)}
          onValider={v => creer.mutate({
            id: newCompetitionId(),
            competition: { ...v, maxAttempts: 3, movementNames: [...DEFAULT_COMP_MOVEMENTS], participants: [] },
          }, { onError: toastSaveError })} />
      )}
    </div>
  );
}

type Meta = { name: string; startDate: string; endDate: string; location: string | undefined; reglement: Reglement };

function FenetreCompetition({ titre, ok, depart, onValider, onFermer }: {
  titre: string; ok: string; depart?: Meta; onValider: (m: Meta) => void; onFermer: () => void;
}) {
  const [v, setV] = useState({ name: depart?.name ?? '', startDate: depart?.startDate ?? AUJ(), endDate: depart?.endDate ?? AUJ(), location: depart?.location ?? '', reglement: depart?.reglement ?? 'fnsl' as Reglement });
  const poser = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }));
  const pret = !!v.name.trim() && !!v.startDate;
  return (
    <Fenetre ouverte onFermer={onFermer} titre={titre}>
      <form onSubmit={e => {
        e.preventDefault();
        if (!pret) return;
        onValider({ ...v, name: v.name.trim(), endDate: v.endDate && v.endDate >= v.startDate ? v.endDate : v.startDate, location: v.location.trim() || undefined });
        onFermer();
      }}>
        <label>Nom<input autoFocus value={v.name} onChange={e => poser({ name: e.target.value })} /></label>
        <div className="dx">
          <label>Premier jour<input type="date" value={v.startDate} onChange={e => poser({ startDate: e.target.value, endDate: v.endDate >= e.target.value ? v.endDate : e.target.value })} /></label>
          <label>Dernier jour<input type="date" value={v.endDate} min={v.startDate} onChange={e => poser({ endDate: e.target.value })} /></label>
        </div>
        <label>Lieu<input value={v.location} onChange={e => poser({ location: e.target.value })} /></label>
        <div className="lab fen-bl">Règlement<Seg plein label="Règlement" valeur={v.reglement} onChoisir={reglement => poser({ reglement })} choix={REGLEMENTS.map(r => [r, reglementLabel(r)] as const)} /></div>
        <div className="f">
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o" disabled={!pret}>{ok}</button>
        </div>
      </form>
    </Fenetre>
  );
}

/* ── Une compétition ── */

type Inscriptible = { uid?: string; name: string; bodyweight?: number; gender?: RisGender };
type VueC = 'feuilles' | 'plateau' | 'classement' | 'coachs';

export function Competition() {
  const { competitionId } = useParams();
  const navigate = useNavigate();
  const { data: C = [], isLoading } = useCompetitions();
  const { data: inscriptibles = [] } = useAthletesInscriptibles(competitionId);
  const patch = usePatchCompetition();
  const { data: me } = useMe();
  const c = C.find(x => x.id === competitionId);
  if (!c) {
    return (
      <div className="pg">
        <h1 className="cd"><Burger />Compétition</h1>
        {!isLoading && <Vide ic="cup" titre="Compétition introuvable" action={<button type="button" className="b" onClick={() => void navigate('/competitions')}>Toutes les compétitions</button>} />}
      </div>
    );
  }
  return (
    <Detail key={c.id} comp={c as unknown as Comp} ecrit={!!me?.isCoach || !!me?.isAdmin} enVol={patch.isPending} onToutes={() => void navigate('/competitions')}
            onUpdate={p => patch.mutate({ id: c.id, patch: p as Parameters<typeof patch.mutate>[0]['patch'] }, { onError: toastSaveError })}
            inscriptibles={inscriptibles.map(a => ({ uid: a.linkedUserId ?? undefined, name: athleteFullName(a) || a.id, bodyweight: a.weight ?? undefined, gender: a.gender ?? undefined }))} />
  );
}

/** Les participants, écrits tout de suite à l'écran et groupés vers le serveur.
 *
 *  ⚠️ L'état du serveur ne remplace l'écran que si rien n'est en attente ni en
 *  vol : sinon une réponse en retard efface l'essai qu'on vient de saisir. */
function useParticipants(comp: Comp, enVol: boolean, onUpdate: (p: Partial<Comp>) => void) {
  const [P, setP] = useState<Participant[]>(comp.participants ?? []);
  const ecrire = useRef(onUpdate);
  const vol = useRef(enVol);
  useEffect(() => { ecrire.current = onUpdate; vol.current = enVol; });
  const attente = useRef<Participant[] | null>(null);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vider = useCallback(() => {
    if (minuterie.current) { clearTimeout(minuterie.current); minuterie.current = null; }
    if (attente.current) { ecrire.current({ participants: attente.current }); attente.current = null; }
  }, []);
  useEffect(() => vider, [vider]);
  useEffect(() => { if (!attente.current && !vol.current) setP(comp.participants ?? []); }, [comp.participants]);
  const poser = (suite: Participant[]) => {
    const S = suite.map(p => ({ ...p, score: computeScore(p.movements) }));
    setP(S);
    attente.current = S;
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(vider, 600);
  };
  return { P, poser, vider };
}

function Detail({ comp, ecrit, enVol, inscriptibles, onUpdate, onToutes }: {
  comp: Comp; ecrit: boolean; enVol: boolean; inscriptibles: Inscriptible[]; onUpdate: (p: Partial<Comp>) => void; onToutes: () => void;
}) {
  const { t } = useTranslation();
  const { P, poser, vider } = useParticipants(comp, enVol, onUpdate);
  const { data: categories = { M: [], F: [] } } = useWeightCategories();
  const { data: dispos = [] } = useCompetitionAvailability(comp.id);
  const [choix, setVue] = useState<VueC | null>(null);
  const [fen, setFen] = useState<'meta' | 'athlete' | 'groupes' | null>(null);
  // Les groupes qu'on vient d'écrire, tant que le serveur ne les a pas rendus.
  const [ecrits, setEcrits] = useState<{ depuis: Flight[] | undefined; flights: Flight[] } | null>(null);
  const flights = ecrits && ecrits.depuis === comp.flights ? ecrits.flights : comp.flights ?? [];
  const poserFlights = (f: Flight[]) => { setEcrits({ depuis: comp.flights, flights: f }); vider(); onUpdate({ flights: f }); };

  const mouvements = comp.movementNames?.length ? comp.movementNames : [...DEFAULT_COMP_MOVEMENTS];
  const essais = comp.maxAttempts || 3;
  const debut = comp.startDate ?? comp.date;
  const fin = comp.endDate ?? debut;
  const reglement = comp.reglement ?? 'fnsl';
  const jours = fin > debut ? { debut, fin } : null;
  // Avant le jour, on prépare ; le jour venu, on est au plateau.
  const vue: VueC = choix ?? (ecrit && debut > AUJ() ? 'feuilles' : 'plateau');
  const V: [VueC, string][] = [...(ecrit ? [['feuilles', 'Feuilles'] as [VueC, string]] : []), ['plateau', 'Plateau'], ['classement', 'Classement'],
    ...(dispos.length ? [['coachs', 'Coachs au plateau'] as [VueC, string]] : [])];

  const setAttempt: SetAttempt = (pi, mi, ai, a) => poser(P.map((p, i) => i !== pi ? p : {
    ...p, movements: p.movements.map((m, j) => j !== mi ? m : { ...m, attempts: m.attempts.map((x, k) => k !== ai ? x : a) }),
  }));

  return (
    <div className="pg">
      <h1 className="cd"><Burger />{comp.name}
        <span className="nb">{[formatRange(debut, fin), comp.location, reglementLabel(reglement)].filter(Boolean).join(', ')}</span>
        <span className="r1">
          {ecrit && <button type="button" className="i" aria-label={t('competition.modifierLeNomLes')} onClick={() => setFen('meta')}><Ic n="pen" /></button>}
          <button type="button" className="b" onClick={onToutes}>Toutes</button>
          {ecrit && <button type="button" className="b" onClick={() => setFen('groupes')}>Groupes</button>}
          {ecrit && <button type="button" className="b o" aria-label="Ajouter un athlète" onClick={() => setFen('athlete')}>Ajouter<span className="lg">un athlète</span></button>}
        </span>
      </h1>
      <div className="row"><Seg label="Vue" valeur={vue} onChoisir={setVue} choix={V} /></div>

      {vue === 'coachs' ? <Coachs id={comp.id} />
        : P.length === 0 ? <Vide ic="cup" titre="Aucun athlète inscrit">{ecrit ? 'Ajoute-les pour préparer leurs essais.' : undefined}</Vide>
        : vue === 'classement' ? <Classement P={P} flights={flights} mouvements={mouvements} />
        : vue === 'plateau' ? <Plateau P={P} flights={flights} mouvements={mouvements} essais={essais} reglement={reglement} ecrit={ecrit} setAttempt={setAttempt} />
        : <Feuilles P={P} flights={flights} essais={essais} categories={categories} jours={jours} setAttempt={setAttempt}
                    onChange={(pi, p) => poser(P.map((x, i) => i === pi ? { ...x, ...p } : x))} onRetirer={pi => poser(P.filter((_, i) => i !== pi))} />}

      {fen === 'meta' && <FenetreCompetition titre="Modifier la compétition" ok="Enregistrer" onFermer={() => setFen(null)}
                                             depart={{ name: comp.name, startDate: debut, endDate: fin, location: comp.location, reglement }} onValider={onUpdate} />}
      {fen === 'athlete' && <AjoutAthlete inscriptibles={inscriptibles} inscrits={P} categories={categories} jours={jours} onFermer={() => setFen(null)}
                                          onAjoute={p => poser([...P, { ...(createEmptyParticipant(mouvements, essais) as Participant), ...p }])} />}
      {fen === 'groupes' && <Groupes flights={flights} categories={categories} onSave={poserFlights} onFermer={() => setFen(null)} />}
    </div>
  );
}

/** Une catégorie déjà posée mais sortie de la liste reste affichée, au lieu de passer pour vide. */
const OptionsCategorie = ({ categories, genre, posee }: { categories: WeightCategories; genre: string | undefined; posee?: string }) => {
  const L = genre === 'M' || genre === 'F' ? categories[genre] ?? [] : [];
  return <><option value="">Non précisée</option>{posee && !L.includes(posee) && <option>{posee}</option>}{L.map(c => <option key={c}>{c}</option>)}</>;
};

/** Choisir un athlète de la liste le RATTACHE : ses résultats remontent sur sa fiche. Un nom libre est un invité. */
function AjoutAthlete({ inscriptibles, inscrits, categories, jours, onAjoute, onFermer }: {
  inscriptibles: Inscriptible[]; inscrits: Participant[]; categories: WeightCategories; jours: { debut: string; fin: string } | null;
  onAjoute: (p: Partial<Participant>) => void; onFermer: () => void;
}) {
  const [v, setV] = useState({ uid: '', name: '', poids: '', genre: '' as '' | RisGender, categorie: '', jour: '' });
  const poser = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }));
  const deja = new Set(inscrits.map(p => p.uid).filter(Boolean));
  const L = inscriptibles.filter(a => a.uid && !deja.has(a.uid));
  return (
    <Fenetre ouverte onFermer={onFermer} titre="Ajouter un athlète">
      <form onSubmit={e => {
        e.preventDefault();
        if (!v.name.trim()) return;
        onAjoute({
          name: v.name.trim(), ...(v.uid ? { uid: v.uid } : {}), ...(kg(v.poids) ? { bodyweight: kg(v.poids) } : {}), ...(v.genre ? { gender: v.genre } : {}),
          ...(v.categorie ? { weightCategory: v.categorie } : {}), ...(jours && v.jour ? { competesOn: v.jour } : {}),
        });
        onFermer();
      }}>
        {L.length > 0 && (
          <label>Athlète
            <select className="in" value={v.uid} onChange={e => {
              const a = L.find(x => x.uid === e.target.value);
              poser(a ? { uid: a.uid, name: a.name, poids: a.bodyweight != null ? fr(a.bodyweight) : v.poids, genre: a.gender ?? v.genre, categorie: (a.gender ?? v.genre) === v.genre ? v.categorie : '' } : { uid: '', name: '' });
            }}>
              <option value="">Un invité, à écrire</option>
              {L.map(a => <option key={a.uid} value={a.uid}>{a.name}</option>)}
            </select>
          </label>
        )}
        {!v.uid && <label>Nom<input autoFocus={L.length === 0} value={v.name} onChange={e => poser({ name: e.target.value })} /></label>}
        <div className="dx">
          <label>Poids, kg<input inputMode="decimal" value={v.poids} onChange={e => poser({ poids: e.target.value })} /></label>
          <label>Genre<select className="in" value={v.genre} onChange={e => poser({ genre: e.target.value as '' | RisGender, categorie: '' })}><option value="">Non précisé</option><option>F</option><option>M</option></select></label>
        </div>
        <label>Catégorie<select className="in" value={v.categorie} disabled={!v.genre} onChange={e => poser({ categorie: e.target.value })}><OptionsCategorie categories={categories} genre={v.genre} /></select></label>
        {jours && <label>Jour de passage<input type="date" min={jours.debut} max={jours.fin} value={v.jour} onChange={e => poser({ jour: e.target.value })} /></label>}
        <div className="f"><button type="button" className="b" onClick={onFermer}>Annuler</button><button className="b o" disabled={!v.name.trim()}>Ajouter</button></div>
      </form>
    </Fenetre>
  );
}

/** Un groupe est une liste de catégories : c'est brokkr qui en déduit qui y passe. */
function Groupes({ flights, categories, onSave, onFermer }: { flights: Flight[]; categories: WeightCategories; onSave: (f: Flight[]) => void; onFermer: () => void }) {
  const { t } = useTranslation();
  const [i, setI] = useState(0);
  const g = flights[Math.min(i, flights.length - 1)] as Flight | undefined;
  const rang = g ? flights.indexOf(g) : -1;
  const cle = (c: { gender: string; weightCategory: string }) => `${c.gender} ${c.weightCategory}`;
  const ici = g?.categories ?? [];
  const ailleurs = new Map(flights.flatMap(f => f === g ? [] : (f.categories ?? []).map(c => [cle(c), f.name] as const)));
  const remplacer = (f: Flight) => onSave(flights.map(x => x === g ? f : x));
  const deplacer = (pas: 1 | -1) => { const L = [...flights]; [L[rang], L[rang + pas]] = [L[rang + pas], L[rang]]; onSave(L); setI(rang + pas); };
  return (
    <Fenetre ouverte onFermer={onFermer} titre="Groupes de passage" aide="Un athlète passe avec le groupe de sa catégorie." className="fen-g">
      <div className="ma">
        {flights.map((f, k) => <button key={f.name} type="button" className="b p" aria-pressed={f === g} onClick={() => setI(k)}>{nomDuGroupe(t, f.name)}</button>)}
        <button type="button" className="b p" onClick={() => { onSave([...flights, { name: nomSuivant(flights), categories: [] }]); setI(flights.length); }}><Ic n="plus" />Groupe</button>
      </div>
      {g && (
        <>
          <div className="gr-tete">
            <label>Nom du groupe<Champ className="in" label="Nom du groupe" valeur={g.name} onValider={v => {
              // Deux groupes du même nom se confondraient : le nom est leur identité.
              if (v && !flights.some(f => f !== g && f.name.trim().toLowerCase() === v.toLowerCase())) remplacer({ ...g, name: v.slice(0, 40) });
            }} /></label>
            <button type="button" className="b" disabled={rang === 0} onClick={() => deplacer(-1)}>Passer avant</button>
            <button type="button" className="b" disabled={rang === flights.length - 1} onClick={() => deplacer(1)}>Passer après</button>
            <button type="button" className="i" aria-label={t('competition.retirerLeGroupe', { nom: g.name })} onClick={() => { onSave(flights.filter(f => f !== g)); setI(0); }}><Ic n="bin" /></button>
          </div>
          {(['F', 'M'] as const).map(genre => (
            <div key={genre} className="lab fen-bl">{genre === 'F' ? 'Femmes' : 'Hommes'}
              <div className="ma ma-0">
                {(categories[genre] ?? []).map(weightCategory => {
                  const c = { gender: genre, weightCategory };
                  const oui = ici.some(x => cle(x) === cle(c));
                  const pris = oui ? undefined : ailleurs.get(cle(c));
                  return (
                    <button key={weightCategory} type="button" className="b p" aria-pressed={oui} disabled={!!pris} title={pris && t('competition.categorieDejaDans', { groupe: pris })}
                            onClick={() => remplacer({ ...g, categories: oui ? ici.filter(x => cle(x) !== cle(c)) : [...ici, c] })}>{weightCategory}</button>
                  );
                })}
              </div>
            </div>
          ))}
        </>
      )}
      <div className="f"><button type="button" className="b o" onClick={onFermer}>Terminé</button></div>
    </Fenetre>
  );
}

/* ── Feuilles : ce qu'on prépare, un athlète à la fois ── */

const nomsDe = (flights: Flight[]) => flights.map(f => f.name);

function Feuilles({ P, flights, essais, categories, jours, setAttempt, onChange, onRetirer }: {
  P: Participant[]; flights: Flight[]; essais: number; categories: WeightCategories; jours: { debut: string; fin: string } | null;
  setAttempt: SetAttempt; onChange: (pi: number, p: Partial<Participant>) => void; onRetirer: (pi: number) => void;
}) {
  const { t } = useTranslation();
  const confirmer = useConfirm();
  const G = flightsEnLice(P, nomsDe(flights));
  const [choisi, setChoisi] = useState<number | null>(null);
  const pi = choisi != null && P[choisi] ? choisi : classementDuGroupe(P, G[0] ?? null)[0]?.i ?? 0;
  const p = P[pi];
  return (
    <div className="duo">
      <section className="card tab gens gens-c" aria-label="Athlètes">
        {G.map(g => (
          <div key={g ?? ''}>
            {flights.length > 0 && <h4>{nomDuGroupe(t, g)}</h4>}
            {classementDuGroupe(P, g).map(({ p: a, i }) => (
              <button key={i} type="button" className="pers" aria-current={i === pi || undefined} onClick={() => setChoisi(i)}>
                <span className="g1"><b>{a.name}</b><small>{[a.weightCategory, a.bodyweight && `${fr(a.bodyweight)} kg`].filter(Boolean).join(', ') || 'À peser'}</small></span>
                {a.projection && a.projection.realistic > 0 && <span className="mut">{fr(a.projection.realistic)} kg</span>}
              </button>
            ))}
          </div>
        ))}
      </section>
      <div className="col">
        <section className="card">
          <div className="ch"><h3>{p.name}</h3>
            <button type="button" className="b p" onClick={async () => {
              if (await confirmer({ title: t('competition.retirerDeLaCompetition', { nom: p.name }), description: t('competition.essaisPerdus'), confirmLabel: t('base.retirer') })) { onRetirer(pi); setChoisi(null); }
            }}>Retirer</button>
          </div>
          <div className="fl fl-p">
            <label>Poids du jour, kg<Champ key={pi} className="in" label="Poids du jour, kg" inputMode="decimal" placeholder="À peser" valeur={p.bodyweight ? fr(p.bodyweight) : ''} onValider={v => onChange(pi, { bodyweight: kg(v) || undefined })} /></label>
            <label>Genre<select className="in" value={p.gender ?? ''} onChange={e => onChange(pi, { gender: (e.target.value || undefined) as RisGender | undefined, weightCategory: undefined })}><option value="">Non précisé</option><option>F</option><option>M</option></select></label>
            <label>Catégorie<select className="in" value={p.weightCategory ?? ''} disabled={!p.gender} onChange={e => onChange(pi, { weightCategory: e.target.value || undefined })}><OptionsCategorie categories={categories} genre={p.gender} posee={p.weightCategory} /></select></label>
            <label>Tirage<select className="in" value={p.tirage ?? 'PULL UP'} onChange={e => onChange(pi, { tirage: e.target.value as 'PULL UP' | 'CHIN UP' })}><option value="PULL UP">Pull up</option><option value="CHIN UP">Chin up</option></select></label>
            {jours && <label>Jour de passage<input className="in" type="date" min={jours.debut} max={jours.fin} value={p.competesOn ?? ''} onChange={e => onChange(pi, { competesOn: e.target.value || undefined })} /></label>}
          </div>
          {flights.length > 0 && !p.flight && <p className="hot" style={{ marginTop: 12 }}>{t('competition.horsGroupeExplication')}</p>}
        </section>
        {/* Les totaux visés viennent de brokkr : ils suivent la saisie d'une seconde. */}
        <section className="card">
          <div className="stt">
            {TIER_DEFS.map(d => <div key={d.id}><small>Total {SCENARIOS[d.id].toLowerCase()}</small><b className="moy">{p.projection?.[d.id] ? fr(p.projection[d.id]) : '–'}</b>{!!p.projection?.[d.id] && <span className="un">kg</span>}</div>)}
            <div><small>Validé</small><b className="moy">{p.score ? fr(p.score) : '–'}</b>{!!p.score && <span className="un">kg</span>}</div>
            <div><small>RIS</small><b className="moy">{p.ris != null ? ris(p.ris) : '–'}</b></div>
          </div>
        </section>
        <section className="card tab defx">
          <table className="t t-ess">
            <thead><tr><th>Mouvement</th><th>Scénario</th>{Array.from({ length: essais }, (_, k) => <th key={k} className="n">{k === 0 ? '1er' : `${k + 1}e`} essai</th>)}</tr></thead>
            <tbody>
              {p.movements.map((m, mi) => TIER_DEFS.map((d, di) => (
                <tr key={`${mi}-${d.id}`} className={di === 0 ? 'deb' : ''}>
                  <td>{di === 0 && <b>{m.mouvementReel ?? m.name}</b>}</td>
                  <td className="mut">{SCENARIOS[d.id]}</td>
                  {m.attempts.slice(0, essais).map((a, ai) => (
                    <td key={ai} className="n">
                      {/* Une charge annoncée hors des trois prévues se lit sur la ligne réaliste, avec ses kilos. */}
                      {(a.selectedTier === d.id || (!a.selectedTier && a.weight > 0 && d.id === 'realistic')) && (
                        <span className={`tag ${a.result === 'norep' ? 'ro' : 'or'}`}>{a.result ? ETATS[a.result] : 'Annoncé'}{a.selectedTier ? '' : ` ${fr(a.weight)}`}</span>
                      )}
                      <Prevu a={a} tier={d.id} herite={chainedInheritedTiers(m.attempts, ai)?.[d.id] ?? 0} label={`${m.name}, essai ${ai + 1}, ${SCENARIOS[d.id].toLowerCase()}`}
                             onChange={x => setAttempt(pi, mi, ai, x)} />
                    </td>
                  ))}
                </tr>
              )))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

/** Une charge prévue. Vide, elle reprend celle de l'essai précédent, montrée en gris.
 *  Un essai annoncé ne se replanifie plus : son plan est ce qui a fixé l'ordre de barre. */
function Prevu({ a, tier, herite, label, onChange }: { a: Attempt; tier: keyof typeof SCENARIOS; herite: number; label: string; onChange: (a: Attempt) => void }) {
  const w = a.weights ?? { pessimistic: 0, realistic: 0, optimistic: 0 };
  return <Champ className="in p" label={label} inputMode="decimal" colonne={`${label.split(',')[0]}-${tier}`} disabled={!!a.selectedTier}
                placeholder={herite ? fr(herite) : '–'} valeur={w[tier] ? fr(w[tier]) : ''} onValider={v => onChange({ ...a, weights: { ...w, [tier]: kg(v) } })} />;
}

/* ── Plateau : qui passe, avec quoi, et le verdict ── */

/** L'athlète et l'essai ouverts. */
type Place = { g: string | null; m: number; e: number; qui: string | null };

const identite = (p: Participant) => p.uid ?? p.name;
/** Un athlète se retrouve par lui-même, pas par son rang, qu'un retrait décale ; deux invités du même nom se distinguent par leur ordre. */
const cleDe = (P: Participant[], i: number) => `${identite(P[i])}#${P.slice(0, i).filter(x => identite(x) === identite(P[i])).length}`;

/** ⚠️ LA CARTE OUVERTE NE BOUGE QUE SUR UN GESTE : un verdict posé ici ou par un
 *  autre coach avance la séquence, jamais la carte. Sinon le verdict suivant
 *  tomberait sur un autre essai que celui qu'on regarde. */
function Plateau({ P, flights, mouvements, essais, reglement, ecrit, setAttempt }: {
  P: Participant[]; flights: Flight[]; mouvements: string[]; essais: number; reglement: Reglement; ecrit: boolean; setAttempt: SetAttempt;
}) {
  const { t } = useTranslation();
  const G = flightsEnLice(P, nomsDe(flights));
  const placeAuTour = (dans: string | null, mvt: number, essai: number): Place => {
    const F = ordreDuTour(P, dans, mouvements[mvt], essai);
    const i = (F.find(f => !f.juge) ?? F[0])?.index;
    return { g: dans, m: mvt, e: essai, qui: i == null ? null : cleDe(P, i) };
  };
  const placeEnCours = (dans: string | null) => { const o = premierTourOuvert(P, dans, mouvements, essais); return placeAuTour(dans, o.mouvement, o.essai); };
  const [place, setPlace] = useState<Place>(() => placeEnCours(G[0] ?? null));
  // La charge libre vise l'essai pour lequel sa fenêtre s'est ouverte.
  const [autre, setAutre] = useState<string | null>(null);
  const { m, e } = place;
  const rang = place.qui == null ? -1 : P.findIndex((_, i) => cleDe(P, i) === place.qui);
  const g = rang >= 0 ? P[rang].flight ?? null : G.includes(place.g) ? place.g : G[0] ?? null;
  // L'athlète ouvert n'est plus inscrit : sa carte n'existe plus.
  if (place.qui != null && rang < 0) setPlace(placeEnCours(g));

  const ouvert = premierTourOuvert(P, g, mouvements, essais);
  const suivant = ordreDuTour(P, g, mouvements[ouvert.mouvement], ouvert.essai).find(f => !f.juge);
  const file = ordreDuTour(P, g, mouvements[m], e);
  const sel = rang >= 0 ? rang : undefined;
  const p = sel != null ? P[sel] : undefined;
  const mi = p ? p.movements.findIndex(x => x.name === mouvements[m]) : -1;
  const A = p?.movements[mi]?.attempts;
  const a = A?.[e];
  const nomM = p?.movements[mi]?.mouvementReel ?? mouvements[m];
  const direct = m === ouvert.mouvement && e === ouvert.essai;
  const reprendre = () => setPlace(placeEnCours(g));
  const ecrire = (x: Attempt | null) => { if (x && sel != null) setAttempt(sel, mi, e, x); };
  const juger = (v: 'rep' | 'norep') => { if (A) ecrire(jugerLEssai(A, e, v)); };
  const essaiOuvert = `${place.qui}-${m}-${e}`;
  const categories = flights.find(f => f.name === g)?.categories ?? [];
  const plan = A && a ? planDeLEssai(A, e) : null;
  const plancher = A ? plancherDAnnonce(A, e) : 0;
  const libre = !!a && horsPlan(a);
  const enBarre = direct && suivant != null && suivant.index === sel;

  return (
    <>
      <div className="row">
        {G.length > 1 && <Seg label="Groupe" valeur={g ?? ''} onChoisir={v => setPlace(placeEnCours(v || null))} choix={G.map(x => [x ?? '', nomDuGroupe(t, x)] as const)} />}
        <Seg label="Mouvement" valeur={String(m)} onChoisir={v => setPlace(placeAuTour(g, +v, 0))} choix={mouvements.map((x, i) => [String(i), x] as const)} />
        <Seg label="Essai" valeur={String(e)} onChoisir={v => setPlace(placeAuTour(g, m, +v))}
             choix={Array.from({ length: essais }, (_, i) => { const f = ordreDuTour(P, g, mouvements[m], i); return [String(i), <>Essai {i + 1}{f.length > 0 && f.every(x => x.juge) ? ' ✓' : ''}</>] as const; })} />
        {!direct && suivant && !a?.result && <button type="button" className="b g" onClick={reprendre}>Revenir au tour en cours</button>}
      </div>
      {!p || !A || !a || !plan ? <Vide ic="cup" titre="Personne ne passe ce tour" /> : (
        <div className="duo">
          <div className="col">
            <section className="card barre" aria-label={p.name}>
              <span className="mut">{enBarre ? 'En barre' : a.result ? ETATS[a.result] : 'À venir'}, {nomM.toLowerCase()}, essai {e + 1}</span>
              <h2>{p.name}</h2>
              <div className="charge"><b>{chargeAnnoncee(A, e) ? fr(chargeAnnoncee(A, e)) : '–'}</b><span className="un">kg</span>{!a.weight && chargeAnnoncee(A, e) > 0 && <small>prévu, pas encore annoncé</small>}</div>
              {ecrit && (
                <>
                  <b>Charge annoncée</b>
                  <p className="mut pt">{plancher ? `Au moins ${fr(plancher)} kg, comme à l'essai précédent` : 'Une des trois prévues, ou une autre'}</p>
                  <div className="annonce">
                    {TIER_DEFS.map(d => (
                      <button key={d.id} type="button" className="b" aria-pressed={a.selectedTier === d.id} disabled={a.selectedTier !== d.id && !annoncer(A, e, d.id)} onClick={() => ecrire(annoncer(A, e, d.id))}>
                        <span>{plan[d.id] ? fr(plan[d.id]) : '–'}<small>{SCENARIOS[d.id]}</small></span>
                      </button>
                    ))}
                    <button type="button" className="b" aria-pressed={libre} onClick={() => libre ? ecrire({ ...a, weight: 0 }) : setAutre(essaiOuvert)}><span>{libre ? fr(a.weight) : '±'}<small>Autre</small></span></button>
                  </div>
                  <div className="dx verdict">
                    <button type="button" className="b non" aria-pressed={a.result === 'norep'} disabled={!jugerLEssai(A, e, 'norep')} onClick={() => juger('norep')}>Refusé</button>
                    <button type="button" className={`b ${a.result === 'rep' || !a.result ? 'o' : ''}`} aria-pressed={a.result === 'rep'} disabled={!jugerLEssai(A, e, 'rep')} onClick={() => juger('rep')}>Validé</button>
                  </div>
                  {a.result === 'norep' && (
                    <label className="lab">Motif du refus
                      <select className="in" value={a.norepReason || 'unknown'} onChange={x => ecrire({ ...a, norepReason: x.target.value })}>
                        {getNorepReasons(mouvements[m], reglement).map(r => <option key={r.id} value={r.id}>{r.auto ? '⚠ ' : ''}{norepLabel(r.id)}</option>)}
                      </select>
                    </label>
                  )}
                  {a.result && <button type="button" className="sw" role="switch" aria-checked={!!a.varUsed} onClick={() => ecrire({ ...a, varUsed: !a.varUsed })}><span>{t('competition.var')}</span><i /></button>}
                </>
              )}
              {!ecrit && a.result === 'norep' && a.norepReason && <p className="mut">{norepLabel(a.norepReason)}</p>}
              {a.result && suivant && <button type="button" className="b cp-suiv" onClick={reprendre}>Au suivant, {P[suivant.index].name}</button>}
            </section>
            {!ecrit && <FeuilleLue p={p} mouvements={mouvements} essais={essais} ici={{ m, e }} />}
          </div>
          <section className="card tab defx">
            {flights.length > 0 && (
              <div className="ch"><h3>{nomDuGroupe(t, g)}</h3>
                <span className="mut">{g === null ? t('competition.horsGroupeExplication') : categories.map(c => `${c.gender} ${c.weightCategory}`).join(', ') || t('competition.groupeVide')}</span>
              </div>
            )}
            <table className="t cl t-ordre">
              <thead><tr><th>Ordre</th><th>Athlète</th>{Array.from({ length: essais }, (_, i) => <th key={i} className="n">Essai {i + 1}</th>)}<th className="n">Total</th></tr></thead>
              <tbody>
                {file.map((f, i) => {
                  const x = P[f.index];
                  const T = x.movements.find(q => q.name === mouvements[m])?.attempts ?? [];
                  return (
                    <tr key={f.index} className={f.index === sel ? 'on' : ''} onClick={() => setPlace({ g, m, e, qui: cleDe(P, f.index) })}>
                      <td className="ter">{i + 1}</td>
                      <td><button type="button" className="nomb" aria-current={f.index === sel || undefined}>{x.name}</button></td>
                      {Array.from({ length: essais }, (_, k) => {
                        const c = chargeAnnoncee(T, k);
                        const r = T[k]?.result;
                        return <td key={k} className={`n ${k === e ? 'ici' : ''} ${r === 'rep' ? 'ac' : r === 'norep' ? 'red' : 'mut'}`}>{c ? fr(c) : '–'}{r && <span className="sr-only"> {ETATS[r]}</span>}</td>;
                      })}
                      <td className="n"><b>{x.score ? fr(x.score) : '–'}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>
      )}
      {autre === essaiOuvert && A && (
        <FenetreCharge plancher={plancher} onFermer={() => setAutre(null)}
                       onAnnoncer={charge => { const x = annonceLibre(A, e, charge); ecrire(x); return x !== null; }} />
      )}
    </>
  );
}

/** Une charge hors plan. Refusée, la fenêtre reste ouverte et dit pourquoi. */
function FenetreCharge({ plancher, onAnnoncer, onFermer }: { plancher: number; onAnnoncer: (charge: number) => boolean; onFermer: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState('');
  const [refus, setRefus] = useState(false);
  return (
    <Fenetre ouverte onFermer={onFermer} titre="Annoncer une autre charge" aide={plancher ? `Au moins ${fr(plancher)} kg, comme à l'essai précédent.` : undefined}>
      <form onSubmit={e => { e.preventDefault(); if (onAnnoncer(kg(v))) onFermer(); else setRefus(true); }}>
        <label>Charge, kg<input autoFocus inputMode="decimal" value={v} aria-invalid={refus} aria-describedby={refus ? 'charge-refus' : undefined}
                                onChange={e => { setV(e.target.value); setRefus(false); }} /></label>
        {refus && <div id="charge-refus" role="alert" className="cp-refus">{plancher > 0 && kg(v) > 0 ? t('competition.annonceEnBaisse', { plancher: fr(plancher) }) : t('competition.chargeIllisible')}</div>}
        <div className="f"><button type="button" className="b" onClick={onFermer}>Annuler</button><button className="b o">Annoncer</button></div>
      </form>
    </Fenetre>
  );
}

/** Tous les essais d'un athlète, pour qui lit sans écrire. À venir, un essai montre
 *  ses trois charges ; annoncé ou jugé, la seule qui compte. */
function FeuilleLue({ p, mouvements, essais, ici }: { p: Participant; mouvements: string[]; essais: number; ici: { m: number; e: number } }) {
  const vise = p.projection;
  return (
    <section className="card" aria-label={`Feuille de ${p.name}`}>
      <div className="ch"><h3>Sa feuille</h3><span className="mut">{[p.weightCategory, p.bodyweight && `${fr(p.bodyweight)} kg`].filter(Boolean).join(', ')}</span></div>
      {vise && TIER_DEFS.some(d => vise[d.id] > 0) && (
        <div>
          <small className="mut">Total réaliste</small>
          <div><b className="moy">{vise.realistic ? fr(vise.realistic) : '–'}</b><span className="un">kg</span></div>
          <span className="pt">Prudent {vise.pessimistic ? fr(vise.pessimistic) : '–'}, ambitieux {vise.optimistic ? fr(vise.optimistic) : '–'}</span>
        </div>
      )}
      {mouvements.map((nom, mi) => {
        const mv = p.movements.find(x => x.name === nom);
        return mv && (
          <div key={nom} className="cp-mv">
            <h4>{mv.mouvementReel ?? nom}</h4>
            <div className="cp-es">
              {mv.attempts.slice(0, essais).map((a, k) => {
                const charge = chargeAnnoncee(mv.attempts, k);
                const annonce = a.selectedTier ? SCENARIOS[a.selectedTier] : horsPlan(a) ? 'Hors plan' : '';
                return (
                  <div key={k} className={mi === ici.m && k === ici.e ? 'ici' : undefined} title={annonce || undefined}>
                    <span className="sr-only">Essai {k + 1} : </span>
                    <b className={a.result === 'rep' ? 'ac' : a.result === 'norep' ? 'red' : undefined}>{charge ? fr(charge) : '–'}</b>
                    <small>{a.result ? ETATS[a.result] : annonce || bornes(planDeLEssai(mv.attempts, k))}</small>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <p className="pt cp-leg">En grand, la charge réaliste. En petit, de la prudente à l'ambitieuse.</p>
    </section>
  );
}

/* ── Classement ── */

/** Dans un groupe, on se compare en kilos ; tous groupes confondus, au RIS seul. */
function Classement({ P, flights, mouvements }: { P: Participant[]; flights: Flight[]; mouvements: string[] }) {
  const { t } = useTranslation();
  const G = flightsEnLice(P, nomsDe(flights));
  const [vue, setVue] = useState<'groupes' | 'general'>('groupes');
  const raison = (p: Participant) => t('competition.risNonCalculable', { raison: t(!p.bodyweight ? 'misc.missingWeight' : !p.gender ? 'misc.missingGender' : 'misc.noValidRep') });
  const table = (L: { p: Participant; i: number }[], general: boolean) => (
    <table className="t t-class">
      <thead><tr><th>Rang</th><th>Athlète</th>{general && flights.length > 0 && <th>Groupe</th>}{mouvements.map(m => <th key={m} className="n mv">{m}</th>)}<th className="n">Visé</th><th className="n">Total</th><th className="n">RIS</th></tr></thead>
      <tbody>
        {L.map(({ p, i }, r) => {
          const classe = general ? p.ris != null : p.score > 0;
          return (
            <tr key={i} className={r === 0 && classe ? 'on' : ''}>
              <td><b>{classe ? r + 1 : '–'}</b></td>
              <td><b>{p.name}</b> <span className="ter">{p.weightCategory}</span></td>
              {general && flights.length > 0 && <td className="mut">{nomDuGroupe(t, p.flight ?? null)}</td>}
              {mouvements.map(m => { const b = meilleur(p.movements.find(x => x.name === m)?.attempts ?? []); return <td key={m} className="n mut mv">{b ? fr(b) : '–'}</td>; })}
              <td className="n mut">{p.projection?.realistic ? fr(p.projection.realistic) : '–'}<span className="cp-b">{bornes(p.projection)}</span></td>
              <td className="n"><b>{p.score ? `${fr(p.score)} kg` : '–'}</b></td>
              <td className="n mut" title={p.ris != null ? undefined : raison(p)}>{p.ris != null ? ris(p.ris) : '–'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <>
      <div className="row"><Seg label="Classement" valeur={vue} onChoisir={setVue} choix={[['groupes', G.length > 1 ? 'Par groupe, au total' : 'Au total'], ['general', G.length > 1 ? 'Général, au RIS' : 'Au RIS']]} /></div>
      <div className="col">
        {vue === 'general' ? <section className="card tab defx">{table(classementAuRis(P), true)}</section>
          : G.length < 2 ? <section className="card tab defx">{table(classementDuGroupe(P, G[0] ?? null), false)}</section>
          : G.map(g => <section key={g ?? ''} className="card tab defx"><div className="ch"><h3>{nomDuGroupe(t, g)}</h3></div>{table(classementDuGroupe(P, g), false)}</section>)}
      </div>
    </>
  );
}

/* ── Qui encadre, et quel jour ── */

const DISPO: Record<CoachAvailabilityStatus, { t: string; c: string; suite: CoachAvailabilityStatus }> = {
  pending: { t: 'Pas répondu', c: '', suite: 'available' },
  available: { t: 'Disponible', c: 'ok', suite: 'unavailable' },
  unavailable: { t: 'Indisponible', c: 'hs', suite: 'pending' },
};

function Coachs({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { data: L = [] } = useCompetitionAvailability(id);
  const poser = useSetCoachAvailability(id);
  const jours = [...new Set(L.map(x => x.day))].sort();
  const coachs = [...new Map(L.map(x => [x.coachUid, x.coachName]))];
  const attendues = L.filter(x => x.status === 'pending').length;
  return (
    <section className="card tab defx">
      {attendues > 0 && <div className="ch"><span className="mut">{t('availability.pendingCount', { count: attendues })}</span></div>}
      <table className="t">
        <thead><tr><th>Coach</th>{jours.map(j => <th key={j}>{jourCourt(j)}</th>)}</tr></thead>
        <tbody>
          {coachs.map(([uid, nom]) => (
            <tr key={uid}>
              <td><b>{nom}</b></td>
              {jours.map(j => {
                const d = DISPO[L.find(x => x.coachUid === uid && x.day === j)?.status ?? 'pending'];
                return <td key={j}><button type="button" className={`pill ${d.c}`} disabled={!me?.isCoach} aria-label={`${nom}, ${jourCourt(j)} : ${d.t}`}
                                           onClick={() => poser.mutate({ coachUid: uid, day: j, status: d.suite }, { onError: toastSaveError })}><i />{d.t}</button></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

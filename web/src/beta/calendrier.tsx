import { useMemo, useState, type PointerEvent } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import type { ExerciseEditing } from '@/api/types';
import { cleContenuDeBloc, contenuDeBloc } from '@/api/hooks/use-block-content';
import { useCoachAvailability, useCompetitions } from '@/api/hooks/use-competitions';
import { useDeleteEvent, useEvents, usePatchEvent, useUpsertEvent } from '@/api/hooks/use-events';
import { useProgramStructure } from '@/api/hooks/use-structure';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { athleteCompetitions } from '@/lib/athlete';
import { evenementsDuJour, moisVoisin, semainesDuMois } from '@/lib/calendrier-mois';
import { draftFromEvent, estModifiable, EVENT_CATEGORIES, type DraftEvent } from '@/lib/evenement-calendrier';
import {
  ajouterJours, axeDeLaFrise, chevauchements, ecartEnJours, lignesDeMacro, placer, type EvenementDeFrise,
} from '@/lib/frise-periodisation';
import { useProgramSelection } from '@/lib/program-selection';
import { toastSaveError } from '@/lib/save-error';
import { useLocalStorageState } from '@/lib/storage';
import { Carte, Fenetre, Menu, plur, Seg, Vide, type Entree } from './briques';
import { useRegard } from './contexte';
import { AUJ, court, jourLong, maju, mois as nomDuMois } from './dates';
import { Ic } from './icones';
import { demi, estFaite, etat, rpeDeLaLigne } from './seance';
import './lot-b.css';

type Vue = 'mois' | 'frise';
const estVue = (v: unknown): v is Vue => v === 'mois' || v === 'frise';
const NOMS: Record<DraftEvent['type'], string> = { vacation: 'Vacances', travel: 'Voyage', rest: 'Repos', other: 'Autre' };
const plage = (d: string, f: string) => `${court(d)}${f !== d ? ` au ${court(f)}` : ''}`;
const vers = (n: string) => `Vers ${/^[aeiouyéèêâîôh]/i.test(n) ? "l'" : ''}${n}`;

interface JourDeSeance { semaine: string; id: string; rang: number; nom: string; faite: boolean; ratees: number; rpe: number }

export function Calendrier() {
  const r = useRegard();
  const a = r.selected!;
  const id = r.canView ? a.id : null;
  const programme = r.canView ? a.programId : null;
  const navigate = useNavigate();
  const confirmer = useConfirm();
  const { data: macros = [] } = useProgramStructure(programme);
  const { data: events = [] } = useEvents(id);
  const { data: competitions = [] } = useCompetitions();
  const { data: coaching = [] } = useCoachAvailability(a.linkedUserId);
  const ajouter = useUpsertEvent(id);
  const modifier = usePatchEvent(id);
  const supprimer = useDeleteEvent(id);
  const [vue, setVue] = useLocalStorageState<Vue>('eitri-calendrier-vue', 'mois', estVue);
  const [mois, setMois] = useState(`${AUJ().slice(0, 7)}-01`);
  const [brouillon, setBrouillon] = useState<DraftEvent | null>(null);
  const [macroVu, setMacroVu] = useState<string | null>(null);
  const choix = useProgramSelection(programme, macros);
  const auj = AUJ();
  const onError = toastSaveError;
  const peutEcrire = r.canEdit && !!id;

  const evenements = useMemo<EvenementDeFrise[]>(() => {
    const miennes = athleteCompetitions(competitions, a);
    const vues = new Set(miennes.map(c => c.id));
    const encadrees = new Set(coaching.filter(x => x.status === 'available').map(x => x.competitionId));
    return [
      ...[...miennes, ...competitions.filter(c => encadrees.has(c.id) && !vues.has(c.id))].map((c): EvenementDeFrise => ({
        id: `competition-${c.id}`, nature: 'competition', type: 'competition', nom: c.name, emoji: '',
        debut: c.startDate, fin: c.endDate || c.startDate, peutSEntrainer: null, competitionId: c.id,
      })),
      ...events.filter(e => e.startDate).map((e): EvenementDeFrise => ({
        id: e.id, nature: e.type === 'competition' ? 'competition' : 'evenement', type: e.type ?? 'other', nom: e.name, emoji: e.emoji ?? '',
        debut: e.startDate, fin: e.endDate || e.startDate, peutSEntrainer: e.canTrain ?? null,
      })),
    ].sort((x, y) => x.debut.localeCompare(y.debut));
  }, [competitions, coaching, events, a]);

  const nouveau = (debut = auj, fin = debut) => setBrouillon({ type: 'other', name: '', emoji: '📌', startDate: debut, endDate: fin, canTrain: true });
  const ouvrir = (e: EvenementDeFrise) => {
    if (e.competitionId) { void navigate(`/competitions/${e.competitionId}`); return; }
    const ev = events.find(x => x.id === e.id);
    if (ev && peutEcrire && estModifiable(ev)) setBrouillon(draftFromEvent(ev));
  };
  const oter = async (e: EvenementDeFrise) => {
    if (await confirmer({ title: `Supprimer « ${e.nom} » ?`, description: `${plage(e.debut, e.fin)}. Les séances de ces jours-là ne bougent pas.`, confirmLabel: 'Supprimer', tone: 'destructive' }))
      supprimer.mutate(e.id, { onError });
  };
  const enregistrer = () => {
    if (!brouillon?.name.trim()) return;
    const { id: evId, ...b } = brouillon;
    const corps = { ...b, name: b.name.trim(), endDate: b.endDate && b.endDate >= b.startDate ? b.endDate : b.startDate };
    if (evId) modifier.mutate({ id: evId, patch: corps }, { onError });
    else ajouter.mutate({ event: corps }, { onError });
    setBrouillon(null);
  };

  const vues = <Seg label="Vue" valeur={vue} choix={[['mois', 'Mois'], ['frise', 'Frise']]} onChoisir={setVue} />;
  const plus = peutEcrire && <button type="button" className="b o" onClick={() => nouveau()}><Ic n="plus" />Événement</button>;

  return (
    <>
      {vue === 'mois' ? (
        <>
          <div className="tl">
            <h2>{maju(nomDuMois(mois))}</h2>
            <div className="r1">
              <button type="button" className="i r" aria-label="Mois précédent" onClick={() => setMois(moisVoisin(mois, -1))}><Ic n="chev" tourne={90} /></button>
              <button type="button" className="b" onClick={() => setMois(`${auj.slice(0, 7)}-01`)}>Aujourd'hui</button>
              <button type="button" className="i r" aria-label="Mois suivant" onClick={() => setMois(moisVoisin(mois, 1))}><Ic n="chev" tourne={-90} /></button>
              {plus}
            </div>
          </div>
          <div className="row">{vues}</div>
          <div className="corps">
            <Mois mois={mois} programme={programme} macros={macros} evenements={evenements} masquer={r.mode === 'athlete'}
                  onEvenement={ouvrir} onSeance={(s, seance) => void navigate(`/training?week=${s}&session=${seance}`)}
                  peutOuvrir={e => !!e.competitionId || (peutEcrire && events.some(x => x.id === e.id && estModifiable(x)))}
                  onAjouter={peutEcrire ? nouveau : null} />
            <div className="col c3 dr">
              <Liste evenements={evenements} peutEcrire={peutEcrire} onOuvrir={ouvrir} onOter={e => void oter(e)} />
            </div>
          </div>
        </>
      ) : frise()}
      {brouillon && <Formulaire b={brouillon} poser={setBrouillon} moi={r.isSelf && r.mode === 'athlete'} onFermer={() => setBrouillon(null)} onValider={enregistrer} />}
    </>
  );

  /* ── La frise : un macro, ses blocs, les événements qui le touchent ── */
  function frise() {
    const macro = macros.find(m => m.id === macroVu) ?? choix.macro;
    const ligne = lignesDeMacro(macros, auj).find(l => l.id === macro?.id);
    const cadre = ligne ? [ligne] : [];
    const axe = axeDeLaFrise(cadre, evenements, auj);
    const E = evenements.filter(e => e.fin >= axe.debut && e.debut <= axe.fin);
    const cible = E.find(e => e.nature === 'competition' && e.debut >= auj);
    const pc = (n: number) => `${(n / axe.jours) * 100}%`;
    const place = (d: string, f: string) => { const p = placer(axe, d, f); return { left: pc(p.x), width: `calc(${pc(p.largeur)} - 2px)` }; };
    const vides = macro?.blocks.filter(b => !ligne?.blocs.some(x => x.id === b.id)) ?? [];
    const nomBloc = (b: { name: string | null; blockNumber: number }) => b.name || `Bloc ${b.blockNumber}`;
    const nomMacro = (m: { name: string | null; macroNumber: number }) => m.name || `Macro ${m.macroNumber}`;
    const trou = cible && ligne ? ecartEnJours(ligne.fin, cible.debut) : 0;
    const double = chevauchements(cadre)[0];
    const x = pc(ecartEnJours(axe.debut, auj) + 0.5);
    if (!macro) return (
      <>
        <div className="tl"><h2>Calendrier</h2><div className="r1">{plus}</div></div>
        <div className="row">{vues}</div>
        <Vide ic="cal" titre="Pas encore de programme">La frise se dessine avec le premier bloc daté.</Vide>
      </>
    );
    return (
      <>
        <div className="tl">
          <h2>{cible ? vers(cible.nom) : nomMacro(macro)}</h2>
          {cible && <p>{plur(ecartEnJours(auj, cible.debut), 'jour')}</p>}
          <div className="r1">{plus}</div>
        </div>
        <div className="row">
          {vues}
          {macros.length > 1
            ? <Menu entrees={macros.map(m => ({ t: nomMacro(m), on: m.id === macro.id, f: () => setMacroVu(m.id) }))}><button type="button" className="fil">{nomMacro(macro)}<Ic n="chev" /></button></Menu>
            : <span className="mut">{nomMacro(macro)}</span>}
        </div>
        <section className="card gan" style={{ paddingBottom: 12 }}>
          <div style={{ position: 'relative' }}>
            <div className="gl" style={{ border: 0, minHeight: 26, color: 'var(--ter)' }}>
              <span /><div style={{ height: 20 }}>{axe.mois.map(m => <em key={m.iso} className="tj" style={{ left: pc(m.x), lineHeight: '20px' }}>{maju(new Date(`${m.iso}T12:00:00`).toLocaleDateString('fr-FR', { month: 'short' }))}</em>)}</div>
            </div>
            {ligne?.blocs.map(b => (
              <div className="gl" key={b.id}>
                <b title={b.nom}>{b.nom}</b>
                <div>{b.semaines.map(w => (
                  <button key={w.id} type="button" className={`court ${w.courante ? 'cu' : ''}`} style={place(w.debut, w.fin)}
                          title={`Semaine ${w.numero}, ${b.nom}\n${plage(w.debut, w.fin)}`} aria-label={`Semaine ${w.numero}, ${b.nom}, ${plage(w.debut, w.fin)}`}
                          onClick={() => void navigate(`/training?week=${w.id}`)}>S{w.numero}</button>
                ))}</div>
              </div>
            ))}
            {vides.map(b => (
              <div className="gl" key={b.id}><b>{nomBloc(b)}</b><div><em style={{ left: `calc(${pc(ecartEnJours(axe.debut, ligne && ligne.fin > auj ? ligne.fin : auj))} + 12px)` }}>{b.weeks.length ? 'Sans dates' : 'Pas encore écrit'}</em></div></div>
            ))}
            {E.map(e => {
              const p = placer(axe, e.debut < axe.debut ? axe.debut : e.debut, e.fin > axe.fin ? axe.fin : e.fin);
              const comp = e.nature === 'competition';
              const ev = peutEcrire && events.find(y => y.id === e.id);
              const barre = (
                <button type="button" className={comp ? 'co' : e.peutSEntrainer === false ? 'ev' : ''} aria-label={`${e.nom}, ${plage(e.debut, e.fin)}`} title={`${e.nom}\n${plage(e.debut, e.fin)}`}
                        style={{ left: pc(p.x), width: `max(9px, ${pc(p.largeur)})` }} onClick={ev ? undefined : () => ouvrir(e)} />
              );
              return (
                <div className="gl" key={e.id}>
                  <b title={e.nom}>{e.nom}</b>
                  <div>
                    {ev ? <Menu entrees={[{ h: e.nom }, estModifiable(ev) && { t: 'Modifier', ic: 'pen', f: () => ouvrir(e) }, { t: 'Supprimer', ic: 'bin', x: true, f: () => void oter(e) }]}>{barre}</Menu> : barre}
                    {p.x / axe.jours < 0.8
                      ? <em style={{ left: `calc(${pc(p.x + p.largeur)} + ${comp ? 18 : 14}px)` }}>{comp ? court(e.debut) : e.peutSEntrainer === false ? 'Pas de séance' : "S'entraîne"}</em>
                      : <em style={{ right: `calc(${pc(axe.jours - p.x)} + 10px)` }}>{comp ? court(e.debut) : e.peutSEntrainer === false ? 'Pas de séance' : "S'entraîne"}</em>}
                  </div>
                </div>
              );
            })}
            {peutEcrire && <PisteDAjout axe={axe} onAjouter={nouveau} />}
            <div className="gl fond"><span /><div><i className="now" style={{ left: x }} /></div></div>
          </div>
          <div className="gl" style={{ border: 0, minHeight: 24 }}><span /><div style={{ height: 20 }}>
            <em className="tj" style={{ left: x, transform: 'translateX(-50%)', color: 'var(--fg)', lineHeight: '22px' }}>Aujourd'hui</em>
          </div></div>
        </section>
        {trou > 7 && cible && ligne && (
          <div className="card nt" style={{ marginTop: 14 }}><div><b>Rien de prévu du {court(ajouterJours(ligne.fin, 1))} au {court(cible.debut)}</b><p>{plur(Math.round(trou / 7), 'semaine')} avant la compétition</p></div></div>
        )}
        {double && (
          <div className="card nt" style={{ marginTop: 14 }}><div><b>{double.a.nom} et {double.b.nom} se chevauchent</b><p>{plage(double.debut, double.fin)}</p></div></div>
        )}
        {r.mode === 'coach' && vides[0] && !vides[0].weeks.length && (
          <button type="button" className="b o" style={{ marginTop: 14 }} onClick={() => { choix.select({ macroId: macro.id, blockId: vides[0].id }); void navigate('/training'); }}>Écrire « {nomBloc(vides[0])} »</button>
        )}
      </>
    );
  }
}

/** Glisser sur les jours ouvre le formulaire, dates remplies ; un simple toucher vaut un jour. */
function PisteDAjout({ axe, onAjouter }: { axe: ReturnType<typeof axeDeLaFrise>; onAjouter: (debut: string, fin: string) => void }) {
  const [choix, setChoix] = useState<{ de: number; a: number } | null>(null);
  const jour = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(axe.jours - 1, Math.floor(((e.clientX - b.left) / b.width) * axe.jours)));
  };
  const debut = choix && Math.min(choix.de, choix.a);
  const fin = choix && Math.max(choix.de, choix.a);
  return (
    <div className="gl"><span className="mut">Ajouter</span>
      <div style={{ touchAction: 'pan-y', cursor: 'crosshair', borderRadius: 9, background: 'var(--inset)', userSelect: 'none' }}
           onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); const j = jour(e); setChoix({ de: j, a: j }); }}
           onPointerMove={e => { if (choix) setChoix({ ...choix, a: jour(e) }); }}
           onPointerCancel={() => setChoix(null)}
           onPointerUp={() => { if (debut !== null && fin !== null) onAjouter(ajouterJours(axe.debut, debut), ajouterJours(axe.debut, fin)); setChoix(null); }}>
        {debut !== null && fin !== null
          ? <><i style={{ position: 'absolute', height: 30, borderRadius: 9, background: 'var(--gold)', left: `${(debut / axe.jours) * 100}%`, width: `${((fin - debut + 1) / axe.jours) * 100}%` }} />
            <em className="tj" style={{ left: 10, top: -20 }}>{plage(ajouterJours(axe.debut, debut), ajouterJours(axe.debut, fin))}</em></>
          : <em style={{ left: 10 }}>Glisse sur les jours</em>}
      </div>
    </div>
  );
}

type Macros = NonNullable<ReturnType<typeof useProgramStructure>['data']>;

function Mois({ mois, programme, macros, evenements, masquer, onEvenement, onSeance, peutOuvrir, onAjouter }: {
  mois: string; programme: string | null | undefined; macros: Macros; evenements: EvenementDeFrise[]; masquer: boolean;
  onEvenement: (e: EvenementDeFrise) => void; onSeance: (semaine: string, seance: string) => void;
  peutOuvrir: (e: EvenementDeFrise) => boolean; onAjouter: ((d: string) => void) | null;
}) {
  const jours = semainesDuMois(mois).flat();
  const auj = AUJ();
  const blocs = macros.flatMap(m => m.blocks).filter(b => b.weeks.some(w => w.startDate && w.endDate && w.startDate <= jours.at(-1)! && w.endDate >= jours[0]));
  const cachees = new Set(masquer ? blocs.flatMap(b => b.weeks.filter(w => w.hidden).map(w => w.id)) : []);
  const contenus = useQueries({
    queries: blocs.map(b => ({ queryKey: cleContenuDeBloc(programme, b.id), queryFn: () => contenuDeBloc(programme, b.id), staleTime: 30_000, enabled: !!programme })),
  });
  const seances = new Map<string, JourDeSeance[]>();
  for (const c of contenus) for (const w of c.data?.weeks ?? []) {
    if (cachees.has(w.id)) continue;
    (w.sessions ?? []).forEach((s, rang) => {
      const d = s.sessionDate?.slice(0, 10);
      if (!d) return;
      const L = s.exercises as ExerciseEditing[];
      seances.set(d, [...(seances.get(d) ?? []), {
        semaine: w.id, id: s.id ?? '', rang, nom: s.name, faite: L.some(estFaite), ratees: L.filter(x => etat(x)?.ton === 'red').length,
        rpe: Math.max(0, ...L.map(x => rpeDeLaLigne(x) ?? 0)),
      }]);
    });
  }
  return (
    <section className="card c9 pl">
      <div className="mois">
        {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(x => <span key={x}>{x}</span>)}
        {jours.map(d => {
          const S = seances.get(d) ?? [];
          const E = evenementsDuJour(d, evenements);
          const dur = S.some(s => s.ratees || s.rpe >= 9);
          const T = [
            ...S.map(s => !s.faite ? 'Séance' : s.ratees ? `Fait, ${plur(s.ratees, 'ratée')}` : s.rpe >= 9 ? `Fait, RPE ${demi(s.rpe)}` : 'Fait'),
            ...E.map(e => e.nom),
          ];
          const gestes: Entree[] = [
            ...S.map((s): Entree => ({ t: S.length > 1 ? `Ouvrir ${s.nom || `la séance ${s.rang + 1}`}` : 'Ouvrir la séance', ic: 'halt', f: () => onSeance(s.semaine, s.id) })),
            ...E.filter(peutOuvrir).map((e): Entree => ({ t: e.nom, ic: e.nature === 'competition' ? 'cup' : 'pen', f: () => onEvenement(e) })),
            ...(onAjouter ? [{ t: 'Ajouter un événement', ic: 'plus', f: () => onAjouter(d) }] : []),
          ];
          const bouton = (
            <button type="button" disabled={!gestes.length} aria-label={[jourLong(d), ...T].join(', ')}
                    onClick={gestes.length === 1 && 'f' in gestes[0] ? gestes[0].f : undefined}
                    className={`${d.slice(0, 7) !== mois.slice(0, 7) ? 'hm' : ''} ${d === auj ? 'au' : dur ? 'wa' : S.some(s => s.faite) || E.length ? 'fa' : ''}`}>
              <b>{+d.slice(8)}</b>{T.map((t, i) => <em key={i} title={t}>{t}</em>)}
            </button>
          );
          return gestes.length > 1 ? <Menu key={d} entrees={[{ h: maju(jourLong(d)) }, ...gestes]}>{bouton}</Menu> : <span key={d} style={{ display: 'contents' }}>{bouton}</span>;
        })}
      </div>
    </section>
  );
}

function Liste({ evenements, peutEcrire, onOuvrir, onOter }: {
  evenements: EvenementDeFrise[]; peutEcrire: boolean; onOuvrir: (e: EvenementDeFrise) => void; onOter: (e: EvenementDeFrise) => void;
}) {
  const auj = AUJ();
  const [passes, setPasses] = useState(false);
  const venir = evenements.filter(e => e.fin >= auj);
  const avant = evenements.filter(e => e.fin < auj).reverse();
  const ligne = (e: EvenementDeFrise) => (
    <div className="li" key={e.id}>
      <span className="g1"><b>{e.nom}</b><br /><small>{plage(e.debut, e.fin)}{e.nature === 'competition' ? ', compétition' : e.peutSEntrainer === false ? ', pas de séance' : ", s'entraîne"}</small></span>
      {e.competitionId
        ? <button type="button" className="i" aria-label={`Ouvrir ${e.nom}`} onClick={() => onOuvrir(e)}><Ic n="chev" tourne={-90} /></button>
        : peutEcrire && (
          <>
            {e.nature !== 'competition' && <button type="button" className="i" aria-label={`Modifier ${e.nom}`} onClick={() => onOuvrir(e)}><Ic n="pen" /></button>}
            <button type="button" className="i" aria-label={`Supprimer ${e.nom}`} onClick={() => onOter(e)}><Ic n="bin" /></button>
          </>
        )}
    </div>
  );
  return (
    <Carte titre="Événements" c="c3">
      {venir.length ? venir.map(ligne) : <p className="mut">Rien à venir.</p>}
      {avant.length > 0 && <button type="button" className="b g" aria-expanded={passes} style={{ marginTop: 6 }} onClick={() => setPasses(!passes)}>{passes ? 'Cacher les passés' : `Voir les passés (${avant.length})`}</button>}
      {passes && avant.map(ligne)}
    </Carte>
  );
}

function Formulaire({ b, poser, moi, onFermer, onValider }: {
  b: DraftEvent; poser: (b: DraftEvent) => void; moi: boolean; onFermer: () => void; onValider: () => void;
}) {
  return (
    <Fenetre ouverte onFermer={onFermer} titre={b.id ? "Modifier l'événement" : 'Nouvel événement'}>
      <form onSubmit={e => { e.preventDefault(); onValider(); }}>
        <label>Nom<input autoFocus value={b.name} onChange={e => poser({ ...b, name: e.target.value })} /></label>
        <div className="q">Type
          <Seg plein label="Type" valeur={b.type} choix={EVENT_CATEGORIES.map(c => [c.type, NOMS[c.type]] as const)}
               onChoisir={type => poser({ ...b, type, emoji: EVENT_CATEGORIES.find(c => c.type === type)!.emoji })} />
        </div>
        <div className="dx">
          <label>Du<input type="date" required value={b.startDate} onChange={e => poser({ ...b, startDate: e.target.value, endDate: b.endDate < e.target.value ? e.target.value : b.endDate })} /></label>
          <label>Au<input type="date" min={b.startDate} value={b.endDate} onChange={e => poser({ ...b, endDate: e.target.value })} /></label>
        </div>
        <div className="q">{moi ? "Tu t'entraînes ces jours-là ?" : 'Il y a des séances ces jours-là ?'}
          <Seg plein label="Séances ces jours-là" valeur={b.canTrain ? 'oui' : 'non'} choix={[['oui', 'Oui'], ['non', 'Non']]} onChoisir={v => poser({ ...b, canTrain: v === 'oui' })} />
        </div>
        <div className="f">
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o" disabled={!b.name.trim() || !b.startDate}>{b.id ? 'Enregistrer' : 'Ajouter'}</button>
        </div>
      </form>
    </Fenetre>
  );
}

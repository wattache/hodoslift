import { useState, type ReactNode } from 'react';

import './athlete.css';
import type { CyclePhase, DailyLogEntry, TrackingWeek } from '@/api/types';
import { useDailyLogs, usePatchDailyLog } from '@/api/hooks/use-daily-logs';
import { useFormeParJour } from '@/api/hooks/use-forme';
import { usePeseeDuJour, usePoidsSemaines, usePoserPoidsDepart } from '@/api/hooks/use-poids';
import { useTracking } from '@/api/hooks/use-tracking';
import { useTraining } from '@/api/hooks/use-training';
import { TrackingChart } from '@/components/dashboard/tracking-chart';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { orderedPrincipaux } from '@/lib/principaux';
import { useProgramSelection } from '@/lib/program-selection';
import { debutEtFin, reperes } from '@/lib/progression-tracker';
import { toastSaveError } from '@/lib/save-error';
import { useLocalStorageState } from '@/lib/storage';
import { BlocTableau } from '@/views/bloc-tableau';
import { Carte, Fenetre, Menu, plur, Seg, useLarge, Vide, type Entree } from './briques';
import { Clavier } from './clavier';
import { useRegard } from './contexte';
import { prenom } from './coque';
import { addDays, AUJ, court, jourLong, maju } from './dates';
import { Graphe } from './graphe';
import { Ic } from './icones';
import { fr, moyenne, nomEx } from './seance';
import './lot-b.css';

const ONGLETS = [
  ['jour', 'Au jour le jour'], ['poids', 'Poids par semaine'], ['charge', 'Charge et RPE'],
  ['progression', 'Progression'], ['bloc', 'Bloc en tableau'], ['series', 'Séries par semaine'],
] as const;
type Onglet = (typeof ONGLETS)[number][0];
const estOnglet = (v: unknown): v is Onglet => ONGLETS.some(([k]) => k === v);

const milliers = (n: number) => Math.round(n).toLocaleString('fr-FR');
const signe = (n: number, d = 1) => {
  const v = Math.round(Math.abs(n) * 10 ** d) / 10 ** d;
  return `${v === 0 ? '' : n > 0 ? '+' : '−'}${v >= 1000 ? milliers(v) : fr(v)}`;
};
const nombre = (n: number, d = 1) => (n >= 1000 ? milliers(n) : fr(Math.round(n * 10 ** d) / 10 ** d));

export function Tracker() {
  const r = useRegard();
  const id = r.canView ? r.selected!.id : null;
  const large = useLarge();
  const [onglet, setOnglet] = useLocalStorageState<Onglet>('hl-suivi-onglet', 'jour', estOnglet);
  const [mvt, setMvt] = useState<string>();
  const [duree, setDuree] = useState<Duree>('16');
  const bref = !large && r.mode === 'athlete';

  const tete = (sous: ReactNode, droite?: ReactNode) => bref && onglet === 'jour' ? (
    <div className="row">
      <Menu entrees={ONGLETS.slice(1).map(([k, t]) => ({ t, f: () => setOnglet(k) }))}><button type="button" className="b p">Poids, charge, progression<Ic n="chev" /></button></Menu>
    </div>
  ) : (
    <>
      <div className="tl"><h2>{ONGLETS.find(([k]) => k === onglet)![1]}</h2>{sous && <p>{sous}</p>}{droite && <div className="r1">{droite}</div>}</div>
      <div className="row"><Seg label="Suivi" valeur={onglet} choix={ONGLETS} onChoisir={setOnglet} /></div>
    </>
  );
  if (!id) return <Vide ic="act" titre="Suivi réservé">Ce suivi n'est visible que par l'athlète et son staff.</Vide>;
  const p = { id, tete };
  switch (onglet) {
    case 'poids': return <Poids {...p} peutPoser={r.isSelf || r.canManage} />;
    case 'charge': return <Charge {...p} mvt={mvt} setMvt={setMvt} duree={duree} setDuree={setDuree} />;
    case 'progression': return <Progression {...p} mvt={mvt} setMvt={setMvt} duree={duree} setDuree={setDuree} />;
    case 'bloc': return <Bloc tete={tete} />;
    case 'series': return <Series {...p} />;
    default: return <Jour {...p} />;
  }
}

type Tete = (sous: ReactNode, droite?: ReactNode) => ReactNode;

/* ── Au jour le jour ── */
type Cle = 'weight' | 'sleep' | 'water' | 'calories';
const MESURES: { k: Cle | 'forme'; t: string; u: string; ic: string; pas: number; max: number }[] = [
  { k: 'weight', t: 'Poids', u: 'kg', ic: 'poids', pas: 0.1, max: 250 },
  { k: 'sleep', t: 'Sommeil', u: 'h', ic: 'lune', pas: 0.5, max: 16 },
  { k: 'water', t: 'Eau', u: 'L', ic: 'eau', pas: 0.25, max: 10 },
  { k: 'calories', t: 'Calories', u: 'kcal', ic: 'feu', pas: 50, max: 10000 },
  { k: 'forme', t: 'Forme du jour', u: 'sur 5', ic: 'jauge', pas: 1, max: 5 },
];
const PHASES: [CyclePhase, string][] = [['menstruation', 'Menstruation'], ['follicular', 'Phase folliculaire'], ['ovulation', 'Ovulation'], ['luteal', 'Phase lutéale']];

/** Une pesée à plus de 2,8 kg de ses voisines ressemble à une faute de frappe. */
function louches(jours: { d: string; weight?: number | null }[]) {
  return jours.filter((j, i) => {
    const v = [...jours.slice(Math.max(0, i - 6), i), ...jours.slice(i + 1, i + 4)].flatMap(x => (x.weight != null ? [x.weight] : []));
    return j.weight != null && v.length > 2 && Math.abs(j.weight - moyenne(v)!) > 2.8;
  });
}

function Jour({ id, tete }: { id: string; tete: Tete }) {
  const r = useRegard();
  const { data: logs = {} } = useDailyLogs(id, 60);
  const { data: formes = [] } = useFormeParJour(id, 60);
  const patch = usePatchDailyLog(id);
  const [jour, setJour] = useState(AUJ());
  const [per, setPer] = useState<'14' | '30' | '60'>('30');
  const [vu, setVu] = useState<Cle | 'forme'>('weight');
  const [saisie, setSaisie] = useState<Cle | null>(null);
  const moi = r.isSelf;
  const auj = AUJ();

  const tous = Array.from({ length: 60 }, (_, i) => {
    const d = addDays(auj, i - 59);
    return { d, ...(logs[d] as DailyLogEntry | undefined), forme: moyenne(formes.filter(f => f.date === d).map(f => f.form)) };
  });
  const J = tous.slice(-Number(per));
  const j = tous.find(x => x.d === jour)!;
  const m = MESURES.find(x => x.k === vu)!;
  const vals = J.map(x => x[vu] ?? null);
  const notes = vals.filter((x): x is number => x !== null);
  const poids = vu === 'weight';
  const manque = MESURES.filter(x => x.k !== 'forme' && j[x.k] == null).length;
  const bizarres = poids ? louches(tous).filter(x => x.d >= J[0].d) : [];
  // Proposé à tous : l'athlète déclare s'il le veut ; son staff ne lit que ce qui est déclaré.
  const cycle = moi || tous.some(x => x.cycle);
  const regles = poids && J.some(x => x.cycle === 'menstruation' && x.weight != null);
  const ecrire = (p: Partial<Record<Cle, number>> | { cycle: CyclePhase | null }) => patch.mutate({ date: jour, patch: p }, { onError: toastSaveError });
  const dit = (x: (typeof MESURES)[number]) => { const v = j[x.k]; return v == null ? null : `${nombre(v, 2)} ${x.u}`; };
  const s = MESURES.find(x => x.k === saisie);

  return (
    <>
      {tete(moi ? null : `Rempli par ${prenom(r.selected!)}`)}
      <div className="nj">
        <button type="button" className="i r" aria-label="Jour précédent" disabled={jour <= tous[0].d} onClick={() => setJour(addDays(jour, -1))}><Ic n="chev" tourne={90} /></button>
        <div><label className="jchoix"><b>{jour === auj ? `Aujourd'hui, ${court(jour)}` : maju(jourLong(jour))}</b><Ic n="chev" />
            <input type="date" aria-label="Choisir le jour" min={tous[0].d} max={auj} value={jour} onClick={e => { try { e.currentTarget.showPicker(); } catch { /* le navigateur ouvre le sien */ } }}
                   onChange={e => { const d = e.target.value; if (d >= tous[0].d && d <= auj) setJour(d); }} /></label>
          {jour !== auj && <button type="button" className="b p" style={{ margin: '4px auto' }} onClick={() => setJour(auj)}>Aujourd'hui</button>}
          <small>{manque ? `${manque} à remplir` : 'Tout est rempli'}</small></div>
        <button type="button" className="i r" aria-label="Jour suivant" disabled={jour >= auj} onClick={() => setJour(addDays(jour, 1))}><Ic n="chev" tourne={-90} /></button>
      </div>
      <div className="corps">
        <section className="card c8">
          <div className="met-ti"><Ic n={m.ic} /><h3>{m.t}</h3>
            {moi && m.k !== 'forme' && <button type="button" className={`b ${j[m.k] == null ? 'o' : ''}`} onClick={() => setSaisie(m.k as Cle)}>{j[m.k] == null ? 'Ajouter' : 'Modifier'}</button>}</div>
          <div><b className="big">{j[vu] == null ? '–' : nombre(j[vu]!, 2)}</b><span className="un">{m.u}</span></div>
          <div style={{ margin: '14px 0' }}>
            <Graphe nom={m.t} unite={m.u} w={820} h={250} valeurSeule barres={!poids} valeurs={vals} etiquettes={J.map(x => (x.d === auj ? 'Auj.' : court(x.d)))}
                    min={vu === 'forme' ? 0 : undefined} max={vu === 'forme' ? 5.2 : undefined}
                    couleur={(v, i) => (poids && bizarres.includes(J[i])) || (vu === 'forme' && v <= 2) ? 'var(--hot)' : poids && J[i].cycle === 'menstruation' ? 'var(--red)' : undefined} />
          </div>
          <div className="piedg">
            <Seg label="Période" valeur={per} choix={[['14', '14 j'], ['30', '30 j'], ['60', '60 j']]} onChoisir={setPer} />
            <div>
              {!notes.length ? <b>Rien de noté</b> : poids ? <b>{signe(notes.at(-1)! - notes[0])} kg</b> : <><b>{nombre(moyenne(notes)!)} {m.u}</b> en moyenne</>}
              <br /><span className="ter pt">{regles && <><span className="red">●</span> menstruation, </>}depuis le {court(J[0].d)}</span>
            </div>
          </div>
        </section>
        <div className="col c4">
          <section className="card" style={{ paddingTop: 6, paddingBottom: 6 }}>
            {MESURES.filter(x => x !== m).map(x => (
              <div className="met" key={x.k}><Ic n={x.ic} />
                <div><b>{x.t}</b><small><button type="button" onClick={() => setVu(x.k)}>Voir la courbe</button></small></div>
                {moi && x.k !== 'forme'
                  ? <button type="button" className={`b ${dit(x) ? '' : 'o'}`} aria-label={`${x.t} : ${dit(x) ?? 'ajouter'}`} onClick={() => setSaisie(x.k as Cle)}>{dit(x) ?? 'Ajouter'}</button>
                  : <b>{dit(x) ?? <span className="ter">–</span>}</b>}
              </div>
            ))}
          </section>
          {cycle && (
            <section className="card" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px 12px 20px' }}>
              <b style={{ marginRight: 'auto' }}>Cycle</b>
              <span className="mut">{PHASES.find(([k]) => k === j.cycle)?.[1] ?? 'Non déclaré'}</span>
              {moi && (
                <Menu align="end" entrees={[
                  ...PHASES.map(([k, t]): Entree => ({ t, on: j.cycle === k, f: () => ecrire({ cycle: k }) })),
                  !!j.cycle && { t: 'Ne rien déclarer', x: true, f: () => ecrire({ cycle: null }) },
                ]}><button type="button" className="b">Modifier</button></Menu>
              )}
            </section>
          )}
        </div>
        {bizarres.map(x => <div className="card nt c12" key={x.d}><div><b>{fr(x.weight!)} kg le {court(x.d)} ressemble à une faute de frappe</b><p>Les jours autour sont loin de ce poids.</p></div></div>)}
      </div>
      {s && (
        <Clavier titre={s.t} aide={jour === auj ? undefined : maju(jourLong(jour))} unite={s.u} pas={s.pas} valeur={j[s.k] == null ? '' : fr(j[s.k]!)} onFermer={() => setSaisie(null)}
                 onValider={v => {
                   const n = Number.parseFloat(v.replace(',', '.'));
                   if (Number.isFinite(n)) ecrire({ [s.k]: Math.max(0, Math.min(s.max, n)) });
                 }} />
      )}
    </>
  );
}

/* ── Poids par semaine ── */
function Poids({ id, tete, peutPoser }: { id: string; tete: Tete; peutPoser: boolean }) {
  const { data } = usePoidsSemaines(id);
  const poser = usePoserPoidsDepart(id);
  const confirmer = useConfirm();
  const [edite, setEdite] = useState(false);
  if (!data) return <>{tete(null)}</>;
  const { depart, cible, semaines } = data;
  const reste = semaines.map(s => s.resteKg).filter((x): x is number => x != null).at(-1);
  const S = semaines.slice(-20);
  const sous = reste != null && cible
    ? `${reste > 0 ? `Encore ${fr(reste)} kg à perdre` : reste < 0 ? `${fr(-reste)} kg de marge` : 'Pile au poids'}, pesée le ${court(cible.date)}`
    : 'Moyenne des pesées';
  return (
    <>
      {tete(sous)}
      <div className="corps">
        <section className="card c8"><Graphe nom="Moyenne" unite="kg" barres valeurSeule h={290} w={820} cible={cible?.kg} valeurs={S.map(s => s.moyenne)} etiquettes={S.map(s => court(s.du))} /></section>
        <Carte titre="Repères" c="c4">
          <div className="li">
            <span className="g1"><b>Départ</b><br /><small>{depart ? `Le ${court(depart.date)}` : "Le poids d'où l'on compte"}</small></span>
            {depart && <b>{fr(depart.kg)} kg</b>}
            {peutPoser && <button type="button" className={depart ? 'i' : 'b o'} aria-label={depart ? 'Modifier le départ' : undefined} onClick={() => setEdite(true)}>{depart ? <Ic n="pen" /> : 'Poser'}</button>}
          </div>
          <div className="li">
            <span className="g1"><b>Pesée visée</b><br /><small>{cible ? `${cible.competition}, ${cible.categorie}` : 'Elle vient de la catégorie choisie à la compétition'}</small></span>
            <b>{cible ? `${fr(cible.kg)} kg` : <span className="ter">–</span>}</b>
          </div>
        </Carte>
        {semaines.length > 0 && (
          <Carte tab><div className="def"><table className="t tw">
            <thead><tr><th>Semaine du</th><th className="n">Pesées</th><th className="n">Moyenne</th><th className="n">Depuis le départ</th></tr></thead>
            <tbody>{[...semaines].reverse().map(s => (
              <tr key={s.numero}><td><b>{court(s.du)}</b></td><td className="n mut">{s.jours}</td><td className="n"><b>{s.moyenne == null ? '–' : `${fr(s.moyenne)} kg`}</b></td>
                <td className="n mut">{s.ecartKg == null ? '–' : `${signe(s.ecartKg)} kg`}{s.ecartPct != null && <span className="ter"> ({signe(s.ecartPct)} %)</span>}</td></tr>
            ))}</tbody>
          </table></div></Carte>
        )}
      </div>
      {edite && <Depart id={id} depart={depart} onFermer={() => setEdite(false)}
        onPoser={d => { poser.mutate(d, { onError: toastSaveError }); setEdite(false); }}
        onEffacer={async () => {
          if (await confirmer({ title: 'Effacer le départ ?', description: "L'écart depuis le départ ne s'affichera plus. Les pesées restent.", confirmLabel: 'Effacer', tone: 'destructive' })) { poser.mutate(null, { onError: toastSaveError }); setEdite(false); }
        }} />}
    </>
  );
}

function Depart({ id, depart, onFermer, onPoser, onEffacer }: {
  id: string; depart: { kg: number; date: string } | null; onFermer: () => void; onPoser: (d: { kg: number; date: string }) => void; onEffacer: () => void;
}) {
  const [date, setDate] = useState(depart?.date ?? AUJ());
  const [ecrit, setEcrit] = useState<string | null>(null);
  const { data: pesee } = usePeseeDuJour(id, date);
  const kg = ecrit ?? (depart && date === depart.date ? fr(depart.kg) : pesee != null ? fr(pesee) : '');
  const n = Number.parseFloat(kg.replace(',', '.'));
  const ok = n > 0 && n <= 400 && !!date && date <= AUJ();
  return (
    <Fenetre ouverte onFermer={onFermer} titre="Poids de départ" aide="La pesée du jour choisi est reprise.">
      <form onSubmit={e => { e.preventDefault(); if (ok) onPoser({ kg: n, date }); }}>
        <div className="dx">
          <label>Le<input type="date" max={AUJ()} value={date} onChange={e => { setDate(e.target.value); setEcrit(null); }} /></label>
          <label>Poids, kg<input autoFocus inputMode="decimal" value={kg} onChange={e => setEcrit(e.target.value)} /></label>
        </div>
        <div className="f">
          {depart && <button type="button" className="b g x" style={{ marginRight: 'auto' }} onClick={onEffacer}>Effacer</button>}
          <button type="button" className="b" onClick={onFermer}>Annuler</button>
          <button className="b o" disabled={!ok}>Enregistrer</button>
        </div>
      </form>
    </Fenetre>
  );
}

/* ── Un mouvement, semaine par semaine ── */
type Duree = '16' | '52' | 'tout';
interface PropsMvt { id: string; tete: Tete; mvt?: string; setMvt: (m: string) => void; duree: Duree; setDuree: (d: Duree) => void }

function useMouvement({ id, mvt, setMvt, duree, setDuree }: PropsMvt) {
  const { data, isLoading } = useTracking(id, mvt);
  const nom = mvt ?? data?.exercise ?? '';
  const weeks = data?.weeks ?? [];
  const W = duree === 'tout' ? weeks : weeks.slice(-Number(duree));
  const outils = data?.exercises.length ? (
    <>
      <select className="in choix" aria-label="Mouvement" value={nom} onChange={e => setMvt(e.target.value)}>
        {data.exercises.map(e => <option key={e.name} value={e.name}>{nomEx(e.name)}</option>)}
      </select>
      {weeks.length > 16 && <Seg label="Période" valeur={duree} choix={[['16', '16 sem.'], ['52', '1 an'], ['tout', 'Tout']]} onChoisir={setDuree} />}
    </>
  ) : undefined;
  return { data, isLoading, W, outils, L: W.map(w => court(w.week)) };
}
const rien = <Vide ic="act" titre="Rien à montrer encore">Les courbes se remplissent dès qu'une séance est notée.</Vide>;

function Charge(p: PropsMvt) {
  const { data, isLoading, W, outils, L } = useMouvement(p);
  const [tout, setTout] = useState(false);
  if (!W.length) return <>{p.tete(null, outils)}{!isLoading && rien}</>;
  const kg = W.map(w => w.chargeMaxKg);
  const c = kg.filter((x): x is number => x != null);
  const ecart = moyenne(W.map(w => (w.feltRpe != null && w.aimedRpe != null ? w.feltRpe - w.aimedRpe : null)));
  const vise = moyenne(W.map(w => w.aimedRpe));
  const dur = (w: TrackingWeek) => w.feltRpe != null && w.aimedRpe != null && w.feltRpe > w.aimedRpe + 0.05;
  const B = data!.rpeBlocks.filter(b => b.rated > 0).slice(-6).reverse();
  return (
    <>
      {p.tete(null, outils)}
      <div className="corps">
        <Carte titre="Charge la plus lourde de la semaine" droite={c.length > 1 && <span className="mut">{signe(c.at(-1)! - c[0])} kg en {plur(W.length, 'semaine')}</span>}>
          <Graphe nom="Charge" unite="kg" barres valeurSeule w={1100} h={230} valeurs={kg} etiquettes={L} />
        </Carte>
        <Carte titre="RPE ressenti" droite={ecart != null && <span className="mut">{ecart > 0.3 ? 'Plus dur que prévu' : ecart < -0.3 ? 'De la marge' : 'Bien calibré'}, écart moyen {signe(ecart) || '0'}</span>}>
          <Graphe nom="Ressenti" cible={vise == null ? null : Math.round(vise * 2) / 2} w={1100} h={200} valeurs={W.map(w => w.feltRpe)} etiquettes={L} couleur={(_, i) => (dur(W[i]) ? 'var(--hot)' : undefined)} />
        </Carte>
        <Carte titre="Semaine par semaine" tab><div className="def"><table className="t tw">
          <thead><tr><th>Semaine du</th><th className="n">Séries</th><th className="n">Charge</th><th className="n">RPE</th><th className="n">Soulevé</th></tr></thead>
          <tbody>{[...W].reverse().map(w => (
            <tr key={w.week}><td><b>{court(w.week)}</b></td><td className="n mut">{w.topSetFormat ?? '–'}</td><td className="n"><b>{w.chargeMaxKg == null ? '–' : `${fr(w.chargeMaxKg)} kg`}</b>{w.fails > 0 && <span className="red"> {plur(w.fails, 'ratée')}</span>}</td>
              <td className={`n ${dur(w) ? 'hot' : ''}`}>{w.feltRpe == null ? '–' : fr(Math.round(w.feltRpe * 10) / 10)}</td><td className="n mut">{w.tonnageTotalKg == null ? '–' : `${milliers(w.tonnageTotalKg)} kg`}</td></tr>
          ))}</tbody>
        </table></div></Carte>
        {B.length > 0 && (
          <Carte titre="RPE bloc par bloc" tab><div className="def"><table className="t tw">
            <thead><tr><th>Bloc</th><th className="n">Visé</th><th className="n">Ressenti</th><th className="n">Écart</th></tr></thead>
            <tbody>{B.map(b => (
              <tr key={`${b.macroNumber}-${b.blockNumber}`}><td><b>Macro {b.macroNumber}, bloc {b.blockNumber}</b> <span className="ter">{b.from && `${court(b.from)} au ${court(b.to)}`}</span></td>
                <td className="n mut">{b.aimedRpe == null ? '–' : nombre(b.aimedRpe)}</td><td className="n"><b>{b.feltRpe == null ? '–' : nombre(b.feltRpe)}</b></td><td className={`n ${(b.gap ?? 0) > 0.3 ? 'hot' : 'mut'}`}>{b.gap == null ? '–' : signe(b.gap) || '0'}</td></tr>
            ))}</tbody>
          </table></div></Carte>
        )}
        <div className="c12"><button type="button" className="b" aria-expanded={tout} onClick={() => setTout(!tout)}>{tout ? 'Fermer la comparaison' : 'Comparer les variantes'}</button></div>
        {tout && <div className="c12 repris"><TrackingChart athleteId={p.id} /></div>}
      </div>
    </>
  );
}

const RAISONS: Record<NonNullable<TrackingWeek['e1Raison']>, string> = {
  variantes: 'pas de série de compétition', sans_rpe: 'séries sans RPE', reps: 'trop de répétitions', sans_pesee: 'pas de pesée', sans_charge: 'pas de charge',
};

function Progression(p: PropsMvt) {
  const { data, isLoading, W, outils, L } = useMouvement(p);
  if (!W.length) return <>{p.tete(null, outils)}{!isLoading && rien}</>;
  const lest = data!.auPoidsDuCorps ? ', en lest' : '';
  const e1 = W.map(w => w.e1Kg);
  const haut = reperes(e1).meilleur;
  const fin = W.at(-1)!;
  const K = (titre: string, valeurs: (number | null)[], unite: string, d: number, barres?: boolean) => {
    const c = debutEtFin(valeurs);
    return (
      <Carte titre={titre} c="c6">
        <b className="big">{c ? nombre(c.fin, d) : '–'}</b><span className="un">{unite}</span>{' '}
        {c && c.n > 0 && <span className="mut">en moyenne, {Math.round((c.fin - c.debut) * 10 ** d) === 0 ? 'stable' : `${signe(c.fin - c.debut, d)}${unite === 'kg' ? ' kg' : ''}`} depuis le début</span>}
        <div style={{ marginTop: 10 }}><Graphe nom={titre} unite={unite} barres={barres} w={560} h={190} valeurs={valeurs} etiquettes={L} /></div>
      </Carte>
    );
  };
  const R = data!.refaits;
  return (
    <>
      {p.tete(plur(W.length, 'semaine'), outils)}
      <div className="corps">
        <Carte titre={`Max estimé${lest}`} c="c6">
          <b className="big">{haut == null ? '–' : nombre(e1[haut]!)}</b><span className="un">kg</span>{' '}
          <span className="mut">{haut == null ? (fin.e1Raison ? maju(RAISONS[fin.e1Raison]) : "Pas d'estimation") : `Au plus haut le ${court(W[haut].week)}`}{haut != null && fin.e1Kg == null && fin.e1Raison && <span className="hot">, {RAISONS[fin.e1Raison]} depuis</span>}</span>
          <div style={{ marginTop: 10 }}><Graphe nom="Max estimé" unite="kg" w={560} h={190} valeurs={e1} etiquettes={L} /></div>
        </Carte>
        {K('Kilos soulevés par semaine', W.map(w => w.tonnageTotalKg), 'kg', 0, true)}
        {K('Séries lourdes par semaine', W.map(w => w.lourdes), 'séries à RPE 8 et plus', 1, true)}
        {K('RPE moyen', W.map(w => w.feltRpe), '', 1)}
        {K('Répétitions par semaine', W.map(w => w.repsTotal), 'reps', 0, true)}
        {K('Intensité', W.map(w => w.intensite), '% du max estimé', 0)}
        {R.length > 0 && (
          <Carte titre="Même charge, même format" tab droite={<span className="mut">Le RPE baisse quand ça progresse</span>}><div className="def"><table className="t tw">
            <thead><tr><th>Travail</th><th>Première fois</th><th>Dernière fois</th><th className="n">RPE</th></tr></thead>
            <tbody>{R.map((x, i) => {
              const a = x.points[0], b = x.points.at(-1)!;
              const forme = x.competition ? 'Compétition' : [...x.variant.map(nomEx), x.tempo && `Tempo ${x.tempo}`, x.format].filter(Boolean).join(', ');
              return <tr key={i}><td><b>{fr(x.sets)} × {fr(x.reps)} × {fr(x.lestKg)} kg</b> <span className="ter">{forme}</span></td><td className="mut">RPE {nombre(a.rpe)}, {court(a.date)}</td><td>RPE {nombre(b.rpe)}, {court(b.date)}</td>
                <td className={`n ${x.delta < 0 ? 'ac' : x.delta > 0 ? 'hot' : 'mut'}`}><b>{signe(x.delta) || '='}</b></td></tr>;
            })}</tbody>
          </table></div></Carte>
        )}
      </div>
    </>
  );
}

/* ── Bloc en tableau ── */
function Bloc({ tete }: { tete: Tete }) {
  const r = useRegard();
  const programme = r.selected!.programId;
  const { data: macros = [], isLoading, isError } = useTraining(programme);
  const courant = useProgramSelection(programme, macros);
  const [choisi, setChoisi] = useState<string | null>(null);
  const nomM = (m: { name?: string | null; macroNumber: number }) => m.name || `Macro ${m.macroNumber}`;
  const nomB = (b: { name?: string | null; blockNumber: number }) => b.name || `Bloc ${b.blockNumber}`;
  const bloc = macros.flatMap(m => m.blocks).find(b => b.id === choisi) ?? courant.block;
  const changer = macros.some(m => m.blocks.length) && (
    <Menu align="end" entrees={macros.flatMap((m): Entree[] => [{ h: nomM(m) }, ...m.blocks.map((b): Entree => ({ t: nomB(b), on: b.id === bloc?.id, f: () => setChoisi(b.id) }))])}><button type="button" className="b">Changer de bloc<Ic n="chev" /></button></Menu>
  );
  return (
    <>
      {tete(bloc && nomB(bloc), changer)}
      {isError ? <Vide ic="act" titre="Le programme ne s'est pas chargé">Recharge la page pour réessayer.</Vide>
        : bloc?.weeks?.length ? <section className="card"><div className="repris"><BlocTableau bloc={bloc} semaineCourante={bloc.id === courant.block?.id ? courant.week?.weekNumber : undefined} /></div></section>
        : !isLoading && <Vide ic="cal" titre="Ce bloc est vide">Le tableau se remplit dès la première semaine.</Vide>}
    </>
  );
}

/* ── Séries par semaine ── */
function Series({ id, tete }: { id: string; tete: Tete }) {
  const { data, isLoading } = useTracking(id, undefined);
  const large = useLarge();
  const S = data?.setsByMovement ?? [];
  const W = [...new Set(S.map(s => s.week))].sort().slice(-6);
  // Au téléphone la table défile : la semaine qu'on vient voir passe devant.
  if (!large) W.reverse();
  const M = orderedPrincipaux([...new Set(S.filter(s => W.includes(s.week)).map(s => s.movement))]);
  if (!W.length) return <>{tete(null)}{!isLoading && rien}</>;
  const de = new Map(S.map(s => [`${s.week}|${s.movement}`, s]));
  const max = Math.max(1, ...S.filter(s => W.includes(s.week)).map(s => Math.max(s.setsDone, s.setsPlanned)));
  const enCours = W.findIndex(w => w <= AUJ() && addDays(w, 6) >= AUJ());
  return (
    <>
      {tete('Séries faites, sur les prévues quand il en manque')}
      <Carte tab><div className="def"><table className="t tw">
        <thead><tr><th>Mouvement</th>{W.map((w, i) => <th key={w}><span className={i === enCours ? 'ac' : ''}>{i === enCours ? 'Cette semaine' : court(w)}</span></th>)}</tr></thead>
        <tbody>{M.map(m => (
          <tr key={m}><td><b>{nomEx(m)}</b></td>{W.map((w, i) => {
            const s = de.get(`${w}|${m}`);
            const n = s?.setsDone ?? 0, prevu = s?.setsPlanned ?? 0;
            return <td key={w} title={`${nomEx(m)}, semaine du ${court(w)}\n${plur(n, 'série')} sur ${Math.max(n, prevu)}`}><div className="serie">
              <b>{!n && !prevu ? <i className="ter">–</i> : <>{n}{prevu > n && <span>/{prevu}</span>}</>}</b>
              <span className="pr"><i style={{ width: `${(n / max) * 100}%`, background: i === enCours ? undefined : 'var(--grey)' }} /></span></div></td>;
          })}</tr>
        ))}</tbody>
      </table></div></Carte>
    </>
  );
}

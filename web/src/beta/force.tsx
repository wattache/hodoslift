import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Popover from '@radix-ui/react-popover';

import './force.css';
import type { Goal, OneRepMax, Palmares, RecordDeForce } from '@/api/types';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { MOVEMENT_TO_ORM, PRINCIPAL_MOVEMENTS, type PrincipalMovement } from '@/lib/constants';
import { todayIso } from '@/lib/dates';
import { ecartDeLObjectif } from '@/lib/ecart-objectif';
import { fusionDesRecords, REPS, type MergedPR } from '@/lib/fusion-des-records';
import { formatRis } from '@/lib/ris-score';
import type { computeCompetitionPRs } from '@/lib/selectors';
import { useLocalStorageState } from '@/lib/storage';
import { cleDeSelection, PCTS, round05, selectionValide, totauxNommes, TOUS } from '@/lib/totaux-de-force';
import { Carte, Champ, Fenetre, Menu, plur, Zone } from './briques';
import { court, long } from './dates';
import { Ic } from './icones';
import { fr, kg, nomEx } from './seance';

type Manuels = Record<string, Record<number, number>>;
type RecordsDeCompet = ReturnType<typeof computeCompetitionPRs>;

const enumere = (M: readonly string[]) => M.map(nomEx).join(', ').replace(/, ([^,]*)$/, ' et $1');
const lu = (v: string) => parseFloat(v.replace(',', '.'));

/* ── Records personnels ── */

/** D'où vient un record : la compétition, l'entraînement ou la saisie du coach. */
function Provenance({ m, r, pr }: { m: string; r: number; pr: MergedPR }) {
  const lignes = pr.source === 'competition' ? [pr.compName, long(pr.date)]
    : pr.source === 'manual' ? ['Saisi par le coach']
    : [[pr.format && nomEx(pr.format), pr.sets && `${pr.sets} × ${pr.reps}`].filter(Boolean).join(' '),
      pr.rpe && (pr.rpe === 'FAIL' ? 'Ressenti : raté' : `RPE ${pr.rpe.replace('.', ',')}`),
      pr.variant && nomEx(pr.variant), pr.tempo && `Tempo ${pr.tempo}`, long(pr.date), pr.location];
  return (
    <div className="prov">
      <b>{nomEx(m)}, {plur(r, 'rep')} à {fr(pr.weight)} kg</b>
      {lignes.filter(Boolean).map((l, i) => <p key={i}>{l}</p>)}
    </div>
  );
}

/** La même provenance en une ligne : « Fait le 31 juil., RPE 9,5 ». */
function origine(pr: MergedPR): string {
  if (pr.source === 'manual') return 'Saisi par le coach';
  const jour = pr.date && (pr.date.slice(0, 4) === todayIso().slice(0, 4) ? court(pr.date) : long(pr.date));
  if (pr.source === 'competition') return [pr.compName, jour].filter(Boolean).join(', ');
  return [jour ? `Fait le ${jour}` : "Fait à l'entraînement", pr.rpe && (pr.rpe === 'FAIL' ? 'raté' : `RPE ${pr.rpe.replace('.', ',')}`)].filter(Boolean).join(', ');
}

export function RecordsPersonnels({ records, manuels, compet, onPoser }: {
  records: RecordDeForce[]; manuels: Manuels; compet: RecordsDeCompet; onPoser?: (m: string, reps: number, kilos: number) => void;
}) {
  const [modif, setModif] = useState(false);
  const record = useMemo(() => fusionDesRecords(records, compet, manuels), [records, compet, manuels]);
  const M = PRINCIPAL_MOVEMENTS.filter(m => modif || REPS.some(r => record(m, r)));
  const colonnes = modif ? REPS : REPS.filter(r => r === 1 || M.some(m => record(m, r)));
  const vides = PRINCIPAL_MOVEMENTS.filter(m => !M.includes(m));
  return (
    <Carte titre="Records personnels" tab droite={onPoser && <button type="button" className="b p" onClick={() => setModif(x => !x)}>{modif ? 'Terminé' : 'Modifier'}</button>}>
      {M.length > 0 && (
        <div className="def"><table className="t frc"><thead><tr><th>Mouvement</th>{colonnes.map(r => <th key={r} className="n">{plur(r, 'rep')}</th>)}</tr></thead>
          <tbody>{M.map(m => (
            <tr key={m}><td><b>{nomEx(m)}</b></td>
              {colonnes.map(r => {
                const pr = record(m, r);
                const saisi = manuels[m]?.[r];
                return (
                  <td key={r} className="n">{modif
                    ? <Champ className="in p" label={`${nomEx(m)}, ${plur(r, 'rep')}, kg`} inputMode="decimal" placeholder="–" valeur={saisi ? fr(saisi) : ''}
                             onValider={v => { const n = v ? lu(v) : 0; if (n >= 0 && (n || saisi)) onPoser?.(m, r, n); }} />
                    : !pr ? <span className="ter">–</span> : (
                      <Popover.Root>
                        <Popover.Trigger asChild><button type="button" className="rec" aria-label={`${nomEx(m)}, ${plur(r, 'rep')} à ${fr(pr.weight)} kg`}>{pr.source === 'competition' && <Ic n="cup" />}{fr(pr.weight)}</button></Popover.Trigger>
                        <Popover.Portal><Popover.Content className="pop" align="end" sideOffset={6} collisionPadding={10}><Provenance m={m} r={r} pr={pr} /></Popover.Content></Popover.Portal>
                      </Popover.Root>
                    )}</td>
                );
              })}</tr>
          ))}</tbody></table></div>
      )}
      <p className="mut">{modif ? "Ce que l'app ne connaît pas, en kg. La charge la plus lourde est gardée."
        : <>{M.length > 0 && 'En kg. Touche une charge pour savoir quand et comment.'}{vides.length > 0 && ` Aucun record en ${enumere(vides)}.`}</>}</p>
    </Carte>
  );
}

/* ── Charges en % du max ── */

export function ChargesEnPourcent({ max, saisi, athleteId, onPoser }: {
  /** Le max retenu : le plus lourd de la saisie et du meilleur single. */
  max: OneRepMax; saisi: OneRepMax; athleteId: string; onPoser?: (k: keyof OneRepMax, kilos: number) => void;
}) {
  const [modif, setModif] = useState(false);
  const [retenus, setRetenus] = useLocalStorageState<PrincipalMovement[]>(cleDeSelection(athleteId), TOUS, selectionValide);
  const de = (m: PrincipalMovement) => max[MOVEMENT_TO_ORM[m]] ?? 0;
  const M = PRINCIPAL_MOVEMENTS.filter(m => modif || de(m));
  const vides = PRINCIPAL_MOVEMENTS.filter(m => !de(m));
  const pcts = PCTS.filter(p => p !== 100);
  const totaux = totauxNommes(max);
  const complets = totaux.filter(t => !t.manquants.length);
  const nomDuTotal = (cle: string) => (cle === 'SBD' ? 'SBD' : `Street, avec ${nomEx(cle).toLowerCase()}`);
  const comptes = retenus.filter(de);
  const basculer = (m: PrincipalMovement) => setRetenus(L => {
    const n = L.includes(m) ? L.filter(x => x !== m) : PRINCIPAL_MOVEMENTS.filter(x => x === m || L.includes(x));
    // Tout décocher ne veut rien dire : le dernier mouvement reste.
    return n.length ? n : L;
  });
  return (
    <Carte titre="Charges en % du max" tab droite={onPoser && <button type="button" className="b p" onClick={() => setModif(x => !x)}>{modif ? 'Terminé' : 'Modifier'}</button>}>
      {M.length > 0 && (
        <div className="def"><table className="t frc"><thead><tr><th>Mouvement</th><th className="n">1 rep max</th>{pcts.map(p => <th key={p} className="n">{p} %</th>)}</tr></thead>
          <tbody>{M.map(m => {
            const v = de(m);
            const k = MOVEMENT_TO_ORM[m];
            return (
              <tr key={m}><td><b>{nomEx(m)}</b></td>
                <td className="n">{modif
                  ? <Champ className="in p" label={`1 rep max, ${nomEx(m)}, kg`} inputMode="decimal" placeholder="–" valeur={saisi[k] ? fr(saisi[k]!) : ''} onValider={t => { const n = t ? lu(t) : 0; if (n >= 0) onPoser?.(k, n); }} />
                  : <b className="ac">{fr(v)}</b>}</td>
                {pcts.map(p => <td key={p} className="n mut">{v ? fr(round05((v * p) / 100)) : <span className="ter">–</span>}</td>)}</tr>
            );
          })}</tbody></table></div>
      )}
      <p className="mut">{modif ? 'En kg. Un single plus lourd, fait en compétition ou à l’entraînement, remplace ta saisie.'
        : <>{M.length > 0 && 'En kg.'}{vides.length > 0 && ` Il manque le max en ${enumere(vides)}.`}</>}</p>
      {!modif && M.length > 0 && (
        <div className="stt tot">
          {complets.map(t => <div key={t.cle}><small>{nomDuTotal(t.cle)}</small><b className="moy">{fr(t.valeur)}</b><span className="un">kg</span>{t.officiel && <span className="tag or" title="Le plus grand des deux totaux de street">Officiel</span>}</div>)}
          <div><small>Total au choix</small><b className="moy">{fr(comptes.reduce((s, m) => s + de(m), 0))}</b><span className="un">kg</span><br />
            <Menu entrees={PRINCIPAL_MOVEMENTS.map(m => ({ t: de(m) ? `${nomEx(m)}, ${fr(de(m))} kg` : `${nomEx(m)}, pas de max`, on: retenus.includes(m), off: !de(m), garde: true, f: () => basculer(m) }))}>
              <button type="button" className="fil" style={{ marginLeft: -10 }}>{comptes.length > 3 ? `${comptes.length} mouvements` : comptes.map(nomEx).join(' + ') || 'Choisir'}<Ic n="chev" /></button></Menu></div>
        </div>
      )}
    </Carte>
  );
}

/* ── Objectifs de la saison ── */

const serieDuBut = (g: Goal) => { const n = parseInt(g.sets, 10); return n > 1 ? `${n} × ${g.reps || '1'}` : plur(lu(g.reps || '1') || 1, 'rep'); };
const phraseDuBut = (g: Goal) => {
  const s = parseInt(g.sets, 10);
  const reps = g.reps || '1';
  const n = lu(g.weight);
  return `${s > 1 ? `${s} × ` : ''}${reps} rep${lu(reps) > 1 ? 's' : ''}${g.weight ? ` à ${Number.isFinite(n) ? `${kg(g.weight)} kg` : g.weight}` : ''}`;
};

export function ObjectifsDeLaSaison({ buts, mouvements, records, manuels, compet, onRemplacer, occupe }: {
  buts: Goal[]; mouvements: string[]; records: RecordDeForce[]; manuels: Manuels; compet: RecordsDeCompet;
  /** Écrit la liste entière. Absent : lecture seule. */
  onRemplacer?: (L: Goal[]) => void; occupe?: boolean;
}) {
  const confirmer = useConfirm();
  const [L, setL] = useState(buts);
  useEffect(() => { setL(buts); }, [buts]);
  const [ouvert, setOuvert] = useState<{ g: Goal; neuf: boolean } | null>(null);
  const [voirFaits, setVoirFaits] = useState(false);
  const poser = (n: Goal[]) => { setL(n); onRemplacer?.(n); };
  const ecartDe = (g: Goal) => ecartDeLObjectif(g, records, manuels, compet);
  const record = useMemo(() => fusionDesRecords(records, compet, manuels), [records, compet, manuels]);
  const proximite = (g: Goal) => { const e = ecartDe(g); return e.etat === 'mesure' ? e.restant : Number.POSITIVE_INFINITY; };
  const enCours = L.filter(g => !g.achievedAt).sort((a, b) => (proximite(a) === proximite(b) ? 0 : proximite(a) - proximite(b)));
  const faits = L.filter(g => g.achievedAt).sort((a, b) => b.achievedAt!.localeCompare(a.achievedAt!));
  const basculer = (g: Goal) => poser(L.map(x => (x.id === g.id ? { ...x, achievedAt: x.achievedAt ? undefined : todayIso() } : x)));
  const tuile = (g: Goal) => {
    const e = ecartDe(g);
    const cible = lu(g.weight);
    const la = e.etat === 'mesure' ? e.actuel : null;
    const tenu = !!g.achievedAt || (e.etat === 'mesure' && e.restant <= 0);
    const part = g.achievedAt ? 1 : la !== null && cible > 0 ? Math.max(0, Math.min(1, la / cible)) : 0;
    const pr = la !== null ? record(g.exercise.trim().toUpperCase() as PrincipalMovement, lu(g.reps) || 1) : null;
    const contenu = (
      <>
        <span className="ha"><b>{nomEx(g.exercise)}</b><span className="ter">{serieDuBut(g)}</span></span>
        <span className="ha">{la !== null ? <span><b className="moy">{fr(la)}</b><span className="un">kg</span></span> : <span className="ter sans">Pas encore de record</span>}
          <span className={tenu ? 'ac' : 'mut'}>Objectif {Number.isFinite(cible) ? fr(cible) : g.weight || '–'}{tenu && ' atteint'}</span></span>
        <span className="jauge" aria-hidden><i style={{ width: `${part * 100}%` }} /></span>
        {pr && <span className="mut pt src">{origine(pr)}</span>}
        <span className="ter pt">{g.achievedAt ? `Atteint le ${court(g.achievedAt)}` : g.createdAt ? `Posé le ${court(g.createdAt)}` : ''}</span>
        {g.motivation && <span className="mot">« {g.motivation} »</span>}
      </>
    );
    return (
      <div key={g.id} className="but">
        {onRemplacer ? <button type="button" aria-label={`Modifier l'objectif ${nomEx(g.exercise)}, ${phraseDuBut(g)}`} onClick={() => setOuvert({ g, neuf: false })}>{contenu}</button> : <div>{contenu}</div>}
        {onRemplacer && !g.achievedAt && tenu && <button type="button" className="b p" disabled={occupe} onClick={() => basculer(g)}><Ic n="ok" />Marquer atteint</button>}
      </div>
    );
  };
  return (
    <Carte titre="Objectifs de la saison" c="c12" droite={<>
      {faits.length > 0 && <button type="button" className="b g" aria-expanded={voirFaits} onClick={() => setVoirFaits(x => !x)}>{plur(faits.length, 'atteint')}<Ic n="chev" tourne={voirFaits ? 180 : 0} /></button>}
      {onRemplacer && mouvements.length > 0 && (
        <button type="button" className="b p" onClick={() => setOuvert({ neuf: true, g: { id: `g${Date.now()}`, exercise: mouvements[0], sets: '1', reps: '1', weight: '', motivation: '', createdAt: todayIso() } })}><Ic n="plus" />Objectif</button>)}</>}>
      {enCours.length > 0 ? <div className="buts">{enCours.map(tuile)}</div>
        : <p className="mut">{faits.length ? 'Tous atteints.' : onRemplacer ? 'Aucun objectif. Choisis un mouvement, une charge et une raison : ta progression s’affiche ici.' : 'Aucun objectif.'}</p>}
      {voirFaits && faits.length > 0 && <div className="buts faits">{faits.map(tuile)}</div>}
      {ouvert && <FenetreDeBut depart={ouvert.g} neuf={ouvert.neuf} onBasculer={() => { basculer(ouvert.g); setOuvert(null); }} occupe={occupe} mouvements={mouvements} onFermer={() => setOuvert(null)}
        onValider={g => { poser(ouvert.neuf ? [...L, g] : L.map(x => (x.id === g.id ? g : x))); setOuvert(null); }}
        onSupprimer={async () => {
          if (await confirmer({ title: `Supprimer l'objectif ${nomEx(ouvert.g.exercise)} ?`, description: phraseDuBut(ouvert.g), confirmLabel: 'Supprimer', tone: 'destructive' })) { poser(L.filter(x => x.id !== ouvert.g.id)); setOuvert(null); }
        }} />}
    </Carte>
  );
}

function FenetreDeBut({ depart, neuf, occupe, mouvements, onFermer, onValider, onSupprimer, onBasculer }: {
  onBasculer: () => void;
  depart: Goal; neuf: boolean; occupe?: boolean; mouvements: string[]; onFermer: () => void; onValider: (g: Goal) => void; onSupprimer: () => void;
}) {
  const [g, setG] = useState(depart);
  const champ = (k: 'sets' | 'reps' | 'weight', t: string) => (
    <label>{t}<input className="in" inputMode={k === 'weight' ? 'decimal' : 'numeric'} value={k === 'weight' ? kg(g.weight) : g[k]} onChange={e => setG({ ...g, [k]: e.target.value })} /></label>);
  return (
    <Fenetre ouverte onFermer={onFermer} titre={neuf ? 'Nouvel objectif' : "Modifier l'objectif"}>
      <form onSubmit={e => { e.preventDefault(); onValider({ ...g, weight: g.weight.trim().replace(',', '.') }); }}>
        {/* La valeur en place reste proposée, même sortie de la bibliothèque : sinon le premier changement la réécrirait. */}
        <label>Mouvement<select className="in" value={g.exercise} onChange={e => setG({ ...g, exercise: e.target.value })}>
          {[...new Set([g.exercise, ...mouvements])].map(m => <option key={m} value={m}>{nomEx(m)}</option>)}</select></label>
        <div className="fl2 trois">{champ('sets', 'Séries')}{champ('reps', 'Reps')}{champ('weight', 'Kg')}</div>
        <label>Pourquoi<Zone label="Pourquoi" placeholder="Ce que cet objectif représente" valeur={g.motivation} onValider={v => setG(x => ({ ...x, motivation: v }))} /></label>
 {!neuf && <button type="button" className="b" style={{ marginTop: 14 }} disabled={occupe} aria-pressed={!!g.achievedAt} onClick={onBasculer}>{g.achievedAt ? 'Remettre en cours' : <><Ic n="ok" />Marquer atteint</>}</button>}
        <div className="f">{!neuf && <button type="button" className="b x" style={{ marginRight: 'auto' }} onClick={onSupprimer}>Supprimer</button>}
          <button type="button" className="b" onClick={onFermer}>Annuler</button><button className="b o" disabled={!g.weight.trim() || occupe}>Enregistrer</button></div>
      </form>
    </Fenetre>
  );
}

/* ── Compétitions passées ── */

const VISIBLES = 4;

export function CompetitionsPassees({ palmares }: { palmares: Palmares | undefined }) {
  const navigate = useNavigate();
  const [tout, setTout] = useState(false);
  const C = palmares?.competitions ?? [];
  return (
    <Carte titre="Compétitions passées" c="c12" droite={C.length > VISIBLES && <button type="button" className="b g" onClick={() => setTout(x => !x)}>{tout ? 'Réduire' : `Voir les ${C.length}`}</button>}>
      {!palmares ? <p className="mut">Chargement…</p> : !C.length ? <p className="mut">Aucune.</p> : (
        <div className="buts">{(tout ? C : C.slice(0, VISIBLES)).map(c => (
          <div key={c.id} className="but"><button type="button" onClick={() => void navigate(`/competitions/${c.id}`)}>
            <span className="ha"><b className="coupe">{c.nom}</b>{c.place != null && <span className={c.place === 1 ? 'ac' : 'ter'}>{c.place === 1 ? '1er' : `${c.place}e`} sur {c.classes}</span>}</span>
            <span className="ha"><span>{c.total ? <><b className="moy">{fr(c.total)}</b><span className="un">kg</span></> : <span className="mut">Pas de total</span>}</span>
              {c.ris != null && <span className="mut">RIS {formatRis(c.ris).replace('.', ',')}</span>}</span>
            <span className="ter pt">{long(c.date)}</span>
          </button></div>
        ))}</div>
      )}
    </Carte>
  );
}

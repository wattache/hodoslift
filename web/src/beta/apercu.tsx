import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import type { OneRepMax } from '@/api/types';
import { useArchiverAthlete, usePatchAthleteProfile } from '@/api/hooks/use-athletes';
import { useCompetitions } from '@/api/hooks/use-competitions';
import { useDouleurs } from '@/api/hooks/use-douleurs';
import { useFormeParJour } from '@/api/hooks/use-forme';
import { useGoals, useReplaceGoals } from '@/api/hooks/use-goals';
import { useLibrary } from '@/api/hooks/use-library';
import { usePalmares } from '@/api/hooks/use-palmares';
import { useDeletePr, useManualPrs, useUpsertPr } from '@/api/hooks/use-prs';
import { useRecords } from '@/api/hooks/use-records';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { athleteFullName, nextCompetitionOf } from '@/lib/athlete';
import { formatRis } from '@/lib/ris-score';
import { toastSaveError } from '@/lib/save-error';
import { computeCompetitionPRs } from '@/lib/selectors';
import { useTrainingEditor } from '@/lib/training-editor';
import { Carte, Menu, Vide } from './briques';
import { NATURES, useRegard } from './contexte';
import { dansNJours, nomComplet, prenom } from './coque';
import { Corps, force, vueDe } from './corps';
import { estAtteint, LectureObjectif } from './objectifs';
import { addDays, AUJ, court, jourCourt, maju } from './dates';
import { ChargesEnPourcent, CompetitionsPassees, ObjectifsDeLaSaison, RecordsPersonnels } from './force';
import { Graphe } from './graphe';
import { Ic } from './icones';
import { ecart, estFaite, fr, moyenne, nomEx, rpeDeLaLigne, series, tonnes, volumeFait, volumePrevu } from './seance';
import { rpeToNumber } from '@/lib/rpe';

const MAX: [keyof OneRepMax, string][] = [['muscleUp', 'Muscle up'], ['pullUp', 'Pull up'], ['dip', 'Dips'], ['squat', 'Squat']];

export function Apercu() {
  const r = useRegard();
  const a = r.selected!;
  const id = r.canView ? a.id : null;
  const athlete = r.mode === 'athlete';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const confirmer = useConfirm();

  const { data: comps = [] } = useCompetitions();
  const { data: palmares } = usePalmares(id);
  const { data: forme = [] } = useFormeParJour(id, 30);
  const { data: douleurs = [] } = useDouleurs(id);
  const { data: records = [] } = useRecords(id);
  const { data: buts = [] } = useGoals(id);
  const { data: prs = [] } = useManualPrs(id);
  const { data: biblio } = useLibrary();
  const remplacer = useReplaceGoals(id);
  const ecrirePr = useUpsertPr(id);
  const oterPr = useDeletePr(id);
  const fiche = usePatchAthleteProfile();
  const archiver = useArchiverAthlete();
  const editor = useTrainingEditor(r.canView ? a.programId : null, a.currentOneRM ?? {}, {
    ignorerLesMasquees: r.mode !== 'coach', duKine: r.mode === 'kine',
  });

  const c = nextCompetitionOf(comps, a);
  const mienDeCoach = Boolean(r.me?.isCoach && a.coachId === r.me.uid);
  const un = palmares?.unRm ?? {};
  const onError = (e: unknown) => { toastSaveError(e); };
  const manuels = useMemo(() => {
    const m: Record<string, Record<number, number>> = {};
    for (const p of prs) if (p.sets == null && !p.variant && !p.format) (m[p.movement] ??= {})[p.reps] = p.weight;
    return m;
  }, [prs]);
  const compet = useMemo(() => computeCompetitionPRs(comps, [a.linkedUserId, a.id], athleteFullName(a)), [comps, a]);
  const mouvements = useMemo(() => (biblio?.exercices ?? []).filter(e => e.competition).map(e => e.name), [biblio]);
  const poserPr = async (movement: string, reps: number, weight: number) => {
    if (weight > 0) { ecrirePr.mutate({ movement, reps, weight }, { onError }); return; }
    const p = prs.find(x => x.movement === movement && x.reps === reps && x.sets == null && !x.variant && !x.format);
    if (p && await confirmer({ title: `Supprimer le record ${nomEx(movement)}, ${reps} rep${reps > 1 ? 's' : ''} ?`, description: `Il vaut ${p.weight} kg.`, confirmLabel: 'Supprimer', tone: 'destructive' })) {
      oterPr.mutate(p.id, { onError });
    }
  };

  const mal = douleurs.filter(d => !d.fin && d.derniere && d.derniere.intensite > 0)
    .sort((x, y) => y.derniere!.date.localeCompare(x.derniere!.date))[0];

  return (
    <div className="corps">
      <div className="col c9 pl">
        <div className="corps eg">
          <section className="card c6">
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16 }}>
              <i className="av ac" style={{ width: 60, height: 60, fontSize: 24, fontStyle: 'normal' }}>{prenom(a).charAt(0)}</i>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 style={{ fontSize: 25, lineHeight: 1.15 }}>{nomComplet(a)}</h2>
                <p className="mut">{[a.weight && `${fr(a.weight)} kg`, a.height && `${a.height} cm`, a.age && `${a.age} ans`].filter(Boolean).join(', ') || 'Fiche à compléter'}</p>
              </div>
              {mienDeCoach && (
                <Menu align="end" entrees={[
                  { t: 'Ouvrir la fiche', ic: 'user', f: () => void navigate('/profil') },
                  { t: a.archiveLe ? 'Réactiver' : 'Archiver', ic: 'boite', f: () => archiver.mutate({ athleteId: a.id, archive: !a.archiveLe }, {
                    onSuccess: () => toast.success(a.archiveLe ? `${prenom(a)} est de retour dans ta liste` : `${prenom(a)} est archivé`), onError,
                  }) },
                ]}>
                  <button type="button" className="i" aria-label="Actions sur la fiche"><Ic n="dots" /></button>
                </Menu>
              )}
            </div>
            {c ? (
              <button type="button" className="compte" style={{ margin: 0, padding: '12px 16px' }} onClick={() => void navigate(`/competitions/${c.id}`)}>
                <span><b>{c.name}</b><small>{[maju(jourCourt(c.startDate)), c.location].filter(Boolean).join(', ')}</small></span>
                <b style={{ marginLeft: 'auto', fontSize: 19 }}>{dansNJours(c.startDate)}</b>
              </button>
            ) : <p className="mut" style={{ padding: '14px 0' }}>Aucune compétition prévue</p>}
          </section>
          <section className="card c6">
            <div style={{ display: 'flex', gap: 20 }}>
              <div style={{ flex: 1 }}><b>Meilleur total</b>
                <div style={{ marginTop: 8 }}><b className="big">{a.risTotal ? fr(a.risTotal) : '–'}</b><span className="un">kg</span></div>
                <p className="mut" style={{ marginTop: 10 }}>RIS {a.ris != null ? formatRis(a.ris).replace('.', ',') : '–'}</p>
              </div>
              <div style={{ flex: 1.1 }}>
                {MAX.map(([k, t]) => {
                  const v = un[k] ?? a.currentOneRM?.[k];
                  return <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}><span className="mut">{t}</span><b>{v ? `${fr(v)} kg` : '–'}</b></div>;
                })}
              </div>
            </div>
          </section>
        </div>
        <BlocEtSemaine editor={editor} athlete={athlete} mode={r.mode} />
      </div>

      <div className="col c3 dr">
        <Forme points={forme} />
        {mal && (
          <section className="card">
            <div className="ch" style={{ margin: 0 }}><h3>{mal.nom}</h3>
              <button type="button" className="i" aria-label="Ouvrir le suivi de la douleur" onClick={() => void navigate('/kine')}><Ic n="chev" tourne={-90} /></button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, justifyContent: 'center' }}>
              <Corps vue={vueDe(mal.zones)} mal={Object.fromEntries(mal.zones.map(z => [z, mal.derniere!.intensite]))} />
              <div><b className={`big n${force(mal.derniere!.intensite)}`}>{mal.derniere!.intensite}</b><span className="un">/ 10</span>
                <p>Notée {mal.logs} fois</p><p className="ter pt">La dernière le {court(mal.derniere!.date)}</p></div>
            </div>
          </section>
        )}
      </div>

      {r.canView && <ObjectifsDeLaSaison buts={buts} mouvements={mouvements} records={records} manuels={manuels} compet={compet}
        occupe={remplacer.isPending} onRemplacer={r.canEdit ? L => remplacer.mutate(L, { onError }) : undefined} />}
      <CompetitionsPassees palmares={palmares} />
      {r.canView && <RecordsPersonnels records={records} manuels={manuels} compet={compet} onPoser={r.canManage ? poserPr : undefined} />}
      <ChargesEnPourcent key={a.id} max={palmares?.unRm ?? a.currentOneRM ?? {}} saisi={a.currentOneRM ?? {}} athleteId={a.id}
        onPoser={r.canManage ? (k, v) => fiche.mutate({ athleteId: a.id, patch: { currentOneRM: { [k]: v } } },
          { onError, onSettled: () => void qc.invalidateQueries({ queryKey: ['palmares', a.id] }) }) : undefined} />
    </div>
  );
}

function BlocEtSemaine({ editor, athlete, mode }: { editor: ReturnType<typeof useTrainingEditor>; athlete: boolean; mode: ReturnType<typeof useRegard>['mode'] }) {
  const navigate = useNavigate();
  const { block, week, weekIndex } = editor.selection;
  const ouvrir = () => void navigate('/training');
  if (editor.loading) return <section className="card"><p className="ter">Chargement…</p></section>;
  if (!block || !week) {
    return (
      <Vide titre={athlete ? 'Aucune séance pour le moment' : "Rien d'écrit pour le moment"}
            action={athlete ? undefined : <button type="button" className="b o" onClick={ouvrir}>Ouvrir l'entraînement</button>}>
        {athlete ? 'Ton coach prépare ta première semaine.' : 'Crée un bloc, puis sa première semaine.'}
      </Vide>
    );
  }
  const natures: string[] = mode === 'athlete' ? ['training', 'warmup', 'rehab'] : NATURES[mode];
  const objectifs = block.objectives ?? [];
  const atteints = objectifs.filter(estAtteint).length;
  const actuelle = !!week.startDate && !!week.endDate && week.startDate <= AUJ() && AUJ() <= week.endDate;
  const seances = week.sessions ?? [];
  return (
    <>
      <section className="card">
        <div className="ch" style={{ marginBottom: 6 }}>
          <h3 style={{ fontSize: 16.5 }}>Objectifs du bloc <small className="ter">{block.name || `Bloc ${block.blockNumber}`}, semaine {weekIndex + 1} sur {block.weeks.length}</small></h3>
          {objectifs.length > 0 && <span className="mut">{atteints} sur {objectifs.length} atteint{atteints > 1 ? 's' : ''}</span>}
        </div>
        {objectifs.length === 0 ? <p className="mut">Aucun objectif sur ce bloc.</p> : (
          <div className="og" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(138px,1fr))', gap: '18px 16px' }}>
            {objectifs.map((o, i) => <div key={o.id || i}><b>{nomEx(o.exercise)}</b><LectureObjectif o={o} /></div>)}
          </div>
        )}
      </section>
      <Carte tab titre={actuelle ? 'Cette semaine' : `Semaine ${weekIndex + 1}${week.startDate ? `, du ${court(week.startDate)}` : ''}`}
             droite={<button type="button" className="b o" onClick={ouvrir}>{athlete ? "S'entraîner" : 'Ouvrir la semaine'}</button>}>
        {seances.length === 0 ? <p className="mut" style={{ padding: '0 20px 20px' }}>Aucune séance dans cette semaine.</p> : (
          <div className="def"><table className="t cl sm7">
            <thead><tr><th>Jour</th><th>Séries</th><th className="n">Soulevé</th><th className="n">RPE</th><th className="n">Forme</th><th /></tr></thead>
            <tbody>{seances.map((s, i) => {
              const l = s.exercises.filter(x => natures.includes(x.kind ?? 'training'));
              const faits = l.filter(estFaite).length;
              const m = moyenne(l.map(rpeDeLaLigne));
              const v = moyenne(l.map(x => rpeToNumber((x.aimedRPE ?? '').replace(',', '.'))));
              const vf = l.reduce((z, x) => z + volumeFait(x), 0);
              const vp = l.reduce((z, x) => z + volumePrevu(x), 0);
              const auj = s.sessionDate === AUJ();
              return (
                <tr key={s.id ?? i} className={auj ? 'on' : ''} style={{ height: 66 }} onClick={() => void navigate(`/training?session=${s.id ?? ''}`)}>
                  <td><b>{s.name || `Séance ${i + 1}`}</b><br />
                    <span className={`${auj ? 'ac' : 'ter'} pt`}>{auj ? "Aujourd'hui, " : ''}{faits ? `${faits} sur ${l.length} faits` : `${l.length} exercices`}</span></td>
                  <td><span className="pips" style={{ maxWidth: 330 }}>
                    {l.flatMap((x, xi) => series(x).slice(0, 6).map((sr, k) => {
                      const e = ecart(sr.rpe, x.aimedRPE);
                      return <i key={`${xi}-${k}`} style={{ width: 9 }} className={!sr.faite ? '' : e === 'red' ? 'x' : e === 'hot' ? 'h' : 'd'} />;
                    }))}
                  </span></td>
                  <td className={`n ${vf ? '' : 'ter'}`}>{vf || vp ? tonnes(vf || vp) : <span className="ter">–</span>}</td>
                  <td className={`n ${m !== null && v !== null && m > v + 0.05 ? 'hot' : ''}`}>{m !== null ? fr(Math.round(m * 10) / 10) : <span className="ter">–</span>}</td>
                  <td className="n">{s.formOfTheDay ? `${s.formOfTheDay}/5` : <span className="ter">–</span>}</td>
                  <td className="n" style={{ width: 20 }}><Ic n="chev" tourne={-90} /></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Carte>
    </>
  );
}

function Forme({ points }: { points: { date: string; form: number }[] }) {
  const jours = Array.from({ length: 30 }, (_, i) => addDays(AUJ(), i - 29));
  const par = new Map(points.map(p => [p.date.slice(0, 10), p.form]));
  const v = jours.map(d => par.get(d) ?? null);
  const m = moyenne(v);
  const derniere = points.at(-1);
  const ajd = v[29];
  return (
    <section className="card">
      <div style={{ display: 'flex', alignItems: 'baseline' }}>
        <b style={{ marginRight: 'auto' }}>{ajd !== null ? 'Forme du jour' : 'Dernière forme'}</b>
        <b className="moy">{ajd ?? derniere?.form ?? '–'}</b><span className="un" style={{ fontSize: 14 }}>sur 5</span>
      </div>
      {m === null ? <p className="mut">Rien de noté ces 30 derniers jours.</p> : (
        <>
          <p className="ter pt" style={{ textAlign: 'right' }}>moyenne {fr(Math.round(m * 10) / 10)}</p>
          <Graphe etiquettes={jours.map(court)} valeurs={v} nom="Forme" unite="sur 5" barres min={0} max={5.2} w={300} h={128} valeurSeule
                  couleur={(n, i) => (n <= 2 ? 'var(--hot)' : i === 29 ? 'var(--gold)' : 'var(--off)')} />
        </>
      )}
    </section>
  );
}

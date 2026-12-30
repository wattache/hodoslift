import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import type { ExerciseKind } from '@/api/types';
import { BlocKinePrevu } from '@/components/training/bloc-kine-prevu';
import { useCoachLib } from '@/lib/coach-lib';
import { placeDeLaSemaine, placeDeLaTrameDuKine, porteUneLigneDe } from '@/lib/natures';
import { useTrainingEditor } from '@/lib/training-editor';
import { useLocalStorageState } from '@/lib/storage';
import { Menu, Vide } from './briques';
import { Colonnes } from './colonnes';
import { NATURES, useRegard } from './contexte';
import { nomComplet, useCadre } from './coque';
import { court } from './dates';
import { Edition, FicheExercice, type Repere } from './edition';
import { EnteteDeSemaine, useAjoutDeSemaine, type Editeur, type Forme } from './entete';
import { Ic } from './icones';
import { SeanceAthlete } from './seance-athlete';
import { SemaineKine } from './semaine-kine';
import { Trame } from './trame';

const RIEN: ExerciseKind[] = [];

/** L'entraînement, au titre choisi : le coach écrit la semaine, le kiné ses lignes, l'athlète ce qu'il a fait. */
export function Entrainement() {
  const r = useRegard();
  const a = r.selected!;
  const { mode } = r;
  const [params, setParams] = useSearchParams();
  const [vue, poserLaVue] = useState<'semaine' | 'trame'>(params.get('base') === '1' ? 'trame' : 'semaine');
  const [forme, setForme] = useLocalStorageState<Forme>('hodos-beta-semaine', 'colonnes', v => v === 'colonnes' || v === 'liste');
  const [fiche, setFiche] = useState<Repere | null>(null);
  const [jour, setJour] = useState<Repere | null>(null);
  const trame = vue === 'trame' && mode !== 'athlete';
  const domaine = mode === 'athlete' ? null : mode;
  const editor = useTrainingEditor(r.canView ? a.programId : null, a.currentOneRM ?? {},
    { arbreComplet: trame, ignorerLesMasquees: mode === 'athlete', duKine: mode === 'kine' });
  const lib = useCoachLib(domaine);
  const { macro, block, week, blockIndex, select } = editor.selection;
  const naturesDuDomaine = domaine ? NATURES[domaine] : RIEN;
  const naturesEcrites = useMemo(() => new Set(naturesDuDomaine), [naturesDuDomaine]);

  // La trame du kiné vit dans le bloc où SON bloc a commencé : on y va, et on revient.
  const quittee = useRef<{ macroId: string; blockId: string; weekId: string } | null>(null);
  const [neuf, setNeuf] = useState(false);
  const setVue = (v: 'semaine' | 'trame') => {
    setNeuf(false);
    if (v === 'trame' && mode === 'kine') {
      const ici = placeDeLaSemaine(editor.macros, week?.id ?? '');
      const sienne = placeDeLaTrameDuKine(editor.macros, week?.id);
      if (sienne && sienne.blockId !== block?.id) { quittee.current = ici; select(sienne); }
    }
    if (v === 'semaine' && quittee.current) { select(quittee.current); quittee.current = null; }
    poserLaVue(v);
    setParams(p => { const s = new URLSearchParams(p); if (v === 'trame') s.set('base', '1'); else s.delete('base'); return s; }, { replace: true });
  };

  /** Son bloc suivant part de la trame du bloc du coach où il est, pas de celle de son bloc en cours. */
  const nouveauBloc = () => {
    if (quittee.current) { select(quittee.current); quittee.current = null; }
    setNeuf(true);
    poserLaVue('trame');
  };

  // Une adresse peut viser une semaine : on y va une fois, dès que l'arbre est là.
  const visee = params.get('week');
  const appliquee = useRef<string | null>(null);
  useEffect(() => {
    if (!visee || appliquee.current === visee) return;
    const p = placeDeLaSemaine(editor.macros, visee);
    if (p) { appliquee.current = visee; select(p); }
  }, [visee, editor.macros, select]);

  // La table de saisie a besoin de la largeur : le menu se serre en liste.
  const { serrer } = useCadre();
  const enEdition = mode === 'coach' && forme === 'liste' && !trame;
  useEffect(() => { serrer(enEdition); return () => serrer(false); }, [enEdition]); // eslint-disable-line react-hooks/exhaustive-deps

  const ajouter = useAjoutDeSemaine(editor, mode, () => setVue('trame'));
  const nom = nomComplet(a);
  const nomDuBloc = block ? block.name || `Bloc ${block.blockNumber}` : '';
  const contexte = [nomDuBloc, week && (week.name || `Semaine ${week.weekNumber}`)].filter(Boolean).join(' · ');
  const duKineSansSemaine = mode === 'kine' && !!week && week.kineNumber == null;

  if (!r.canView) return <Vide titre="Fiche fermée">Tu n'as pas accès à l'entraînement de {nom}.</Vide>;

  const entete = (actions?: ReactNode) => (
    <EnteteDeSemaine actions={actions} editor={editor} mode={mode} athleteId={a.id} programId={a.programId} lib={lib} vue={trame ? 'trame' : 'semaine'} setVue={setVue}
      {...(mode === 'coach' ? { forme, setForme } : {})} {...(mode === 'kine' ? { neuf, nouveauBloc } : {})} />
  );

  // Avant la trame : elle s'enregistre en entier, une grille pas encore lue effacerait la vraie.
  if (editor.contenuEnPause) return <>{entete()}<Vide ic="cal" titre="Pas de réseau">Ce bloc n'a pas encore été ouvert sur cet appareil. Il s'affichera au retour du réseau.</Vide></>;
  if (trame && block && !block.base) {
    return editor.loading ? <p className="ter" style={{ padding: 24 }}>Chargement…</p>
      : <>{entete()}<Vide ic="grille" titre="Trame illisible">Elle n'a pas pu être lue. Recharge la page.</Vide></>;
  }

  if (trame && block) {
    const complet = editor.arbreComplet.find(m => m.id === macro?.id);
    return (
      <Trame key={block.id} entete={entete} naturesEcrites={naturesEcrites} domaine={mode === 'kine' ? 'kine' : 'coach'} blockLabel={nomDuBloc}
        programId={a.programId} blockId={block.id} base={block.base} lib={lib}
        canGenerate={!porteUneLigneDe(block.weeks[0]?.sessions ?? [], naturesEcrites)} hasPendingWrites={editor.hasPendingWrites}
        pastBlocks={blockIndex > 0 ? complet?.blocks.slice(0, blockIndex) ?? [] : []}
        onChange={(base, objectifs) => { if (blockIndex >= 0) void editor.updateBlockBase(blockIndex, base, naturesDuDomaine, objectifs); }}
        onGenerate={() => {
          if (blockIndex < 0) return;
          void editor.generateWeekOneFromBase(blockIndex, naturesDuDomaine).then(p => { if (p) toast(`Ta semaine se posera le ${court(p.plannedStart)}.`); });
          quittee.current = null;
          setVue('semaine');
        }}
        onReporter={(base, numero) => (blockIndex >= 0 ? editor.reporterLaTrame(blockIndex, base, numero, naturesDuDomaine) : Promise.resolve(false))}
        onAjouterObjectif={mode === 'coach' ? o => editor.addObjective(o) : undefined} objectifs={block.objectives ?? []}
        onModifierObjectif={mode === 'coach' ? (i, o) => editor.replaceObjective(i, o) : undefined} disques={a.disquesTechniques} />
    );
  }

  if (!week || duKineSansSemaine || (week.hidden && mode === 'athlete')) {
    if (editor.loading) return <p className="ter" style={{ padding: 24 }}>Chargement…</p>;
    return (
      <>
        {entete()}
        <BlocKinePrevu programId={a.programId} pourLAthlete={mode === 'athlete'} />
        {mode === 'coach' ? (block
          ? <Vide titre="Aucune semaine dans ce bloc" action={<div className="r1" style={{ justifyContent: 'center' }}><button type="button" className="b" onClick={ajouter}>Semaine 1 vide</button><button type="button" className="b o" onClick={() => setVue('trame')}>Ouvrir la trame</button></div>}>
              Pose la trame, puis génère la semaine 1. Ou pars d'une semaine vide.</Vide>
          : macro ? <Vide titre="Aucun bloc" action={<Creer quoi="un bloc" bases={editor.basesDisponibles} creer={o => void editor.addBlock(o)} />}>Un bloc regroupe quelques semaines avec un même but.</Vide>
            : <Vide titre="Aucun programme" action={<Creer quoi="un macrocycle" bases={editor.basesDisponibles} creer={o => void editor.addMacro(o)} />}>Un macrocycle regroupe les blocs d'une même préparation.</Vide>)
          : mode === 'kine' ? <Vide ic="coeur" titre="Aucune semaine kiné ici" action={block && <button type="button" className="b o" onClick={() => setVue('trame')}>Ouvrir ma trame</button>}>Pose tes exercices dans ta trame : ils rejoindront les séances du coach.</Vide>
            : <Vide titre="Pas de semaine ouverte">Ton coach n'a pas encore ouvert cette semaine.</Vide>}
      </>
    );
  }

  if (mode === 'athlete') {
    return <>{entete()}<BlocKinePrevu programId={a.programId} pourLAthlete /><SeanceAthlete key={week.id} editor={editor} week={week} athleteId={a.id} athlete={nom} contexte={contexte} moi={r.isSelf} demandee={params.get('session')} /></>;
  }
  if (mode === 'kine') return <>{entete()}<SemaineKine editor={editor} week={week} lib={lib} athleteId={a.id} programId={a.programId} prevoir={ajouter} /></>;

  if (!(week.sessions ?? []).length) {
    return <>{entete()}<Vide titre="Aucune séance" action={<button type="button" className="b o" onClick={() => { editor.addSession('Séance 1'); setForme('liste'); }}><Ic n="plus" />Séance</button>}>Ajoute la première, puis ses exercices.</Vide></>;
  }
  return (
    <>
      {entete()}
      <BlocKinePrevu programId={a.programId} pourLAthlete={false} />
      {forme === 'liste' ? <Edition key={week.id} editor={editor} lib={lib} athlete={nom} contexte={contexte} depart={jour} />
        : <Colonnes week={week} natures={NATURES.coach} editor={editor} onOuvrir={(si, x) => setFiche({ si, id: x.id ?? '' })} onNote={(si, ei, v) => editor.updateExercise(si, ei, 'coachNote', v)} />}
      {fiche && forme === 'colonnes' && <FicheExercice editor={editor} athlete={nom} {...fiche} onFermer={() => setFiche(null)}
        onModifier={() => { setJour(fiche); setFiche(null); setForme('liste'); }} />}
    </>
  );
}

/** Vide, ou avec la trame d'un bloc qui existe déjà. */
function Creer({ quoi, bases, creer }: { quoi: string; bases: Editeur['basesDisponibles']; creer: (o?: { duplicateFrom: string }) => void }) {
  if (!bases.length) return <button type="button" className="b o" onClick={() => creer()}>Créer {quoi}</button>;
  return (
    <Menu entrees={[{ t: 'Vide', f: () => creer() }, { h: 'Avec la trame de' }, ...bases.map(b => ({ t: b.label, ic: 'cop', f: () => creer({ duplicateFrom: b.blockId }) }))]}>
      <button type="button" className="b o">Créer {quoi}<Ic n="chev" /></button></Menu>
  );
}

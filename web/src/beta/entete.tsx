import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { api } from '@/api/client';
import type { ContenuRealise } from '@/api/types';
import { CLE_MON_ATHLETE } from '@/api/hooks/use-athletes';
import { useObjectifsTechniques } from '@/api/hooks/use-objectifs-techniques';
import { useDisponibleHorsLigne } from '@/lib/disponible-hors-ligne';
import { VignetteEnregistrement } from '@/components/training/vignette-enregistrement';
import { useConfirm } from '@/components/ui/confirm-dialog';
import type { CoachLib } from '@/lib/coach-lib';
import { placeDeLaSemaine, programmeDuKine } from '@/lib/natures';
import { useEnLigne } from '@/lib/reseau';
import { rpeToNumber } from '@/lib/rpe';
import type { useTrainingEditor } from '@/lib/training-editor';
import { Champ, FenetreTexte, Menu, Seg, useLarge, type Entree } from './briques';
import { NATURES, type Mode } from './contexte';
import { court } from './dates';
import { Ic } from './icones';
import { estAtteint, ObjectifsDuBloc, PointsTechniques } from './objectifs';
import { ecartMoyen, estFaite, fr, moyenne, rpeDeLaLigne, tonnes, volumeFait, volumePrevu } from './seance';

export type Editeur = ReturnType<typeof useTrainingEditor>;
export const natures = (m: Mode): string[] => (m === 'athlete' ? ['training', 'warmup'] : NATURES[m]);

export type Forme = 'colonnes' | 'liste';

interface Props {
  editor: Editeur; mode: Mode; athleteId: string; programId: string | null | undefined; lib: CoachLib;
  vue: 'semaine' | 'trame'; setVue: (v: 'semaine' | 'trame') => void;
  /** Le kiné démarre son bloc suivant depuis la trame du bloc du coach où il est. */
  neuf?: boolean; nouveauBloc?: () => void;
  /** Pour le coach, la semaine se lit en colonnes ou s'écrit en liste : le même choix que la trame. */
  forme?: Forme; setForme?: (f: Forme) => void;
  /** Le geste de la trame : générer. */
  actions?: ReactNode;
}

/** Une semaine de plus : la dernière, recopiée, avec la progression. Celle du kiné attend celle du coach. */
export function useAjoutDeSemaine(editor: Editeur, mode: Mode, ouvrirLaTrame: () => void) {
  const enLigne = useEnLigne();
  const { block } = editor.selection;
  const coach = mode === 'coach';
  const sansDates = !!block?.base && !((block.base.s1StartDate ?? '').trim() && (block.base.s1EndDate ?? '').trim());
  return () => {
    if (!enLigne) { toast('Pas de réseau : la semaine attend ton retour en ligne.'); return; }
    if (sansDates) {
      toast(coach ? 'Pose d’abord les dates de la semaine 1 dans la trame.' : 'Les dates de la semaine 1 sont au coach, dans sa trame.',
        coach ? { action: { label: 'Ouvrir la trame', onClick: ouvrirLaTrame } } : undefined);
      return;
    }
    void editor.addWeek(NATURES[mode === 'kine' ? 'kine' : 'coach']).then(p => { if (p) toast(`Ta semaine se posera le ${court(p.plannedStart)}.`); });
  };
}

/** Où l'on est : la semaine, ses dates, son macro, son bloc ; puis ses voisines et ses chiffres. */
export function EnteteDeSemaine({ editor, mode, athleteId, programId, lib, vue, setVue, forme, setForme, neuf, nouveauBloc, actions }: Props) {
  const { macro, block, week, macroIndex, blockIndex, weekIndex, select } = editor.selection;
  const coach = mode === 'coach';
  const large = useLarge();
  const enLigne = useEnLigne();
  const ajouterUneSemaine = useAjoutDeSemaine(editor, mode, () => setVue('trame'));
  const confirmer = useConfirm();
  const { data: techniques = [] } = useObjectifsTechniques(athleteId);
  const [panneau, setPanneau] = useState<'obj' | 'tech' | null>(null);
  const [renomme, setRenomme] = useState<'macro' | 'bloc' | 'semaine' | null>(null);

  // La promesse entière : sans l'identité, la fiche ou la charpente, la semaine ne s'ouvre pas sans réseau.
  const horsLigne = useDisponibleHorsLigne([['me'], CLE_MON_ATHLETE, ['structure', programId], ['block-content', programId, block?.id]]);

  const nomDuBloc = block ? block.name || `Bloc ${block.blockNumber}` : '';
  const numero = (w: NonNullable<typeof week>) => (mode === 'kine' ? w.kineNumber ?? w.weekNumber : w.weekNumber);
  const nomDeLaSemaine = week ? week.name || `Semaine ${numero(week)}` : nomDuBloc || 'Entraînement';

  const realise = async (niveau: 'macro' | 'bloc' | 'semaine', id: string | undefined) => {
    if (!id || !programId) return null;
    try { return await api.get<ContenuRealise>(`/programs/${programId}/realise/${niveau}/${id}`); } catch { return null; }
  };
  const supprimer = async (niveau: 'macro' | 'bloc' | 'semaine', id: string | undefined, nom: string, geste: () => Promise<void>) => {
    const r = await realise(niveau, id);
    if (await confirmer({
      title: `Supprimer ${nom} ?`,
      description: r && r.seances > 0 ? `${r.seances} séance${r.seances > 1 ? 's' : ''} déjà réalisée${r.seances > 1 ? 's' : ''} partira avec.` : 'Tout son contenu part avec.',
      confirmLabel: 'Supprimer', tone: 'destructive',
    })) await geste();
  };
  const copies = (f: (id: string) => void): Entree[] => (enLigne && editor.basesDisponibles.length
    ? [{ h: 'Reprendre la trame de' }, ...editor.basesDisponibles.map(b => ({ t: b.label, ic: 'cop', f: () => f(b.blockId) }))] : []);

  // Le bloc du kiné est à lui : il enjambe ceux du coach.
  const sien = mode === 'kine' ? programmeDuKine(editor.macros)[0]?.blocks.find(b => b.weeks.some(w => w.id === week?.id)) : null;
  const semaines = (mode === 'kine' ? sien?.weeks ?? [] : block?.weeks ?? []).filter(w => mode !== 'athlete' || !w.hidden);
  const L = (week?.sessions ?? []).map(s => s.exercises.filter(x => natures(mode).includes(x.kind ?? 'training')));
  const tout = L.flat();
  const m = moyenne(tout.map(rpeDeLaLigne));
  const v = moyenne(tout.filter(estFaite).map(x => rpeToNumber((x.aimedRPE ?? '').replace(',', '.'))));
  const vp = tout.reduce((a, x) => a + volumePrevu(x), 0);
  const objectifs = block?.objectives ?? [];
  const ouverts = techniques.filter(t => !t.closLe);
  const allerA = (macroId = '', blockId = '', weekId = '') => { select({ macroId, blockId, weekId }); };

  // L'athlète ne pose ni objectif ni point technique : vide, le bouton ne lui apprend rien.
  const panneaux = (
    <>
      {(mode !== 'athlete' || objectifs.length > 0) && <button type="button" className="b g" aria-expanded={panneau === 'obj'} onClick={() => setPanneau(p => (p === 'obj' ? null : 'obj'))}>
        Objectifs <span className="ter">{objectifs.filter(estAtteint).length} sur {objectifs.length}</span></button>}
      {(mode !== 'athlete' || techniques.length > 0) && <button type="button" className="b g" aria-expanded={panneau === 'tech'} onClick={() => setPanneau(p => (p === 'tech' ? null : 'tech'))}>
        Technique <span className="ter">{ouverts.length}</span></button>}
    </>
  );

  return (
    <>
      <div className="tl">
        <h2>{vue === 'trame' ? (neuf ? 'Nouveau bloc' : 'Trame') : nomDeLaSemaine}</h2>
        {vue === 'trame' ? neuf ? null : (block?.base?.s1StartDate && block.base.s1EndDate ? (
          <p>{sien ? `Bloc ${sien.blockNumber}` : nomDuBloc}, semaine 1 du {court(block.base.s1StartDate)} au {court(block.base.s1EndDate)}</p>
        ) : sien && <p>Bloc {sien.blockNumber}</p>
        ) : week?.startDate && (
          <p>{court(week.startDate)} au {coach && weekIndex > 0
            ? <Champ type="date" className="dt" label="Fin de la semaine" min={week.startDate} valeur={week.endDate ?? ''}
                     onValider={d => { if (d) void editor.decalerLaFinDeSemaine(weekIndex, d); }} />
            : court(week.endDate)}{week.hidden && <span className="hot"> masquée à l'athlète</span>}</p>
        )}
        <div>
          {macro && (
            <Menu entrees={[
              { h: 'Macrocycle' },
              ...editor.macros.map((x, i) => ({ t: x.name || `Macro ${x.macroNumber}`, on: i === macroIndex, f: () => allerA(x.id) })),
              ...(coach ? [
                { h: 'Gérer' },
                { t: 'Renommer', ic: 'pen', f: () => setRenomme('macro') },
                { t: 'Nouveau macrocycle', ic: 'plus', f: () => void editor.addMacro() },
                ...copies(id => void editor.addMacro({ duplicateFrom: id })).map(e => ('h' in e ? { h: 'Nouveau, avec la trame de' } : e)),
                { t: 'Supprimer', ic: 'bin', x: true, f: () => void supprimer('macro', macro.id, macro.name || `Macro ${macro.macroNumber}`, () => editor.removeMacro(macroIndex)) },
              ] : []),
            ]}><button type="button" className="fil" aria-label="Macrocycle">{macro.name || `Macro ${macro.macroNumber}`}<Ic n="chev" /></button></Menu>
          )}
          {macro && block && (
            <Menu entrees={[
              { h: 'Bloc' },
              ...macro.blocks.map((x, i) => ({ t: x.name || `Bloc ${x.blockNumber}`, on: i === blockIndex, f: () => allerA(macro.id, x.id) })),
              ...(coach ? [
                { h: 'Gérer' },
                { t: 'Renommer', ic: 'pen', f: () => setRenomme('bloc') },
                { t: 'Nouveau bloc', ic: 'plus', f: () => void editor.addBlock() },
                { t: 'Supprimer', ic: 'bin', x: true, f: () => void supprimer('bloc', block.id, nomDuBloc, () => editor.removeBlock(blockIndex)) },
                ...copies(id => void editor.addBlock({ duplicateFrom: id })),
              ] : []),
            ]}><button type="button" className="fil" aria-label="Bloc">{nomDuBloc}<Ic n="chev" /></button></Menu>
          )}
        </div>
        <VignetteEnregistrement etat={editor.etatEnregistrement} horsLigne={horsLigne} />
        {mode !== 'athlete' && (
          <div className="r1">
            {nouveauBloc && sien && !neuf && <button type="button" className="b" onClick={nouveauBloc}><Ic n="plus" />Nouveau bloc</button>}
            {forme && setForme
              ? <Seg label="Affichage" valeur={vue === 'trame' ? 'trame' : forme} choix={[['colonnes', 'Colonnes'], ['liste', 'Liste'], ['trame', 'Trame']]}
                     onChoisir={v => { if (v === 'trame') { setVue('trame'); return; } setForme(v); if (vue === 'trame') setVue('semaine'); }} />
              : <Seg label="Affichage" valeur={vue} choix={[['semaine', 'Semaine'], ['trame', 'Trame']]} onChoisir={setVue} />}
            {setForme && vue === 'semaine' && forme === 'colonnes' && week && <button type="button" className="b o" onClick={() => setForme('liste')}>Modifier la semaine</button>}
            {actions}
          </div>
        )}
      </div>

      {vue === 'semaine' && block && (
        <div className={`row ${mode === 'athlete' ? 'lue' : ''}`}>
          {(semaines.length > 0 || mode !== 'athlete') && (
            <div className="seg" role="group" aria-label="Semaines">
              {semaines.map(w => (
                <button key={w.id} type="button" className={w.hidden ? 'off' : ''} aria-current={w.id === week?.id ? 'true' : undefined} title={w.name || undefined}
                        onClick={() => { const p = placeDeLaSemaine(editor.macros, w.id ?? ''); if (p) select(p); }}>{semaines.length > 5 || !large ? 'S' : 'Semaine '}{numero(w)}</button>
              ))}
              {mode !== 'athlete' && <button type="button" aria-label="Ajouter une semaine" title="Recopie la dernière semaine et ajoute la progression" onClick={ajouterUneSemaine}>+</button>}
            </div>
          )}
          {coach && week && (
            <Menu entrees={[
              { t: 'Renommer la semaine', ic: 'pen', f: () => setRenomme('semaine') },
              { t: week.hidden ? "Montrer à l'athlète" : "Masquer à l'athlète", ic: 'oeil', f: () => editor.toggleWeekHidden(macro?.id ?? '', block.id ?? '', week.id ?? '') },
              { t: 'Ajouter une séance', ic: 'plus', f: () => editor.addSession('Nouvelle séance') },
              { t: 'Supprimer la semaine', ic: 'bin', x: true, f: () => void supprimer('semaine', week.id, nomDeLaSemaine, () => editor.removeWeek(weekIndex)) },
            ]}><button type="button" className="i" style={{ marginLeft: -12 }} aria-label="Actions de la semaine"><Ic n="dots" /></button></Menu>
          )}
          {week && tout.length > 0 && (
            <div className="kp">
              <span><b>{L.filter(l => l.length > 0 && l.every(estFaite)).length} sur {L.filter(l => l.length > 0).length}</b> séances</span>
              {vp > 0 && <span><b>{tonnes(tout.reduce((a, x) => a + volumeFait(x), 0))}</b> sur {tonnes(vp)} prévues</span>}
              {m !== null && <span><b className={ecartMoyen(m, v)}>RPE {fr(Math.round(m * 10) / 10)}</b>{v !== null && ` visé ${fr(Math.round(v * 10) / 10)}`}</span>}
            </div>
          )}
          <div className="r1" style={{ gap: 0 }}>{panneaux}</div>
        </div>
      )}
      {vue === 'trame' && block && coach && <div className="row"><div style={{ display: 'flex', marginLeft: -10 }}>{panneaux}</div></div>}

      {block && panneau === 'obj' && <ObjectifsDuBloc editor={editor} block={block} lib={lib} coach={coach} />}
      {panneau === 'tech' && <PointsTechniques athleteId={athleteId} points={techniques} lib={lib} coach={coach} />}

      {renomme && (
        <FenetreTexte titre={renomme === 'macro' ? 'Renommer le macrocycle' : renomme === 'bloc' ? 'Renommer le bloc' : 'Renommer la semaine'} label="Nom"
          valeur={(renomme === 'macro' ? macro?.name : renomme === 'bloc' ? block?.name : week?.name) ?? ''} onFermer={() => setRenomme(null)}
          onValider={n => { if (renomme === 'macro') editor.renameMacro(macroIndex, n); else if (renomme === 'bloc') editor.renameBlock(blockIndex, n); else editor.renameWeek(weekIndex, n); }} />
      )}
    </>
  );
}

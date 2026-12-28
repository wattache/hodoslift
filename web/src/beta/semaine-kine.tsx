import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import type { WeekEditing } from '@/api/types';
import { useDouleurs } from '@/api/hooks/use-douleurs';
import { useBlocKinePrevu } from '@/api/hooks/use-training';
import type { CoachLib } from '@/lib/coach-lib';
import { nomDesZones } from '@/lib/douleurs/libelles';
import { Carte } from './briques';
import { useRegard } from './contexte';
import { nomComplet } from './coque';
import { Corps, force, vueDe } from './corps';
import { court } from './dates';
import { Edition } from './edition';
import type { Editeur } from './entete';

/** La semaine du kiné : la même table que le coach, sur ses lignes à lui ; à côté, la douleur et la suite. */
export function SemaineKine({ editor, week, lib, athleteId, programId, prevoir }: {
  editor: Editeur; week: WeekEditing; lib: CoachLib; athleteId: string; programId: string | null | undefined; prevoir: () => void;
}) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { selected } = useRegard();
  const { data: douleurs = [] } = useDouleurs(athleteId);
  const { data: prevu } = useBlocKinePrevu(programId);
  const mal = douleurs.filter(d => !d.fin && d.derniere && d.derniere.intensite > 0);
  const zones = Object.fromEntries(mal.flatMap(d => d.zones.map(z => [z, d.derniere!.intensite])));
  const { block } = editor.selection;
  const contexte = [block && (block.name || `Bloc ${block.blockNumber}`), week.name || `Semaine ${week.kineNumber ?? week.weekNumber}`].filter(Boolean).join(' · ');
  return (
    <Edition key={week.id} domaine="kine" editor={editor} lib={lib} athlete={selected ? nomComplet(selected) : ''} contexte={contexte} depart={null} cote={<>
      <Carte titre="Douleur en cours" droite={<button type="button" className="b p" onClick={() => void navigate('/kine')}>Ouvrir le suivi</button>}>
        {mal.length ? <><Corps vue={vueDe(Object.keys(zones))} mal={zones} h={260} />
          {mal.map(d => <div key={d.id} className="li"><b className="g1">{nomDesZones(d.zones, t)}</b><b className={`moy ${force(d.derniere!.intensite).replace('m', 'n')}`}>{d.derniere!.intensite}<span className="un">/ 10</span></b></div>)}</>
          : <p className="mut">Aucune.</p>}
      </Carte>
      <Carte titre="Semaine suivante">
        {prevu ? <p className="mut">Tes exercices sont prêts. Ils se poseront dans les séances dès que le coach créera la semaine, prévue le {court(prevu.startDate)}.</p>
          : <><p className="mut">Tes exercices se recopient d'une semaine à l'autre. Si le coach n'a pas encore créé la sienne, ils l'attendent.</p>
            <button type="button" className="b o" style={{ marginTop: 12 }} onClick={prevoir}>Prévoir ma semaine</button></>}
      </Carte>
    </>} />
  );
}

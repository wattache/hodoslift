import { useMemo } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

import type { AthleteProfilePatch } from '@/api/types';
import { usePatchAthleteProfile, usePoserDisques, useSetAthleteKine } from '@/api/hooks/use-athletes';
import { useMe } from '@/api/hooks/use-me';
import { useTraining } from '@/api/hooks/use-training';
import { useKines } from '@/api/hooks/use-users';
import { apercuDepuis } from '@/components/dashboard/reglage-progression';
import { ExerciseProgressionCard } from '@/components/training/exercise-progression';
import { DISQUES_TECHNIQUES } from '@/lib/disques';
import { useNotificationsPush, type EtatPush } from '@/lib/notifications-push';
import { usePreferenceProgression } from '@/lib/preference-progression';
import { toastSaveError } from '@/lib/save-error';
import { Carte, Champ, Seg, plur } from './briques';
import { useRegard } from './contexte';
import { nomComplet } from './coque';
import { long } from './dates';
import './lot-d.css';

const nombre = (v: string) => parseFloat(v.replace(',', '.')) || 0;
const fr = (n: number) => String(n).replace('.', ',');

/** La fiche de l'athlète affiché. Ce que le lien ne laisse pas écrire se lit, sans champ. */
export function Profil() {
  const r = useRegard();
  const a = r.selected;
  const patch = usePatchAthleteProfile();
  const poserKine = useSetAthleteKine();
  const { data: kines = [] } = useKines(a?.id ?? '', r.canManage && !!a);
  if (!a) return null;

  const ecrire = (p: AthleteProfilePatch) => patch.mutate({ athleteId: a.id, patch: p }, { onError: toastSaveError });
  const vides = [a.lastName, a.weight, a.height, a.birthDate].filter(v => !v).length;
  const age = a.age ? `${a.age} ans` : undefined;

  return (
    <>
      <div className="tl"><h2>Fiche</h2><p>{r.canManage && vides ? `${plur(vides, 'case')} à remplir` : nomComplet(a)}</p></div>
      <div className="corps">
        <Carte>
          {r.canManage ? (
            <div className="fl fl-g">
              <label>Prénom<Champ className="in" label="Prénom" valeur={a.firstName} onValider={v => ecrire({ firstName: v })} /></label>
              <label>Nom<Champ className="in" label="Nom" placeholder="Ajouter" valeur={a.lastName ?? ''} onValider={v => ecrire({ lastName: v })} /></label>
              {/* L'email d'une fiche liée est celui du compte : le serveur refuse de le changer. */}
              <label>Email<Champ className="in" label="Email" type="email" placeholder="Ajouter" valeur={a.email ?? ''} disabled={!!a.linkedUserId} onValider={v => ecrire({ email: v })} />
                {a.linkedUserId && <span className="ter pt">Celui du compte Google</span>}</label>
              <label>Poids, kg<Champ className="in" label="Poids, kg" inputMode="decimal" placeholder="Ajouter" valeur={a.weight ? fr(a.weight) : ''} onValider={v => ecrire({ weight: nombre(v) })} /></label>
              <label>Taille, cm<Champ className="in" label="Taille, cm" inputMode="decimal" placeholder="Ajouter" valeur={a.height ? fr(a.height) : ''} onValider={v => ecrire({ height: nombre(v) })} /></label>
              <label>Date de naissance<Champ className="in" label="Date de naissance" type="date" valeur={a.birthDate ?? ''} onValider={v => ecrire({ birthDate: v })} />
                {age && <span className="ter pt">{age}</span>}</label>
              <label>Genre
                <select className="in" value={a.gender ?? ''} onChange={e => ecrire({ gender: e.target.value as 'M' | 'F' | '' })}>
                  <option value="">Non précisé</option><option value="F">F</option><option value="M">M</option>
                </select>
              </label>
              <label>Kiné
                <select className="in" value={a.kineUid ?? ''} onChange={e => poserKine.mutate({ athleteId: a.id, kineUid: e.target.value || null }, { onError: toastSaveError })}>
                  <option value="">Aucun</option>
                  {a.kineUid && !kines.some(k => k.uid === a.kineUid) && <option value={a.kineUid}>Kiné actuel</option>}
                  {kines.map(k => <option key={k.uid} value={k.uid}>{k.displayName || k.email}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <dl className="fl fl-g lu">
              {([['Prénom', a.firstName], ['Nom', a.lastName], ['Email', a.email], ['Poids', a.weight && `${fr(a.weight)} kg`], ['Taille', a.height && `${fr(a.height)} cm`],
                ['Date de naissance', a.birthDate && [long(a.birthDate), age].filter(Boolean).join(', ')], ['Genre', a.gender]] as const)
                .map(([t, v]) => <div key={t}><dt>{t}</dt><dd>{v || <span className="ter">Pas renseigné</span>}</dd></div>)}
            </dl>
          )}
        </Carte>
        <Disques />
        <Progression />
        <Notifications />
      </div>
    </>
  );
}

function Disques() {
  const { t } = useTranslation();
  const r = useRegard();
  const poser = usePoserDisques();
  const coches = r.selected!.disquesTechniques ?? [];
  const basculer = (d: number) => poser.mutate(
    { athleteId: r.selected!.id, disques: coches.includes(d) ? coches.filter(x => x !== d) : [...coches, d] },
    { onError: () => toast.error(t('disques.echec')) });
  return (
    <Carte c="c6" titre={`Petits disques de ${r.isSelf ? 'ta' : 'sa'} salle, kg`}>
      <div className="ma ma-0" role="group" aria-label="Petits disques">
        {DISQUES_TECHNIQUES.map(d => (
          <button key={d} type="button" className="b disq" aria-pressed={coches.includes(d)} disabled={!r.canEdit || poser.isPending} onClick={() => basculer(d)}>{fr(d)}</button>
        ))}
      </div>
      <p className="mut" style={{ marginTop: 12 }}>Le coach est prévenu quand une progression ne se charge pas avec ces disques.</p>
    </Carte>
  );
}

/** Le réglage est celui de la personne qui regarde, pas celui de la fiche affichée. */
function Progression() {
  const { t } = useTranslation();
  const r = useRegard();
  const { data: macros = [] } = useTraining(r.canView ? r.selected?.programId : null);
  const apercu = useMemo(() => apercuDepuis(macros), [macros]);
  const { rendu, choisir, etat } = usePreferenceProgression();
  return (
    <Carte c="c6" titre="Affichage de la progression"
           droite={etat !== 'repos' && <span role="status" className={`pt ${etat === 'echec' ? 'hot' : ''}`}>{t(`progression.reglage.${etat}`)}</span>}>
      <Seg label="Affichage de la progression" valeur={rendu} onChoisir={choisir} choix={[['courbe', 'Courbe'], ['chiffres', 'Chiffres']]} />
      {apercu && (
        <div className="repris" style={{ marginTop: 12 }}>
          <ExerciseProgressionCard points={apercu.points} rendu={rendu} semaineCourante={apercu.courante} title={apercu.titre} />
        </div>
      )}
      <p className="mut" style={{ marginTop: 12 }}>{t('progression.reglage.chacunLeSien')}</p>
    </Carte>
  );
}

/** Par appareil : l'état montré est celui du navigateur, jamais celui du seul interrupteur. */
function Notifications() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { etat, activer, desactiver } = useNotificationsPush();
  const aUneFiche = (me?.structures ?? []).some(s => s.athleteId) || Boolean(me?.athleteId);
  if (!aUneFiche || etat === 'sans-serveur') return null;
  const actif = etat === 'actif';
  const note: Partial<Record<EtatPush, string>> = {
    actif: 'Sur cet appareil', inactif: 'Sur cet appareil', 'en-cours': t('notifications.enCours'),
    refuse: t('notifications.refuse'), indisponible: t('notifications.indisponible'), echec: t('notifications.echec'),
  };
  return (
    <section className="card c12 serre">
      <button type="button" className="sw" role="switch" aria-checked={actif} disabled={!(actif || etat === 'inactif' || etat === 'echec')}
              onClick={() => void (actif ? desactiver() : activer())}>
        <span>Me prévenir quand mon coach ouvre une semaine<small role="status">{note[etat] ?? ''}</small></span><i />
      </button>
    </section>
  );
}

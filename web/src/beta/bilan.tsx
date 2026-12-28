import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';

import { useBilan, useBilans, useEnregistrerResultat, usePatchBilan } from '@/api/hooks/use-bilans';
import type { BilanResultat } from '@/api/types';
import { Antecedents } from '@/components/kine/antecedents';
import { coteDe, cotesCoches, estRenseigne, RESSENTIS, versNombre, versTexte } from '@/components/kine/bilan-mesures';
import { VideosDuTest } from '@/components/kine/bilan-videos';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useEnvoisVideo } from '@/lib/envois-video';
import { toastSaveError } from '@/lib/save-error';
import { Carte, Champ, Fenetre, Seg, Vide, Zone } from './briques';
import { useRegard } from './contexte';
import { long } from './dates';
import { Ic } from './icones';
import './lot-c.css';

const ancre = (id: string) => `test-${id}`;
const allerA = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });

/** Un bilan : ses tests par rubrique, et à côté ce qui ne dépend d'aucun test. */
export function Bilan() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { bilanId = null } = useParams();
  const r = useRegard();
  const athleteId = r.canMedical ? (r.selected?.id ?? null) : null;
  const { data: bilans = [] } = useBilans(athleteId);
  const { data: bilan, isLoading } = useBilan(athleteId, bilanId);
  const precedentId = bilans.find(b => b.statut === 'finalise' && b.id !== bilanId)?.id ?? null;
  const { data: precedent } = useBilan(athleteId, precedentId);
  const patch = usePatchBilan(athleteId, bilanId);
  const ecrire = useEnregistrerResultat(athleteId, bilanId);
  const envois = useEnvoisVideo();

  const rubriques = useMemo(() => {
    const par = new Map<string, BilanResultat[]>();
    for (const x of bilan?.resultats ?? []) {
      const titre = x.rubriqueLibelle ?? t('bilan.autresTests');
      par.set(titre, [...(par.get(titre) ?? []), x]);
    }
    return [...par.entries()];
  }, [bilan, t]);
  const avant = useMemo(
    () => new Map((precedent?.resultats ?? []).flatMap(x => (x.testId ? [[x.testId, x] as const] : []))), [precedent]);

  const retour = () => void navigate('/kine?vue=bilans');
  if (!bilan || !athleteId) {
    return isLoading ? null : <Vide ic="doc" titre="Bilan introuvable" action={<button type="button" className="b" onClick={retour}>Tous les bilans</button>} />;
  }

  const fini = bilan.statut === 'finalise';
  const faits = bilan.resultats.filter(estRenseigne).length;
  const total = bilan.resultats.length;
  const suivant = bilan.resultats.find(x => !estRenseigne(x));
  const modifier = (corps: Parameters<typeof patch.mutate>[0]) => patch.mutate(corps, { onError: toastSaveError });

  const terminer = async () => {
    if (!await confirm({
      title: t('bilan.finaliserCeBilan', { count: total }), description: t('bilan.deviendraLaReference'),
      confirmLabel: 'Terminer le bilan', tone: 'commit',
    })) return;
    patch.mutate({ statut: 'finalise' }, { onError: toastSaveError, onSuccess: retour });
  };

  return (
    <>
      <div className="tl">
        <h2>Bilan du {long(bilan.date)}</h2>
        <p>{bilan.modeleNom}</p>
        <div className="r1">
          <button type="button" className="b" onClick={retour}>Tous les bilans</button>
          {fini ? <span className="pill ok"><i />Terminé</span>
            : <button type="button" className="b o" disabled={faits < total || total === 0 || patch.isPending} onClick={() => void terminer()}>Terminer le bilan</button>}
        </div>
      </div>
      <div className="corps">
        <div className="col c4 cote-b">
          <Carte titre={`${faits} sur ${total} tests`}
                 droite={!fini && suivant && faits > 0 && <button type="button" className="b p" onClick={() => allerA(ancre(suivant.id))}>Reprendre</button>}>
            <div className="pr"><i style={{ width: `${(100 * faits) / Math.max(total, 1)}%` }} /></div>
            {envois.map(e => (
              <button key={e.cle} type="button" className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => allerA(ancre(e.resultatId))}>
                <Ic n="film" />
                <span className="g1">{t(e.etat === 'echec' ? 'bilan.envoiEchoueSur' : 'bilan.envoiEnCoursSur', { libelle: e.libelle, vue: t(`bilan.vue.${e.vue}`) })}</span>
                {e.etat === 'en_cours' && <b>{Math.round((e.total ? e.envoye / e.total : 0) * 100)} %</b>}
              </button>
            ))}
            {fini && <p className="mut">Il sert de référence au prochain et ne se modifie plus.</p>}
            {rubriques.map(([titre, tests], i) => {
              const n = tests.filter(estRenseigne).length;
              return (
                <button key={titre} type="button" className="li" style={{ width: '100%', textAlign: 'left' }} onClick={() => allerA(`rub-${i}`)}>
                  <span className="g1">{titre}</span><span className={n === tests.length ? 'green' : 'mut'}>{n} sur {tests.length}</span>
                </button>
              );
            })}
          </Carte>
          {/* La clé n'arrive qu'au kiné : sa présence ouvre la carte. */}
          {bilan.objectifKine !== undefined && (
            <Carte titre="Objectif du kiné">
              {fini ? <p className="txt">{bilan.objectifKine || <span className="mut">{t('bilan.aucunObjectif')}</span>}{bilan.objectifEcheance && <span className="mut"> Pour le {long(bilan.objectifEcheance)}.</span>}</p> : (
                <>
                  <Zone label="Objectif du kiné" placeholder={t('bilan.objectifKinePlaceholder')} valeur={bilan.objectifKine ?? ''} onValider={v => modifier({ objectifKine: v || null })} />
                  <div className="lab esp">Pour le<Champ className="in" type="date" label="Échéance de l'objectif" valeur={bilan.objectifEcheance ?? ''} onValider={v => modifier({ objectifEcheance: v || null })} /></div>
                </>
              )}
              <p className="ter pt" style={{ marginTop: 10 }}>Visible de toi seulement</p>
            </Carte>
          )}
          <Carte titre="Antécédents">
            <div className="repris"><Antecedents valeur={bilan.antecedents} lecture={fini} onCommit={v => modifier({ antecedents: v })} /></div>
          </Carte>
          <Carte titre="Notes">
            {fini ? <p className="txt">{bilan.notes || <span className="mut">{t('bilan.aucuneNote')}</span>}</p>
              : <Zone label="Notes du bilan" valeur={bilan.notes ?? ''} onValider={v => modifier({ notes: v || null })} />}
          </Carte>
        </div>

        <div className="col c8 tests-b">
          {rubriques.map(([titre, tests], i) => (
            <div key={titre} className="col">
              <h3 id={`rub-${i}`} className="titre-r">{titre}</h3>
              {tests.map(x => (
                <Test key={x.id} x={x} athleteId={athleteId} bilanId={bilan.id} lecture={fini} avant={x.testId ? avant.get(x.testId) : undefined}
                      soi={r.isSelf} envoi={envois.some(e => e.resultatId === x.id)}
                      onEcrire={valeurs => ecrire.mutate({ resultatId: x.id, valeurs }, { onError: toastSaveError })} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** ⚠️ Le résultat porte l'instantané de ce qui a été demandé : rien ici ne relit le modèle. */
function Test({ x, athleteId, bilanId, lecture, avant, soi, envoi, onEcrire }: {
  x: BilanResultat; athleteId: string; bilanId: string; lecture: boolean; avant?: BilanResultat; soi: boolean; envoi: boolean;
  onEcrire: (v: Partial<BilanResultat>) => void;
}) {
  const { t } = useTranslation();
  const [videos, setVideos] = useState(false);
  const unite = x.mesure === 'reps' ? 'reps' : 's';
  const situe = x.ressenti === 'gene' || x.ressenti === 'douleur';
  const coches = cotesCoches(x.cote);
  const envoyees = x.videos.filter(v => v.envoyeeLe).length;
  const kine = x.commentaireKine !== undefined;

  // Le côté n'existe que sous une gêne ou une douleur : le serveur le refuse ailleurs.
  const sentir = (v: BilanResultat['ressenti']) => {
    const ressenti = x.ressenti === v ? null : v;
    onEcrire(ressenti === 'gene' || ressenti === 'douleur' ? { ressenti } : { ressenti, cote: null });
  };
  const mesure = (cle: 'mesureGauche' | 'mesureDroite', nom: string) => {
    const ancienne = avant?.[cle];
    return (
      <label>{nom}, {unite}
        <Champ className="in" inputMode="decimal" label={`${x.testLibelle}, ${nom.toLowerCase()}`} valeur={versTexte(x[cle])} disabled={lecture} onValider={v => onEcrire({ [cle]: versNombre(v) })} />
        {/* Deux bilans ne se comparent qu'à la même charge : une autre s'écrit. */}
        {ancienne != null && <span>{ancienne} la dernière fois{avant?.chargeKg != null && x.chargeKg != null && avant.chargeKg !== x.chargeKg ? `, à ${avant.chargeKg} kg` : ''}</span>}
      </label>
    );
  };

  return (
    <section className="card test" id={ancre(x.id)}>
      <div className="ch">
        <h3>{x.testLibelle}</h3>
        {x.materiel && <span className="tag">{x.materiel}</span>}
        {x.cible && <span className="tag">Cible {x.cible}</span>}
      </div>
      {x.protocole && <p>{x.protocole}</p>}
      {x.recherche && <p className="mut" style={{ marginTop: 6 }}>Recherché : {x.recherche}</p>}
      <Photos x={x} />
      <div className="gestes">
        <Seg valeur={x.ressenti} choix={RESSENTIS.map(o => [o.valeur, t(o.cle)] as const)} onChoisir={sentir} label="Ressenti" disabled={lecture} />
        {situe && (
          <div className="seg" role="group" aria-label={t('bilan.deQuelCote')}>
            {(['gauche', 'droite'] as const).map(c => (
              <button key={c} type="button" aria-pressed={coches[c]} disabled={lecture} onClick={() => onEcrire({ cote: coteDe({ ...coches, [c]: !coches[c] }) })}>{t(`bilan.cote.${c}`)}</button>
            ))}
          </div>
        )}
      </div>
      {(x.mesure !== 'aucune' || x.chargeKg != null) && (
        <div className="fl serre" style={{ marginTop: 14 }}>
          {x.mesure !== 'aucune' && mesure('mesureGauche', x.bilateral ? 'Gauche' : 'Mesure')}
          {x.mesure !== 'aucune' && x.bilateral && mesure('mesureDroite', 'Droite')}
          {x.chargeKg != null && (
            <label>Charge, kg<Champ className="in" inputMode="decimal" label={`${x.testLibelle}, charge`} valeur={versTexte(x.chargeKg)} disabled={lecture} onValider={v => onEcrire({ chargeKg: versNombre(v) })} /></label>
          )}
        </div>
      )}
      {(!lecture || x.detail) && (
        <div className="lab esp">{soi ? 'Ce que tu sens' : "Ce que l'athlète sent"}
          {lecture ? <p className="txt" style={{ color: 'var(--fg)' }}>{x.detail}</p>
            : <Zone label={`${x.testLibelle}, commentaire`} valeur={x.detail ?? ''} onValider={v => onEcrire({ detail: v || null })} />}
        </div>
      )}
      {kine && (!lecture || x.commentaireKine) && (
        <div className="lab esp">Commentaire du kiné, visible de toi seulement
          {lecture ? <p className="txt" style={{ color: 'var(--fg)' }}>{x.commentaireKine}</p>
            : <Zone label={`${x.testLibelle}, commentaire du kiné`} valeur={x.commentaireKine ?? ''} onValider={v => onEcrire({ commentaireKine: v || null })} />}
        </div>
      )}
      {(x.vues.length > 0 || x.videos.length > 0) && (
        <>
          <div className="ma">
            <button type="button" className="b p" aria-expanded={videos || envoi} onClick={() => setVideos(!videos)}>
              <Ic n="film" />Vidéos, {envoyees} sur {Math.max(x.vues.length, envoyees)}
            </button>
          </div>
          {(videos || envoi) && <div className="repris" style={{ marginTop: 14 }}><VideosDuTest athleteId={athleteId} bilanId={bilanId} resultat={x} lecture={lecture} /></div>}
        </>
      )}
    </section>
  );
}

function Photos({ x }: { x: BilanResultat }) {
  const [grande, setGrande] = useState<number | null>(null);
  const L = x.medias.filter(m => m.url);
  if (!L.length) return null;
  const nom = (i: number) => L[i].legende ?? `${x.testLibelle}, photo ${i + 1}`;
  return (
    <div className="photos">
      {L.map((m, i) => (
        <button key={m.id} type="button" aria-label={`Agrandir : ${nom(i)}`} onClick={() => setGrande(i)}><img src={m.url!} alt="" loading="lazy" /></button>
      ))}
      {grande != null && (
        <Fenetre ouverte onFermer={() => setGrande(null)} titre={nom(grande)}><img className="grande" src={L[grande].url!} alt={nom(grande)} /></Fenetre>
      )}
    </div>
  );
}

import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { NoteEchouee, useDeclarerEtNoter, useDouleurs, useNoterDouleur } from '@/api/hooks/use-douleurs';
import type { ExerciseEditing, SessionEditing, WeekEditing } from '@/api/types';
import { useChoixDuKine } from '@/components/kine/choix-du-kine';
import { candidatesDe } from '@/components/kine/declarer-ou-noter';
import { FigureDuCorps } from '@/components/kine/figure-du-corps';
import { nomDesZones } from '@/lib/douleurs/libelles';
import { basculer, intensitesParZone } from '@/lib/douleurs/selection';
import { usePreferenceStyleHistorique } from '@/lib/preference-style-historique';
import { parseSeconds } from '@/lib/time';
import { afficherVariantes } from '@/lib/variantes';

import { Bulle, Calendrier, Disques, PointDeGene, Repetitions, Sablier } from './icones';
import { BoutonStyle, Chiffres, ChoixDuStyle, Courbe, Lecture } from './historique';
import { enMinutes, historiqueDuVolet, touchesDuRepos } from './lecture';
import { Volet } from './volet';

/* ── Gêne ─────────────────────────────────────────────────────────────────── */

/** LA GÊNE SUR LA LIGNE : où, combien, à quelle gêne déjà suivie la rattacher.
 *
 *  ⚠️ LE CORPS EST CELUI DE L'APP, AVEC SES MUSCLES (William, 16/12) — la
 *  silhouette de la maquette ne disait que la place du dessin. La note part
 *  comme depuis l'onglet Kiné : rattachée à la ligne, marquée « entraînement »,
 *  et sans kiné attitré, « À qui signaler » s'ouvre après. */
export function VoletGene({ ouvert, onFermer, athleteId, ligne, jour }: {
  ouvert: boolean; onFermer: () => void; athleteId: string; ligne: ExerciseEditing; jour: string;
}) {
  const { t } = useTranslation();
  const { data: douleurs = [] } = useDouleurs(athleteId);
  const declarer = useDeclarerEtNoter(athleteId);
  const noter = useNoterDouleur(athleteId);
  const choixDuKine = useChoixDuKine(athleteId, ouvert);
  const idNom = useId();
  const vivantes = douleurs.filter(d => !d.fin);
  const [zones, setZones] = useState<string[]>([]);
  const [intensite, setIntensite] = useState(3);
  const [choix, setChoix] = useState<string>('nouvelle');
  const [nom, setNom] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const candidates = candidatesDe(vivantes, zones);
  const attendue = candidates[0]?.id ?? 'nouvelle';

  // La gêne attendue change avec les zones touchées : on reprend sa dernière note.
  useEffect(() => {
    setChoix(attendue);
    const d = candidates.find(x => x.id === attendue);
    if (d?.derniere) setIntensite(d.derniere.intensite);
  }, [attendue]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ouvert) { setZones([]); setNom(''); setErreur(null); setIntensite(3); }
  }, [ouvert]);

  const douleur = candidates.find(d => d.id === choix);
  const pret = zones.length > 0 && (!!douleur || nom.trim() !== '');
  const occupe = declarer.isPending || noter.isPending;

  const enregistrer = async () => {
    if (!pret || !ligne.id) return;
    setErreur(null);
    const note = { intensite, commentaire: null, entrainement: true as const, exercice: { exerciseId: ligne.id } };
    try {
      if (douleur) await noter.mutateAsync({ id: douleur.id, jour, ...note });
      else await declarer.mutateAsync({ nom: nom.trim(), zones, jour, ...note });
      choixDuKine.apresLeSignalement(onFermer);
    } catch (e) {
      setErreur(t(e instanceof NoteEchouee ? 'douleurs.noteEchouee' : 'douleurs.envoiEchoue'));
    }
  };

  return (
    <>
      <Volet ouvert={ouvert} onFermer={onFermer} haute titre={t('seanceAthlete.gene')} petit={ligne.name}>
        <div className="defile">
          <div className="q">{t('seanceAthlete.ouAsTuMal')}</div>
          <div className="corps">
            <FigureDuCorps choisies={zones} suivies={intensitesParZone(vivantes)}
                           onChoisir={code => setZones(z => basculer(z, code))}
                           nomChoisi={zones.length ? nomDesZones(zones, t) : null} petite />
          </div>
          <div className="q">{t('seanceAthlete.combienSur10')}</div>
          <div className="pave" role="radiogroup" aria-label={t('seanceAthlete.combienSur10')}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
              <button key={n} type="button" role="radio" aria-checked={intensite === n}
                      className={`touche${intensite === n ? ' choisie' : ''}`} onClick={() => setIntensite(n)}>{n}</button>
            ))}
          </div>
          {zones.length > 0 && (
            <>
              <div className="q" id={`${idNom}-r`}>{t('seanceAthlete.rattacherA')}</div>
              <div className="choix" role="radiogroup" aria-labelledby={`${idNom}-r`}>
                {candidates.map(d => (
                  <button key={d.id} type="button" role="radio" aria-checked={choix === d.id}
                          className={`c${choix === d.id ? ' oui' : ''}`} onClick={() => setChoix(d.id)}>
                    <span className="rond" />{d.nom}<small>{t('seanceAthlete.noteeNFois', { count: d.logs })}</small>
                  </button>
                ))}
                <button type="button" role="radio" aria-checked={choix === 'nouvelle'}
                        className={`c${choix === 'nouvelle' ? ' oui' : ''}`} onClick={() => setChoix('nouvelle')}>
                  <span className="rond" />{t('seanceAthlete.uneNouvelleGene')}
                </button>
              </div>
              {!douleur && (
                <>
                  <label className="q" htmlFor={idNom} style={{ display: 'block' }}>{t('seanceAthlete.nomDeLaGene')}</label>
                  <input id={idNom} className="champ" value={nom} onChange={e => setNom(e.target.value)}
                         placeholder={nomDesZones(zones, t)} />
                </>
              )}
            </>
          )}
        </div>
        <div className="bas">
          {erreur && <p className="erreur-volet" role="alert" style={{ marginTop: 0, marginBottom: 10 }}>{erreur}</p>}
          <button type="button" className="bouton principal" disabled={!pret || occupe} onClick={() => void enregistrer()}>
            {t('seanceAthlete.enregistrerIntensite', { n: intensite })}
          </button>
        </div>
      </Volet>
      {choixDuKine.feuille}
    </>
  );
}

/* ── Les gestes de la ligne ──────────────────────────────────────────────── */

export type GesteDeLaLigne = 'reps' | 'weight' | 'repos' | 'gene' | 'mot';

/** LE MENU « ⋯ » : les gestes rares de la ligne, chacun avec sa valeur, à un
 *  toucher de son volet. Le RPE et l'historique restent sur la carte.
 *
 *  Corriger reps et charge n'y figure que pour la ligne ENTIÈRE : notée série
 *  par série, chaque chiffre se corrige dans sa série. */
export function VoletGestes({ ouvert, onFermer, ligne, gene, onChoisir }: {
  ouvert: boolean; onFermer: () => void; ligne: ExerciseEditing; gene: boolean;
  onChoisir: (geste: GesteDeLaLigne) => void;
}) {
  const { t } = useTranslation();
  const parSerie = ligne.repsDoneBySet.length > 0 || ligne.weightDoneBySet.length > 0;
  const lu = (fait: string | null | undefined, prevu: string | null | undefined, unite = '') => {
    const f = (fait ?? '').trim();
    const p = (prevu ?? '').trim();
    if (f) return <b>{f}{unite}</b>;
    return p ? <>{t('seanceAthlete.prevuCourt')} <b>{p}{unite}</b></> : null;
  };
  const repos = parseSeconds(ligne.restActual);
  const mot = (ligne.athleteFeedback ?? '').trim();
  const lignes: { geste: GesteDeLaLigne; icone: React.ReactNode; libelle: string; valeur: React.ReactNode; classe?: string; inactif?: boolean }[] = [];
  if (!parSerie && ((ligne.reps ?? '').trim() || (ligne.repsDone ?? '').trim())) {
    lignes.push({ geste: 'reps', icone: <Repetitions />, libelle: t('seanceAthlete.repsReelles'), valeur: lu(ligne.repsDone, ligne.reps) });
  }
  if (!parSerie && ((ligne.weight ?? '').trim() || (ligne.weightDone ?? '').trim())) {
    lignes.push({ geste: 'weight', icone: <Disques />, libelle: t('seanceAthlete.chargeReelle'), valeur: lu(ligne.weightDone, ligne.weight, ' kg') });
  }
  lignes.push({ geste: 'repos', icone: <Sablier />, libelle: t('seanceAthlete.reposPris'), valeur: repos > 0 ? <b>{enMinutes(repos)}</b> : null });
  lignes.push({ geste: 'gene', icone: <PointDeGene />, libelle: t('seanceAthlete.gene'), classe: 'gene', inactif: !ligne.id,
                valeur: gene ? t('seanceAthlete.geneNotee') : null });
  lignes.push({ geste: 'mot', icone: <Bulle />, libelle: t('seanceAthlete.unMotAuCoach'), valeur: mot ? t('seanceAthlete.motLaisse') : null });
  return (
    <Volet ouvert={ouvert} onFermer={onFermer} titre={ligne.name || t('seanceAthlete.autresGestes')}>
      <div className="gestes-liste">
        {lignes.map(l => (
          <button key={l.geste} type="button" className={`l${l.classe ? ` ${l.classe}` : ''}`} disabled={l.inactif}
                  onClick={() => onChoisir(l.geste)}>
            {l.icone}<span className="lib">{l.libelle}</span>{l.valeur && <span className="v">{l.valeur}</span>}
          </button>
        ))}
      </div>
    </Volet>
  );
}

/* ── Un mot ───────────────────────────────────────────────────────────────── */

export function VoletMot({ ouvert, onFermer, ligne, onEnregistrer }: {
  ouvert: boolean; onFermer: () => void; ligne: ExerciseEditing; onEnregistrer: (mot: string) => void;
}) {
  const { t } = useTranslation();
  const [mot, setMot] = useState(ligne.athleteFeedback ?? '');
  useEffect(() => { if (ouvert) setMot(ligne.athleteFeedback ?? ''); }, [ouvert]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Volet ouvert={ouvert} onFermer={onFermer} titre={t('seanceAthlete.unMot')} petit={ligne.name}
           decrit={t('seanceAthlete.tonCoachLeLira')}>
      <textarea className="champ" value={mot} onChange={e => setMot(e.target.value)} aria-label={t('seanceAthlete.unMot')}
                maxLength={2000} />
      <div className="bas">
        <button type="button" className="bouton principal"
                onClick={() => { onEnregistrer(mot.trim()); onFermer(); }}>{t('seanceAthlete.enregistrer')}</button>
      </div>
    </Volet>
  );
}

/* ── Un chiffre, au pavé ─────────────────────────────────────────────────── */

/** Neuf touches et « autre » : le pavé numérique ne s'ouvre que sur demande. */
function Pave({ touches, choisie, onChoisir, lire = (v: string) => v, petite = false, autre, onAutre }: {
  touches: string[]; choisie: string; onChoisir: (v: string) => void; lire?: (v: string) => string;
  petite?: boolean; autre: boolean; onAutre: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="pave">
      {touches.map(v => (
        <button key={v} type="button" aria-pressed={!autre && choisie === v}
                className={`touche${petite ? ' petite' : ''}${!autre && choisie === v ? ' choisie' : ''}`}
                onClick={() => onChoisir(v)}>{lire(v)}</button>
      ))}
      <button type="button" aria-pressed={autre} className={`touche${petite ? ' petite' : ''}${autre ? ' choisie' : ''}`}
              onClick={onAutre}>{t('seanceAthlete.autre')}</button>
    </div>
  );
}

/** LE REPOS PRIS, centré sur le prescrit ; le minuteur, s'il a tourné, le
 *  pré-remplit. */
export function VoletRepos({ ouvert, onFermer, ligne, prescrit, mesure, onEnregistrer }: {
  ouvert: boolean; onFermer: () => void; ligne: ExerciseEditing; prescrit: number; mesure: number | null;
  onEnregistrer: (secondes: number | null) => void;
}) {
  const { t } = useTranslation();
  const dejaPris = parseSeconds(ligne.restActual) || null;
  const depart = mesure ?? dejaPris ?? (prescrit || null);
  const [choisi, setChoisi] = useState<number | null>(depart);
  const [autre, setAutre] = useState(false);
  const [saisie, setSaisie] = useState('');
  useEffect(() => { if (ouvert) { setChoisi(depart); setAutre(false); setSaisie(''); } }, [ouvert]); // eslint-disable-line react-hooks/exhaustive-deps
  const touches = touchesDuRepos(prescrit, mesure ?? dejaPris).map(String);
  const valeur = autre ? (parseSeconds(saisie.replace(/['’]/, ':')) || Number(saisie) * 60 || null) : choisi;
  const decrit = [prescrit ? t('seanceAthlete.prescrit', { duree: enMinutes(prescrit) }) : null,
                  mesure ? t('seanceAthlete.leChronoACompte', { duree: enMinutes(mesure) }) : null].filter(Boolean).join(' ');
  return (
    <Volet ouvert={ouvert} onFermer={onFermer} titre={t('seanceAthlete.reposPris')} petit={ligne.name}
           decrit={decrit || undefined}>
      <Pave touches={touches} choisie={String(choisi ?? '')} petite lire={v => enMinutes(Number(v))}
            onChoisir={v => { setAutre(false); setChoisi(Number(v)); }} autre={autre} onAutre={() => setAutre(true)} />
      {autre && (
        <input className="champ" style={{ marginTop: 10 }} inputMode="decimal" autoFocus value={saisie}
               onChange={e => setSaisie(e.target.value)} placeholder="3:40" aria-label={t('seanceAthlete.reposPris')} />
      )}
      <div className="bas">
        <button type="button" className="bouton principal" disabled={!valeur}
                onClick={() => { onEnregistrer(valeur); onFermer(); }}>
          {valeur ? t('seanceAthlete.enregistrerValeur', { valeur: enMinutes(valeur) }) : t('seanceAthlete.enregistrer')}
        </button>
      </div>
    </Volet>
  );
}

/** CORRIGER UN CHIFFRE DE LA PRESCRIPTION — les reps ou la charge, d'un toucher. */
export function VoletValeur({ ouvert, onFermer, titre, petit, touches, valeur, unite, onEnregistrer }: {
  ouvert: boolean; onFermer: () => void; titre: string; petit?: string; touches: string[]; valeur: string;
  unite?: string; onEnregistrer: (v: string) => void;
}) {
  const { t } = useTranslation();
  const [choisie, setChoisie] = useState(valeur);
  const [autre, setAutre] = useState(false);
  const [saisie, setSaisie] = useState('');
  useEffect(() => { if (ouvert) { setChoisie(valeur); setAutre(!touches.includes(valeur) && valeur !== ''); setSaisie(valeur); } }, [ouvert]); // eslint-disable-line react-hooks/exhaustive-deps
  const finale = (autre ? saisie : choisie).trim().replace(',', '.');
  return (
    <Volet ouvert={ouvert} onFermer={onFermer} titre={titre} petit={petit}>
      <div style={{ marginTop: 14 }}>
        <Pave touches={touches} choisie={choisie} onChoisir={v => { setAutre(false); setChoisie(v); }}
              autre={autre} onAutre={() => setAutre(true)} />
      </div>
      {autre && (
        <input className="champ" style={{ marginTop: 10 }} inputMode="decimal" autoFocus value={saisie}
               onChange={e => setSaisie(e.target.value)} aria-label={titre} />
      )}
      <div className="bas">
        <button type="button" className="bouton principal" disabled={!finale}
                onClick={() => { onEnregistrer(finale); onFermer(); }}>
          {t('seanceAthlete.enregistrerValeur', { valeur: unite ? `${finale} ${unite}` : finale })}
        </button>
      </div>
    </Volet>
  );
}

/* ── Historique ──────────────────────────────────────────────────────────── */

/** LE BLOC SEMAINE PAR SEMAINE — et seulement ici (« Volet seul », 15/12). Les
 *  chiffres ou la courbe, dans le style que la personne choisit depuis le volet. */
export function VoletHistorique({ ouvert, onFermer, session, exerciseIndex, blockWeeks, semaineCourante }: {
  ouvert: boolean; onFermer: () => void; session: SessionEditing; exerciseIndex: number;
  blockWeeks: WeekEditing[]; semaineCourante: number;
}) {
  const { t } = useTranslation();
  const [vue, setVue] = useState<'chiffres' | 'courbe'>('chiffres');
  const [choix, setChoix] = useState(false);
  const { style, choisir } = usePreferenceStyleHistorique();
  useEffect(() => { if (!ouvert) setChoix(false); }, [ouvert]);
  const ligne = session.exercises[exerciseIndex];
  const semaines = ouvert ? historiqueDuVolet(session, exerciseIndex, blockWeeks, semaineCourante) : [];
  return (
    <Volet ouvert={ouvert} onFermer={onFermer} haute={semaines.length > 0} titre={ligne?.name ?? ''}
           petit={afficherVariantes(ligne?.variant) || undefined} classe={`hs hs-${style}`}
           action={semaines.length > 0 && <BoutonStyle ouvert={choix} onBasculer={() => setChoix(o => !o)} />}>
      {semaines.length === 0 ? (
        <div className="vide-etat">
          <Calendrier />
          <p><b>{t('seanceAthlete.premiereFois')}</b><br />{t('seanceAthlete.chaqueSemaineNotee')}</p>
        </div>
      ) : (
        <>
          {choix && <ChoixDuStyle style={style} onChoisir={choisir} />}
          <div className="hs-seg" role="tablist">
            {(['chiffres', 'courbe'] as const).map(v => (
              <button key={v} type="button" role="tab" aria-selected={vue === v} className={vue === v ? 'ici' : undefined}
                      onClick={() => setVue(v)}>{t(`seanceAthlete.voletHistorique.${v}`)}</button>
            ))}
          </div>
          <div className="defile hs-corps">
            {vue === 'chiffres' ? <Chiffres semaines={semaines} style={style} /> : (
              <>
                <Courbe semaines={semaines} style={style} />
                <Lecture semaines={semaines} />
              </>
            )}
          </div>
        </>
      )}
    </Volet>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Play, Upload } from 'lucide-react';

import { api } from '@/api/client';
import type { BilanLectureVideo, BilanResultat, BilanVideo } from '@/api/types';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { isFirebaseConfigured } from '@/firebase';
import {
  annulerEnvoi, cleEnvoi, lancerEnvoi, useEnvoisVideo, type Envoi, type Vue,
} from '@/lib/envois-video';
import { toastSaveError } from '@/lib/save-error';
import { cn } from '@/lib/utils';

/** LES VIDÉOS DE L'ATHLÈTE SUR UN TEST — une par angle demandé.
 *
 *  ⚠️ LES ANGLES VIENNENT DE L'INSTANTANÉ DU RÉSULTAT (`vues`) : brokkr refuse une
 *  vidéo sous un angle que le test ne demande pas, l'écran n'en propose donc pas.
 *
 *  ⚠️ ON ENVOIE UN FICHIER, ON NE FILME PAS ICI. Et l'envoi ne bloque rien : il
 *  vit dans `envois-video`, hors de ce composant, pour survivre au changement de
 *  test. Ce composant ne fait que le montrer.
 *
 *  ⚠️ L'ADRESSE D'UNE VIDÉO SE DEMANDE AU MOMENT DE LA REGARDER. Le bilan n'en
 *  porte aucune : elles sont signées et courtes, une par une. */

const isMock = !isFirebaseConfigured;
const VITESSES = [0.25, 0.5, 1] as const;
// Une image d'une vidéo de téléphone : 30 par seconde dans le cas courant.
const UNE_IMAGE = 1 / 30;

function poids(octets: number, langue: string): string {
  const mo = octets / 1_000_000;
  const nombre = (n: number, d: number) =>
    n.toLocaleString(langue, { maximumFractionDigits: d });
  return mo >= 1000 ? `${nombre(mo / 1000, 1)} Go` : `${nombre(mo, mo < 10 ? 1 : 0)} Mo`;
}

interface Contexte { athleteId: string; bilanId: string }

const base = (c: Contexte, resultatId: string) =>
  `/athletes/${c.athleteId}/bilans/${c.bilanId}/resultats/${resultatId}/videos`;

/** L'adresse de lecture d'une vidéo — signée, courte, demandée une fois.
 *
 *  ⚠️ LA MÊME CLÉ POUR LE LECTEUR ET LA VIGNETTE : une vidéo ne coûte qu'UNE
 *  signature, qu'on la regarde en grand, en aperçu, ou les deux. */
function useLecture(contexte: Contexte, resultatId: string, video: BilanVideo) {
  return useQuery<BilanLectureVideo>({
    queryKey: ['bilan-video-lecture', video.id, video.envoyeeLe],
    queryFn: () => (isMock
      ? Promise.resolve({ url: '' })
      : api.get<BilanLectureVideo>(`${base(contexte, resultatId)}/${video.id}/lecture`)),
    // L'adresse vaut deux heures : on la redemande avant, jamais après.
    staleTime: 90 * 60_000,
    gcTime: 90 * 60_000,
    retry: false,
  });
}

/** L'aperçu d'une vidéo arrivée : sa première image, sans commandes.
 *
 *  `#t=0.1` demande au navigateur d'afficher une image plutôt qu'un cadre noir ;
 *  `preload="metadata"` s'en tient là — la vidéo ne se charge qu'en grand. */
function Apercu({ contexte, resultatId, video }: {
  contexte: Contexte; resultatId: string; video: BilanVideo;
}) {
  const { data } = useLecture(contexte, resultatId, video);
  if (!data?.url) {
    return <span className="grid h-full w-full place-items-center bg-black"><Play className="h-5 w-5 text-muted-foreground" aria-hidden /></span>;
  }
  return (
    <video src={`${data.url}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1}
           className="pointer-events-none h-full w-full bg-black object-cover" />
  );
}

/** Le lecteur : la vidéo, le ralenti, l'image par image.
 *
 *  ⚠️ LES COMMANDES NATIVES FONT LE GROS DU TRAVAIL (lecture, position, plein
 *  écran) : chaque navigateur a les siennes, et elles marchent au doigt. On
 *  n'ajoute que ce qu'elles n'ont pas et qu'un kiné cherche — ralentir, et
 *  avancer d'une image. */
function Lecteur({ contexte, resultatId, video }: {
  contexte: Contexte; resultatId: string; video: BilanVideo;
}) {
  const { t } = useTranslation();
  const ecran = useRef<HTMLVideoElement>(null);
  const [vitesse, setVitesse] = useState<number>(1);

  const { data, isError } = useLecture(contexte, resultatId, video);

  // ⚠️ LA VITESSE SE REPOSE À CHAQUE VIDÉO : un `<video>` neuf repart à 1×, et
  // le bouton allumé mentirait.
  useEffect(() => {
    if (ecran.current) ecran.current.playbackRate = vitesse;
  }, [vitesse, data?.url]);

  const dUneImage = (sens: 1 | -1) => {
    const v = ecran.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, v.currentTime + sens * UNE_IMAGE);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-black">
      {data?.url ? (
        <video
          ref={ecran}
          key={data.url}
          src={data.url}
          controls
          playsInline
          preload="metadata"
          // ⚠️ PAS DE FORMAT IMPOSÉ. Un téléphone filme en hauteur : dans un
          // cadre 16:9, la vidéo n'occupait qu'un tiers de la largeur.
          className="mx-auto max-h-[70vh] min-h-48 w-full bg-black object-contain"
        />
      ) : (
        <div className="grid aspect-video w-full place-items-center px-4 text-center text-sm text-muted-foreground">
          {isError ? t('bilan.videoIllisible')
            : isMock ? t('bilan.videoDeLaMaquette', { vue: t(`bilan.vue.${video.vue}`) })
              : t('common.loading')}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-card px-2 py-2">
        <button type="button" onClick={() => dUneImage(-1)}
                aria-label={t('bilan.imagePrecedente')}
                className="grid h-11 w-11 place-items-center rounded-md border border-border text-foreground hover:bg-accent">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => dUneImage(1)}
                aria-label={t('bilan.imageSuivante')}
                className="grid h-11 w-11 place-items-center rounded-md border border-border text-foreground hover:bg-accent">
          <ChevronRight className="h-4 w-4" />
        </button>
        <span className="text-xs text-muted-foreground">{t('bilan.imageParImage')}</span>
        <div role="group" aria-label={t('bilan.vitesse')}
             className="ml-auto flex overflow-hidden rounded-md border border-border">
          {VITESSES.map(v => (
            <button key={v} type="button" aria-pressed={vitesse === v}
                    onClick={() => setVitesse(v)}
                    className={cn(
                      'h-11 px-3 font-mono text-xs tabular-nums',
                      vitesse === v
                        ? 'bg-primary/15 font-medium text-primary'
                        : 'text-muted-foreground hover:bg-accent',
                    )}>
              {v.toLocaleString(undefined)}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ChoisirUneVideo({ libelle, principal = false, onChoisir }: {
  libelle: string; principal?: boolean; onChoisir: (fichier: File) => void;
}) {
  const champ = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" onClick={() => champ.current?.click()}
              className={cn(
                'inline-flex h-11 items-center gap-2 rounded-md px-3 text-sm',
                principal
                  ? 'border border-primary font-semibold text-primary hover:bg-primary/10'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}>
        {principal && <Upload className="h-4 w-4" />}
        {libelle}
      </button>
      <input ref={champ} type="file" accept="video/*" className="hidden"
             onChange={e => {
               const fichier = e.target.files?.[0];
               e.target.value = '';
               if (fichier) onChoisir(fichier);
             }} />
    </>
  );
}

type Etat = 'arrivee' | 'envoi' | 'echec' | 'vide';

/** L'état d'un angle, d'un seul mot.
 *
 *  ⚠️ DEUX FAÇONS DE NE PAS ÊTRE ARRIVÉE, UN SEUL ÉTAT : l'envoi a échoué sous nos
 *  yeux, ou la ligne dit « annoncée » sans qu'aucun envoi ne tourne (onglet fermé
 *  en route). Dans les deux cas le fichier n'est pas là, et le seul geste utile
 *  est de le choisir à nouveau. */
function etatDe(video: BilanVideo | undefined, envoi: Envoi | undefined): Etat {
  if (envoi?.etat === 'en_cours') return 'envoi';
  if (envoi?.etat === 'echec' || (video && !video.envoyeeLe)) return 'echec';
  return video?.envoyeeLe ? 'arrivee' : 'vide';
}

function Marque({ etat, part }: { etat: Etat; part: number }) {
  if (etat === 'arrivee') return <Check className="h-3.5 w-3.5 text-success" aria-hidden />;
  if (etat === 'echec') return <AlertTriangle className="h-3.5 w-3.5 text-destructive" aria-hidden />;
  if (etat === 'envoi') {
    return <span className="font-mono text-[11px] tabular-nums">{Math.round(part * 100)} %</span>;
  }
  return null;
}

export function VideosDuTest({ athleteId, bilanId, resultat, lecture }: {
  athleteId: string;
  bilanId: string;
  resultat: BilanResultat;
  lecture: boolean;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const envois = useEnvoisVideo();
  const contexte = { athleteId, bilanId };

  const angles = resultat.vues.map(vue => {
    const video = resultat.videos.find(v => v.vue === vue);
    const envoi = envois.find(e => e.cle === cleEnvoi(resultat.id, vue));
    return {
      vue, video, envoi,
      etat: etatDe(video, envoi),
      part: envoi?.total ? envoi.envoye / envoi.total : 0,
    };
  });
  const arrivees = angles.filter(a => a.etat === 'arrivee').length;

  // ⚠️ UN ANGLE À LA FOIS. Le lecteur et trois cartes empilées faisaient quatre
  // blocs pour une seule question — « où en est cet angle ? ». Les onglets
  // disent l'état des trois d'un coup d'œil, et le cadre dessous ne montre que
  // celui qu'on regarde : sa vidéo, son envoi, ou l'invitation à l'envoyer.
  // À l'ouverture : le premier angle qui a une vidéo, sinon le premier.
  const [choisi, setChoisi] = useState<Vue | null>(null);
  const [survol, setSurvol] = useState(false);
  const courant = angles.find(a => a.vue === choisi)
    ?? angles.find(a => a.etat === 'arrivee')
    ?? angles[0];

  if (!courant) return null;
  const nomDeLAngle = t(`bilan.vue.${courant.vue}`);

  const envoyer = (fichier: File) => {
    setChoisi(courant.vue);
    lancerEnvoi({
      ...contexte, resultatId: resultat.id, vue: courant.vue, libelle: resultat.testLibelle,
    }, fichier, qc);
  };

  const retirer = () => void (async () => {
    annulerEnvoi(cleEnvoi(resultat.id, courant.vue));
    const { video } = courant;
    if (!video) return;
    if (video.envoyeeLe && !await confirm({
      title: t('bilan.retirerLaVideo', { vue: nomDeLAngle }),
      description: t('bilan.ellePartDefinitivement'),
    })) return;
    try {
      if (!isMock) await api.delete<void>(`${base(contexte, resultat.id)}/${video.id}`);
      await qc.invalidateQueries({ queryKey: ['bilan', athleteId, bilanId] });
    } catch (e) {
      toastSaveError(e);
    }
  })();

  const discret = 'h-11 rounded-md px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground';

  return (
    <section className="flex flex-col gap-2" aria-label={t('bilan.videos')}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t('bilan.videos')}
        </h3>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {arrivees} / {angles.length}
        </span>
      </div>

      {courant.etat === 'arrivee' && courant.video && (
        <>
          <Lecteur contexte={contexte} resultatId={resultat.id} video={courant.video} />
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <p className="text-xs text-muted-foreground">
              {angles.length === 1 && <>{nomDeLAngle} · </>}
              {t('bilan.envoyeeLe', {
                date: new Date(courant.video.envoyeeLe!).toLocaleDateString(i18n.language,
                  { day: 'numeric', month: 'long' }),
              })}
              {courant.video.taille != null && <> · {poids(courant.video.taille, i18n.language)}</>}
            </p>
            {/* Remplacer et retirer restent DISCRETS : on vient ici regarder. */}
            {!lecture && (
              <div className="flex">
                <ChoisirUneVideo libelle={t('bilan.remplacer')} onChoisir={envoyer} />
                <button type="button" onClick={retirer} className={discret}>{t('bilan.retirer')}</button>
              </div>
            )}
          </div>
        </>
      )}

      {courant.etat === 'envoi' && courant.envoi && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-foreground">
              {t('bilan.envoiEnCours')} · <span className="font-mono tabular-nums">{Math.round(courant.part * 100)} %</span>
            </span>
            <button type="button" onClick={() => annulerEnvoi(courant.envoi!.cle)} className={discret}>
              {t('common.cancel')}
            </button>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100}
               aria-valuenow={Math.round(courant.part * 100)}
               aria-label={t('bilan.envoiDeLaVideo', { vue: nomDeLAngle })}
               className="h-1.5 overflow-hidden rounded-full bg-border">
            <div className="h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-ui"
                 style={{ transform: `scaleX(${courant.part})` }} />
          </div>
          <p className="text-xs text-muted-foreground">
            {t('bilan.surTotal', {
              fait: poids(courant.envoi.envoye, i18n.language),
              total: poids(courant.envoi.total, i18n.language),
            })} · {t('bilan.tuPeuxContinuer')}
          </p>
        </div>
      )}

      {courant.etat === 'echec' && (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-destructive/50 bg-card p-4">
          <p className="text-sm text-foreground">{t('bilan.envoiInterrompu')}</p>
          {!lecture && (
            <div className="flex flex-wrap gap-2">
              <ChoisirUneVideo libelle={t('bilan.choisirANouveau')} principal onChoisir={envoyer} />
              <button type="button" onClick={retirer} className={discret}>{t('bilan.retirer')}</button>
            </div>
          )}
        </div>
      )}

      {courant.etat === 'vide' && (lecture ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          {t('bilan.pasDeVideo')}
        </p>
      ) : (
        <div
          onDragOver={e => { e.preventDefault(); setSurvol(true); }}
          onDragLeave={() => setSurvol(false)}
          onDrop={e => {
            e.preventDefault();
            setSurvol(false);
            const fichier = [...e.dataTransfer.files].find(f => f.type.startsWith('video/'));
            if (fichier) envoyer(fichier);
          }}
          className={cn(
            'flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center',
            survol ? 'border-primary bg-primary/5' : 'border-border',
          )}
        >
          <ChoisirUneVideo
            libelle={t('bilan.choisirLaVideoDe', { vue: nomDeLAngle.toLowerCase() })}
            principal onChoisir={envoyer} />
          <p className="text-xs text-muted-foreground">{t('bilan.videosSansLimite')}</p>
        </div>
      ))}

      {/* ⚠️ UN APERÇU PAR ANGLE, sous la vidéo en grand — la même forme que les
          photos de démonstration : une grande, les autres en bande. Trois vidéos
          envoyées se voient toutes les trois ; un angle sans vidéo dit son état
          à la même place (à envoyer, en cours, interrompu). */}
      {angles.length > 1 && (
        <div role="tablist" aria-label={t('bilan.angleDeLaVideo')}
             className="grid auto-cols-fr grid-flow-col gap-2">
          {angles.map(a => {
            const actif = a.vue === courant.vue;
            return (
              <button key={a.vue} type="button" role="tab" aria-selected={actif}
                      onClick={() => setChoisi(a.vue)}
                      className={cn(
                        'relative flex aspect-[3/4] flex-col overflow-hidden rounded-lg border-2 text-muted-foreground transition-colors',
                        actif ? 'border-primary' : 'border-border hover:border-primary/50',
                        a.etat !== 'arrivee' && 'border-dashed',
                      )}>
                <span className="grid min-h-0 flex-1 place-items-center">
                  {a.etat === 'arrivee' && a.video
                    ? <Apercu contexte={contexte} resultatId={resultat.id} video={a.video} />
                    : a.etat === 'vide' && <Upload className="h-5 w-5" aria-hidden />}
                </span>
                <span className={cn(
                  'flex items-center justify-center gap-1.5 bg-card px-1 py-1.5 text-xs',
                  actif ? 'font-semibold text-foreground' : 'text-muted-foreground',
                )}>
                  {t(`bilan.vue.${a.vue}`)}
                  <Marque etat={a.etat} part={a.part} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

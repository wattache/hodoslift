import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Check, ChevronLeft, ChevronRight, Play, Upload, X,
} from 'lucide-react';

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

  const { data, isError } = useQuery<BilanLectureVideo>({
    queryKey: ['bilan-video-lecture', video.id, video.envoyeeLe],
    queryFn: () => (isMock
      ? Promise.resolve({ url: '' })
      : api.get<BilanLectureVideo>(`${base(contexte, resultatId)}/${video.id}/lecture`)),
    // L'adresse vaut deux heures : on la redemande avant, jamais après.
    staleTime: 90 * 60_000,
    gcTime: 90 * 60_000,
    retry: false,
  });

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
          className="aspect-video w-full bg-black"
        />
      ) : (
        <div className="grid aspect-video w-full place-items-center px-4 text-center text-sm text-muted-foreground">
          {isError ? t('bilan.videoIllisible')
            : isMock ? t('bilan.videoDeLaMaquette', { vue: t(`bilan.vue.${video.vue}`) })
              : t('common.loading')}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-card px-3 py-2">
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
                  : 'border border-border text-muted-foreground hover:bg-accent',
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

function UnAngle({ vue, video, envoi, lecture, regardee, onRegarder, onChoisir, onRetirer }: {
  vue: Vue;
  video: BilanVideo | undefined;
  envoi: Envoi | undefined;
  lecture: boolean;
  regardee: boolean;
  onRegarder: () => void;
  onChoisir: (fichier: File) => void;
  onRetirer: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [survol, setSurvol] = useState(false);
  const titre = <span className="text-base font-semibold text-foreground">{t(`bilan.vue.${vue}`)}</span>;
  const cadre = 'flex flex-col gap-2 rounded-xl border bg-card p-3';

  if (envoi?.etat === 'en_cours') {
    const part = envoi.total ? envoi.envoye / envoi.total : 0;
    return (
      <div className={cn(cadre, 'border-border')}>
        <div className="flex items-center justify-between gap-3">
          {titre}
          <button type="button" onClick={() => annulerEnvoi(envoi.cle)}
                  className="h-11 rounded-md px-3 text-sm text-muted-foreground hover:bg-accent">
            {t('common.cancel')}
          </button>
        </div>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100}
             aria-valuenow={Math.round(part * 100)}
             aria-label={t('bilan.envoiDeLaVideo', { vue: t(`bilan.vue.${vue}`) })}
             className="h-1.5 overflow-hidden rounded-full bg-border">
          <div className="h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-ui"
               style={{ transform: `scaleX(${part})` }} />
        </div>
        <p className="text-xs text-muted-foreground">
          {t('bilan.envoiEnCours')} ·{' '}
          <span className="font-mono tabular-nums text-foreground">{Math.round(part * 100)} %</span>
          {' '}· {t('bilan.surTotal', {
            fait: poids(envoi.envoye, i18n.language), total: poids(envoi.total, i18n.language),
          })}
        </p>
      </div>
    );
  }

  // ⚠️ DEUX FAÇONS DE NE PAS ÊTRE ARRIVÉE, UN SEUL MESSAGE : l'envoi a échoué
  // sous nos yeux, ou la ligne dit « annoncée » sans qu'aucun envoi ne tourne
  // (onglet fermé en route). Dans les deux cas le fichier n'est pas là, et le
  // seul geste utile est de le choisir à nouveau.
  if (envoi?.etat === 'echec' || (video && !video.envoyeeLe)) {
    return (
      <div className={cn(cadre, 'border-destructive/50')}>
        <div className="flex items-center gap-2">
          {titre}
          <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden />
        </div>
        <p className="text-sm text-muted-foreground">{t('bilan.envoiInterrompu')}</p>
        {!lecture && (
          <div className="flex flex-wrap gap-2">
            <ChoisirUneVideo libelle={t('bilan.choisirANouveau')} principal onChoisir={onChoisir} />
            <button type="button" onClick={onRetirer}
                    className="h-11 rounded-md border border-border px-3 text-sm text-muted-foreground hover:bg-accent">
              {t('bilan.retirer')}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (video?.envoyeeLe) {
    return (
      <div className={cn(cadre, regardee ? 'border-primary/60' : 'border-border')}>
        <div className="flex items-center gap-2">
          {titre}
          <Check className="h-4 w-4 text-success" aria-label={t('bilan.envoyee')} />
        </div>
        <p className="text-xs text-muted-foreground">
          {t('bilan.envoyeeLe', {
            date: new Date(video.envoyeeLe).toLocaleDateString(i18n.language,
              { day: 'numeric', month: 'long' }),
          })}
          {video.taille != null && <> · {poids(video.taille, i18n.language)}</>}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onRegarder} aria-pressed={regardee}
                  className="inline-flex h-11 items-center gap-2 rounded-md border border-border px-3 text-sm text-foreground hover:bg-accent">
            <Play className="h-4 w-4" /> {t('bilan.regarder')}
          </button>
          {!lecture && (
            <>
              <ChoisirUneVideo libelle={t('bilan.remplacer')} onChoisir={onChoisir} />
              <button type="button" onClick={onRetirer} aria-label={t('bilan.retirerLaVideo', { vue: t(`bilan.vue.${vue}`) })}
                      className="grid h-11 w-11 place-items-center rounded-md border border-border text-muted-foreground hover:bg-destructive/15 hover:text-destructive">
                <X className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (lecture) {
    return (
      <div className={cn(cadre, 'border-dashed border-border')}>
        {titre}
        <p className="text-sm text-muted-foreground">{t('bilan.pasDeVideo')}</p>
      </div>
    );
  }

  return (
    <div
      onDragOver={e => { e.preventDefault(); setSurvol(true); }}
      onDragLeave={() => setSurvol(false)}
      onDrop={e => {
        e.preventDefault();
        setSurvol(false);
        const fichier = [...e.dataTransfer.files].find(f => f.type.startsWith('video/'));
        if (fichier) onChoisir(fichier);
      }}
      className={cn(cadre, 'items-start border-dashed', survol ? 'border-primary bg-primary/5' : 'border-border')}
    >
      {titre}
      <p className="text-sm text-muted-foreground">{t('bilan.deposerUneVideo')}</p>
      <ChoisirUneVideo libelle={t('bilan.choisirUneVideo')} principal onChoisir={onChoisir} />
    </div>
  );
}

export function VideosDuTest({ athleteId, bilanId, resultat, lecture, ouvrirLaPremiere }: {
  athleteId: string;
  bilanId: string;
  resultat: BilanResultat;
  lecture: boolean;
  /** Le kiné vient pour REGARDER : la première vidéo arrivée s'ouvre d'elle-même. */
  ouvrirLaPremiere: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const envois = useEnvoisVideo();
  const contexte = { athleteId, bilanId };

  const arrivees = resultat.videos.filter(v => v.envoyeeLe);
  const [choisie, setChoisie] = useState<string | null>(null);
  const regardee = arrivees.find(v => v.id === choisie)
    ?? (ouvrirLaPremiere ? arrivees[0] : undefined);

  if (resultat.vues.length === 0) return null;

  const envoyer = (vue: Vue, fichier: File) => {
    lancerEnvoi({ ...contexte, resultatId: resultat.id, vue, libelle: resultat.testLibelle },
      fichier, qc);
  };

  const retirer = (vue: Vue, video: BilanVideo | undefined) => void (async () => {
    annulerEnvoi(cleEnvoi(resultat.id, vue));
    if (!video) return;
    if (video.envoyeeLe && !await confirm({
      title: t('bilan.retirerLaVideo', { vue: t(`bilan.vue.${vue}`) }),
      description: t('bilan.ellePartDefinitivement'),
    })) return;
    try {
      if (!isMock) await api.delete<void>(`${base(contexte, resultat.id)}/${video.id}`);
      await qc.invalidateQueries({ queryKey: ['bilan', athleteId, bilanId] });
    } catch (e) {
      toastSaveError(e);
    }
  })();

  return (
    <section className="flex flex-col gap-3" aria-label={t('bilan.videos')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t('bilan.videos')}
        </h3>
        <span className="text-xs text-muted-foreground">
          {t('bilan.anglesDemandes', { count: resultat.vues.length })} · {t('bilan.videosArrivees', { count: arrivees.length })}
        </span>
      </div>

      {regardee && <Lecteur contexte={contexte} resultatId={resultat.id} video={regardee} />}

      <div className="flex flex-col gap-2">
        {resultat.vues.map(vue => {
          const video = resultat.videos.find(v => v.vue === vue);
          return (
            <UnAngle
              key={vue}
              vue={vue}
              video={video}
              envoi={envois.find(e => e.cle === cleEnvoi(resultat.id, vue))}
              lecture={lecture}
              regardee={regardee != null && regardee.id === video?.id}
              onRegarder={() => setChoisie(video?.id ?? null)}
              onChoisir={fichier => envoyer(vue, fichier)}
              onRetirer={() => retirer(vue, video)}
            />
          );
        })}
      </div>

      {!lecture && <p className="text-xs text-muted-foreground">{t('bilan.videosSansLimite')}</p>}
    </section>
  );
}

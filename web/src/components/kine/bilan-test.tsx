import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, ImageOff, Lock, Video,
} from 'lucide-react';

import type { BilanResultat } from '@/api/types';
import {
  RESSENTIS, coteDe, cotesCoches, estRenseigne, versNombre, versTexte,
} from './bilan-mesures';
import { VideosDuTest } from './bilan-videos';
import { cn } from '@/lib/utils';

/** UN TEST DU BILAN KINÉ, EN GRAND — et la liste qui mène de l'un à l'autre.
 *
 *  ⚠️ UN TEST À LA FOIS. Un bilan porte jusqu'à 32 tests ; déroulés ensemble, ils
 *  n'avaient de place que pour une vignette et une ligne de consigne. En n'en
 *  montrant qu'un, la photo de démonstration, la consigne et la vidéo de
 *  l'athlète tiennent à leur taille, et la liste à gauche garde la vue d'ensemble. */

function ChampMesure({ valeur, unite, onCommit, lecture, placeholder }: {
  valeur: number | null | undefined; unite: string;
  onCommit: (v: number | null) => void; lecture: boolean; placeholder?: string;
}) {
  const { t: traduire } = useTranslation();
  const [brouillon, setBrouillon] = useState<string | null>(null);
  const affiche = brouillon ?? versTexte(valeur);

  if (lecture) {
    return (
      <span className="font-mono text-sm tabular-nums text-foreground">
        {valeur == null ? <span className="text-muted-foreground">{traduire('suiviKine.nonFait')}</span> : `${valeur} ${unite}`}
      </span>
    );
  }
  return (
    <span className="inline-flex items-baseline gap-1">
      <input
        inputMode="decimal"
        value={affiche}
        placeholder={placeholder}
        onChange={e => setBrouillon(e.target.value)}
        onBlur={() => { if (brouillon !== null) { onCommit(versNombre(brouillon)); setBrouillon(null); } }}
        // `h-10` : la cible tactile minimale. Sur un téléphone, un champ de 28 px
        // se rate une fois sur trois — et ce formulaire se remplit debout, en salle.
        className="h-10 w-20 rounded-md border border-border bg-background px-2 text-right font-mono text-sm tabular-nums"
      />
      <span className="text-xs text-muted-foreground">{unite}</span>
    </span>
  );
}


const COTES = ['gauche', 'droite'] as const;

/** LES PHOTOS DE DÉMONSTRATION DU TEST (FRE-99) : une grande, les autres en bande.
 *
 *  ⚠️ ELLES VIENNENT DE L'INSTANTANÉ DU RÉSULTAT, jamais du modèle courant :
 *  c'est la consigne sous laquelle CE bilan a été passé (§3.1).
 *
 *  ⚠️ RATTACHÉES MAIS INAFFICHABLES : on le DIT, au lieu de ne rien montrer. Sans
 *  cette ligne, une clé expirée (FRE-104) ressemblerait à « ce test n'a pas
 *  d'image » — et personne ne signalerait jamais la panne. */
function Demonstration({ resultat }: { resultat: BilanResultat }) {
  const { t: traduire } = useTranslation();
  const [rang, setRang] = useState(0);

  const medias = resultat.medias;
  if (medias.length === 0) return null;
  const affichables = medias.filter(m => m.url);
  const manquantes = medias.length - affichables.length;
  const montree = affichables[Math.min(rang, affichables.length - 1)];
  const legende = (i: number) => affichables[i]?.legende
    ?? traduire('suiviKine.demonstrationN', { n: i + 1, libelle: resultat.testLibelle });

  return (
    <section className="flex flex-col gap-2" aria-label={traduire('bilan.demonstration')}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {traduire('bilan.demonstration')}
      </h3>
      {montree ? (
        <figure className="relative overflow-hidden rounded-xl border border-border bg-muted/40">
          <img src={montree.url!} alt={legende(affichables.indexOf(montree))}
               className="max-h-[70vh] w-full object-contain" />
          {affichables.length > 1 && (
            <figcaption className="absolute bottom-2 left-2 rounded-full bg-background/90 px-2.5 py-0.5 font-mono text-xs tabular-nums text-foreground">
              {affichables.indexOf(montree) + 1} / {affichables.length}
            </figcaption>
          )}
        </figure>
      ) : (
        <div className="grid aspect-[4/3] place-items-center rounded-xl border border-border bg-muted/40 text-muted-foreground">
          <ImageOff className="h-6 w-6" aria-hidden />
        </div>
      )}
      {affichables.length > 1 && (
        <div className="grid grid-cols-4 gap-2">
          {affichables.map((m, i) => (
            <button key={m.id} type="button" onClick={() => setRang(i)}
                    aria-pressed={m.id === montree?.id} aria-label={legende(i)}
                    className={cn(
                      'overflow-hidden rounded-lg border-2 transition-colors',
                      m.id === montree?.id ? 'border-primary' : 'border-transparent hover:border-border',
                    )}>
              <img src={m.url!} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {manquantes > 0 && (
        <p className="text-xs italic text-muted-foreground">
          {traduire('suiviKine.imagesIndisponibles', { count: manquantes })}
        </p>
      )}
    </section>
  );
}

/** ⚠️ LE RÉSULTAT SE SUFFIT : il porte l'INSTANTANÉ de ce qui lui a été demandé —
 *  libellé, consigne, ce qu'on recherche, unité, latéralité, charge, angles de
 *  vue, photos. L'écran affiche donc ce qui a été demandé À CE BILAN-LÀ, pas ce
 *  que le modèle dit aujourd'hui. C'est la garantie §3.1 rendue visible. */
export function TestEnGrand({
  athleteId, bilanId, resultat, rang, total, precedent, lecture, avant, apres, onAller, onEcrire,
}: {
  athleteId: string;
  bilanId: string;
  resultat: BilanResultat;
  /** La place du test dans le bilan, à partir de 1. */
  rang: number;
  total: number;
  precedent: BilanResultat | undefined;
  lecture: boolean;
  avant: BilanResultat | undefined;
  apres: BilanResultat | undefined;
  onAller: (resultatId: string) => void;
  onEcrire: (valeurs: Partial<BilanResultat>) => void;
}) {
  const { t: traduire } = useTranslation();
  const unite = resultat.mesure === 'reps' ? 'reps' : 's';
  const charge = resultat.chargeKg;
  const chargesDifferentes =
    precedent != null && charge != null && precedent.chargeKg != null
    && precedent.chargeKg !== charge;
  // ⚠️ LA PART DU KINÉ S'OUVRE SUR LA PRÉSENCE DE LA CLÉ, pas sur un rôle calculé
  // ici. brokkr OMET `commentaireKine` pour qui n'est pas le kiné de l'athlète, et
  // refuse qu'il l'écrive : `null` veut dire « rien d'écrit », `undefined` « pas
  // pour toi ».
  const pourLeKine = resultat.commentaireKine !== undefined;
  const aUnCote = resultat.ressenti === 'gene' || resultat.ressenti === 'douleur';
  const aDesMedias = resultat.medias.length > 0 || resultat.vues.length > 0;

  return (
    <article className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
          {resultat.rubriqueLibelle ?? traduire('bilan.autresTests')}
          {' · '}
          <span className="font-mono tabular-nums">{traduire('bilan.testNSurM', { n: rang, m: total })}</span>
        </p>
        <h2 className="font-display text-3xl font-bold uppercase leading-none tracking-tight text-foreground sm:text-4xl">
          {resultat.testLibelle}
        </h2>
        {resultat.protocole && (
          <p className="max-w-[62ch] whitespace-pre-wrap text-lg leading-relaxed text-foreground">
            {resultat.protocole}
          </p>
        )}
        {/* ⚠️ CE QU'ON RECHERCHE, SOUS LA CONSIGNE. La consigne dit quoi faire ;
            sans cette ligne, l'athlète tient une minute de gainage sans savoir ce
            qu'on regarde. Figé avec le bilan, comme la consigne. */}
        {resultat.recherche && (
          <div className="max-w-[62ch] border-l-2 border-primary/40 pl-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {traduire('bilan.ceQuOnRecherche')}
            </p>
            <p className="whitespace-pre-wrap text-base leading-relaxed text-foreground">{resultat.recherche}</p>
          </div>
        )}
        {resultat.cible && (
          <p className="text-sm text-muted-foreground">{traduire('bilan.cibleN', { cible: resultat.cible })}</p>
        )}
      </header>

      {/* ⚠️ À GAUCHE CE QU'ON REGARDE, À DROITE CE QU'ON SAISIT. La photo et la
          vidéo d'un côté, le ressenti et les commentaires de l'autre : on remplit
          en gardant le geste sous les yeux, sans rien faire défiler. Un test qui
          n'a ni photo ni vidéo à montrer ne garde qu'une colonne — une moitié
          d'écran vide à côté d'un formulaire ressemblait à une panne. */}
      <div className={cn('grid gap-6', aDesMedias && 'xl:grid-cols-2 xl:items-start')}>
        {aDesMedias && (
          <div className="flex min-w-0 flex-col gap-6">
            <Demonstration resultat={resultat} />
            <VideosDuTest
              key={resultat.id}
              athleteId={athleteId}
              bilanId={bilanId}
              resultat={resultat}
              lecture={lecture}
            />
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-4">
      <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {traduire('bilan.ressenti')}
        </h3>
        {/* Trois boutons de même largeur, sur UNE ligne : à trois sur deux lignes,
            le dernier semblait un choix à part. */}
        <div className="grid grid-cols-3 gap-2">
          {RESSENTIS.map(r => (
            <button
              key={r.valeur}
              type="button"
              disabled={lecture}
              aria-pressed={resultat.ressenti === r.valeur}
              // ⚠️ RECLIQUER DÉSÉLECTIONNE. Sans ça, un ressenti posé par erreur
              // était définitif : les trois valeurs s'excluent, donc rien ne
              // permettait de revenir à « pas encore renseigné ». `null` ne se
              // confond pas avec « RAS » : « rien à signaler » est une
              // observation, « pas renseigné » est une absence d'observation.
              //
              // ⚠️ LE CÔTÉ PART AVEC LA GÊNE OU LA DOULEUR. brokkr l'efface quand
              // le ressenti les quitte ; le cache optimiste doit dire la même
              // chose, sinon un RAS afficherait un côté jusqu'à la relecture.
              onClick={() => {
                const ressenti = resultat.ressenti === r.valeur ? null : r.valeur;
                const gardeLeCote = ressenti === 'gene' || ressenti === 'douleur';
                onEcrire(gardeLeCote ? { ressenti } : { ressenti, cote: null });
              }}
              // ⚠️ DORÉ (`bg-primary`) ET NON BLANC : c'est la couleur de l'état
              // actif partout ailleurs dans le produit.
              className={cn(
                'h-12 rounded-lg border px-2 text-base transition-colors',
                resultat.ressenti === r.valeur
                  ? 'border-transparent bg-primary font-semibold text-primary-foreground'
                  : 'border-border bg-background text-foreground hover:bg-accent',
                lecture && 'cursor-default opacity-70',
              )}
            >
              {traduire(r.cle)}
            </button>
          ))}
        </div>

        {/* ⚠️ LE CÔTÉ N'EXISTE QUE SOUS UNE GÊNE OU UNE DOULEUR : brokkr le refuse
            sous un RAS, la ligne n'apparaît donc pas ailleurs.

            ⚠️ DEUX CASES QUI SE COCHENT ENSEMBLE. « Des deux côtés » se dit en
            cochant les deux — ne rien cocher pour le dire déroutait. Aucune case
            cochée veut seulement dire que le côté n'est pas précisé. */}
        {aUnCote && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm text-muted-foreground">{traduire('bilan.deQuelCote')}</span>
            <div role="group" aria-label={traduire('bilan.deQuelCote')} className="flex gap-2">
              {COTES.map(cote => {
                const coches = cotesCoches(resultat.cote);
                const coche = coches[cote];
                return (
                  <button key={cote} type="button" disabled={lecture} aria-pressed={coche}
                          onClick={() => onEcrire({ cote: coteDe({ ...coches, [cote]: !coche }) })}
                          className={cn(
                            'inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm transition-colors',
                            coche
                              ? 'border-primary bg-primary/15 font-semibold text-primary'
                              : 'border-border bg-background text-foreground hover:bg-accent',
                            lecture && 'cursor-default opacity-70',
                          )}>
                    {coche && <Check className="h-4 w-4" aria-hidden />}
                    {traduire(`bilan.cote.${cote}`)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {resultat.mesure !== 'aucune' && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {resultat.bilateral ? (
              <>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  {traduire('bilan.cote.gauche')}
                  <ChampMesure valeur={resultat.mesureGauche} unite={unite} lecture={lecture}
                               onCommit={v => onEcrire({ mesureGauche: v })} />
                </label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  {traduire('bilan.cote.droite')}
                  <ChampMesure valeur={resultat.mesureDroite} unite={unite} lecture={lecture}
                               onCommit={v => onEcrire({ mesureDroite: v })} />
                </label>
              </>
            ) : (
              // ⚠️ UN SEUL CHAMP QUAND LE TEST N'A PAS DE CÔTÉ (§3.3). Le serveur
              // refuse une mesure droite sur un test de tronc : l'interface ne
              // doit donc pas l'offrir.
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                {traduire('bilan.mesure')}
                <ChampMesure valeur={resultat.mesureGauche} unite={unite} lecture={lecture}
                             onCommit={v => onEcrire({ mesureGauche: v })} />
              </label>
            )}
            {charge != null && (
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                {traduire('bilan.charge')}
                <ChampMesure valeur={charge} unite="kg" lecture={lecture}
                             onCommit={v => onEcrire({ chargeKg: v })} />
                {resultat.materiel && <span className="text-xs text-muted-foreground/70">({resultat.materiel})</span>}
              </label>
            )}
          </div>
        )}

        {/* ⚠️ UN COMMENTAIRE PAR TEST, affiché pour TOUS les tests, y compris ceux
            de mobilité qui n'ont aucune mesure : ce sont justement ceux où
            l'observation est tout ce qu'il y a. */}
        {(!lecture || resultat.detail) && (
          lecture ? (
            <p className="whitespace-pre-wrap text-base italic text-muted-foreground">{resultat.detail}</p>
          ) : (
              <textarea
                defaultValue={resultat.detail ?? ''}
                key={`detail-${resultat.id}`}
                rows={2}
                aria-label={traduire('bilan.commentaire')}
                placeholder={traduire('suiviKine.commentaire')}
                onBlur={e => {
                  const v = e.target.value.trim();
                  if (v !== (resultat.detail ?? '')) onEcrire({ detail: v || null });
                }}
                className="max-h-[50vh] min-h-12 w-full resize-y rounded-lg field-sizing-content border border-border bg-background px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground/60"
              />
          )
        )}

        {/* Sur un test sans mesure, le bilan précédent n'a rien à comparer. */}
        {precedent && resultat.mesure !== 'aucune' && (
          <p className="text-sm text-muted-foreground">
            {traduire('bilan.precedent')}{' '}
            <span className="font-mono tabular-nums">
              {versTexte(precedent.mesureGauche) || '—'}
              {resultat.bilateral && <> / {versTexte(precedent.mesureDroite) || '—'}</>}
            </span>
            {/* ⚠️ ON SIGNALE PLUTÔT QUE DE CALCULER UNE ÉVOLUTION. Deux bilans ne se
                comparent que si la charge coïncide : afficher « +5 s » entre 12 kg et
                15 kg serait une progression inventée. */}
            {chargesDifferentes && (
              <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-xs text-foreground">
                {traduire('bilan.chargeDifferente', { kg: precedent.chargeKg })}
              </span>
            )}
          </p>
        )}
      </section>

      {pourLeKine && (!lecture || resultat.commentaireKine) && (
        <section className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* ⚠️ UN LIBELLÉ ÉCRIT, pas seulement un placeholder : rien d'autre ne
                dit laquelle des deux zones de texte est celle du praticien. */}
            <label htmlFor={`kine-${resultat.id}`}
                   className="text-xs font-semibold uppercase tracking-wider text-primary">
              {traduire('bilan.commentaireKine')}
            </label>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5" aria-hidden /> {traduire('bilan.partDuKine')}
            </span>
          </div>
          {lecture ? (
            <p className="whitespace-pre-wrap text-base text-foreground">{resultat.commentaireKine}</p>
          ) : (
            <textarea
              id={`kine-${resultat.id}`}
              defaultValue={resultat.commentaireKine ?? ''}
              key={`kine-${resultat.id}`}
              rows={3}
              placeholder={traduire('bilan.commentaireKinePlaceholder')}
              onBlur={e => {
                const v = e.target.value.trim();
                if (v !== (resultat.commentaireKine ?? '')) onEcrire({ commentaireKine: v || null });
              }}
              className="max-h-[50vh] min-h-12 w-full resize-y rounded-lg field-sizing-content border border-border bg-background px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground/60"
            />
          )}
        </section>
      )}

        </div>
      </div>

      <nav className="flex flex-wrap justify-between gap-3" aria-label={traduire('bilan.dUnTestALAutre')}>
        <button type="button" disabled={!avant} onClick={() => avant && onAller(avant.id)}
                className="inline-flex h-12 items-center gap-2 rounded-lg border border-border px-4 text-sm text-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-40">
          <ChevronLeft className="h-4 w-4" /> {traduire('bilan.precedentTest')}
        </button>
        {apres && (
          <button type="button" onClick={() => onAller(apres.id)}
                  className="inline-flex h-12 min-w-0 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            <span className="truncate">{traduire('bilan.testSuivant', { libelle: apres.testLibelle })}</span>
            <ChevronRight className="h-4 w-4 shrink-0" />
          </button>
        )}
      </nav>
    </article>
  );
}

/** LA LISTE DES TESTS, par rubrique — la vue d'ensemble à côté du test en grand.
 *
 *  ⚠️ LES RUBRIQUES VIENNENT DES RÉSULTATS, pas d'une liste écrite ici : le modèle
 *  est composé par la kiné, et coder « Généraux / Mobilité / Activation » en dur
 *  ferait disparaître toute rubrique qu'elle inventerait. */
export function NavDesTests({ rubriques, courantId, onAller }: {
  rubriques: { titre: string; tests: BilanResultat[] }[];
  courantId: string | null;
  onAller: (resultatId: string) => void;
}) {
  const { t: traduire } = useTranslation();
  // ⚠️ REPLIABLES, ET C'EST UNE QUESTION DE PRATICABILITÉ. La mobilité compte 15
  // tests à elle seule : refermer ce qui est fait, c'est retrouver où l'on en est
  // sans faire défiler. On retient les rubriques REPLIÉES : l'ensemble vide veut
  // dire « tout ouvert », l'état par défaut voulu.
  const [replies, setReplies] = useState<Set<string>>(() => new Set());
  const basculer = (titre: string) => setReplies(s => {
    const n = new Set(s);
    if (n.has(titre)) n.delete(titre); else n.add(titre);
    return n;
  });
  // ⚠️ LA RUBRIQUE DU TEST AFFICHÉ SE ROUVRE quand on y arrive (« Test suivant »,
  // « Reprendre ») : sinon le test en cours n'apparaîtrait nulle part dans la liste.
  const rubriqueCourante = rubriques.find(r => r.tests.some(x => x.id === courantId))?.titre;
  useEffect(() => {
    if (!rubriqueCourante) return;
    setReplies(s => {
      if (!s.has(rubriqueCourante)) return s;
      const n = new Set(s);
      n.delete(rubriqueCourante);
      return n;
    });
  }, [rubriqueCourante, courantId]);

  return (
    <nav aria-label={traduire('bilan.tousLesTests')} className="flex flex-col gap-3">
      {rubriques.map(({ titre, tests }) => (
        <div key={titre} className="flex flex-col gap-0.5">
          <button type="button" onClick={() => basculer(titre)} aria-expanded={!replies.has(titre)}
                  className="flex min-h-9 items-center gap-1.5 rounded-lg px-1.5 text-left hover:bg-accent">
            <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform',
              replies.has(titre) && '-rotate-90')} aria-hidden />
            <span className="min-w-0 flex-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{titre}</span>
            {/* Le compte par rubrique, visible même repliée : sans lui, refermer
                reviendrait à cacher l'information qu'on cherchait. */}
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {tests.filter(estRenseigne).length} / {tests.length}
            </span>
          </button>
          {!replies.has(titre) && tests.map(r => {
            const courant = r.id === courantId;
            const fait = estRenseigne(r);
            const mal = r.ressenti === 'gene' || r.ressenti === 'douleur';
            return (
              <button key={r.id} type="button" onClick={() => onAller(r.id)}
                      aria-current={courant ? 'true' : undefined}
                      className={cn(
                        'flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors',
                        courant ? 'bg-primary/15 font-semibold text-foreground'
                          : fait ? 'text-foreground hover:bg-accent'
                            : 'text-muted-foreground hover:bg-accent',
                      )}>
                {fait
                  ? <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-label={traduire('bilan.renseigne')} />
                  : <span aria-hidden className={cn('ml-0.5 mr-0.5 h-2.5 w-2.5 shrink-0 rounded-full border',
                      courant ? 'border-primary bg-primary' : 'border-muted-foreground/60')} />}
                <span className="min-w-0 flex-1">{r.testLibelle}</span>
                {/* Gêne ou douleur, ÉCRIT : c'est ce que le kiné cherche du regard. */}
                {mal && (
                  <span className={cn('shrink-0 rounded-full px-2 py-px text-[11px]',
                    r.ressenti === 'douleur' ? 'bg-destructive/20 text-foreground' : 'bg-primary/20 text-foreground')}>
                    {traduire(r.ressenti === 'douleur' ? 'suiviKine.ressentiDouleur' : 'suiviKine.ressentiGene')}
                  </span>
                )}
                {r.videos.some(v => v.envoyeeLe) && (
                  <Video className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={traduire('bilan.videoEnvoyee')} />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

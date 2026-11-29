import { useTranslation } from 'react-i18next';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronDown, ChevronLeft, Lock, PlayCircle, Upload } from 'lucide-react';

import {
  useBilan, useBilans, useEnregistrerResultat, usePatchBilan,
} from '@/api/hooks/use-bilans';
import type { BilanResultat } from '@/api/types';
import { Antecedents } from '@/components/kine/antecedents';
import { estRenseigne } from '@/components/kine/bilan-mesures';
import { NavDesTests, TestEnGrand } from '@/components/kine/bilan-test';
import { useEnvoisVideo } from '@/lib/envois-video';
import { useAthleteSelection } from '@/lib/athlete-selection';
import { formatJour } from '@/lib/dates-ui';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { toastSaveError } from '@/lib/save-error';
import { cn } from '@/lib/utils';

/** UN BILAN, SUR SA PROPRE PAGE — `/kine/bilans/:bilanId`.
 *
 *  ⚠️ PAGE DÉDIÉE ET NON PANNEAU DÉPLIÉ, POUR LE TÉLÉPHONE. 32 tests imbriqués
 *  sous le questionnaire quotidien et son historique, c'est déjà long sur un écran
 *  large ; sur 375 px c'est impraticable — on perd sa place au moindre repli, et
 *  remonter à la liste demande de traverser tout le formulaire.
 *
 *  Une URL propre apporte le reste gratuitement : le bouton RETOUR du téléphone
 *  ramène à la liste, un bilan en cours se retrouve en favori, et l'app étant
 *  installable, l'adresse survit à sa fermeture.
 *
 *  ⚠️ ELLE VIT DANS L'ESPACE ATHLÈTE (`AthleteSpace`), pas à côté. Un bilan
 *  appartient à quelqu'un : en sortir ferait perdre la sélection d'athlète, et
 *  changer d'athlète depuis cette page n'aurait aucun sens.
 */

export function BilanView() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { bilanId = null } = useParams();
  const navigate = useNavigate();
  const sel = useAthleteSelection();
  const athleteId = sel.canMedical ? (sel.selected?.id ?? null) : null;

  const { data: bilans = [] } = useBilans(athleteId);
  const { data: bilan } = useBilan(athleteId, bilanId);

  // Le dernier bilan FINALISÉ qui n'est pas celui-ci — la référence de
  // comparaison. Un bilan en cours n'en est pas une : il est incomplet par nature.
  const precedentId = useMemo(
    () => bilans.find(b => b.statut === 'finalise' && b.id !== bilanId)?.id ?? null,
    [bilans, bilanId]);
  const { data: precedent } = useBilan(athleteId, precedentId);

  const patch = usePatchBilan(athleteId, bilanId);
  const ecrire = useEnregistrerResultat(athleteId, bilanId);

  // ⚠️ LE TEST AFFICHÉ EST CHOISI, PAS DÉDUIT À CHAQUE RENDU. « Le premier non
  // renseigné » change dès qu'on pose un ressenti : déduit en continu, il ferait
  // sauter l'écran au test suivant sous les doigts. Il ne sert qu'à l'OUVERTURE.
  const [choisi, setChoisi] = useState<string | null>(null);
  // Sur téléphone la liste des tests est repliée : on la déroule pour sauter.
  const [listeOuverte, setListeOuverte] = useState(false);
  // ⚠️ SUR ORDINATEUR ELLE SE MASQUE, pour donner toute la largeur au test — la
  // photo et la vidéo y gagnent. Elle reste à un clic, sous le même bouton que
  // sur téléphone.
  const [listeMasquee, setListeMasquee] = useState(false);
  const hautDuTest = useRef<HTMLDivElement>(null);
  const envois = useEnvoisVideo();

  // ⚠️ LES RUBRIQUES VIENNENT DES RÉSULTATS, pas d'une liste écrite ici. Le
  // modèle est composé par la kiné : coder « Généraux / Mobilité / Activation »
  // en dur ferait disparaître de l'écran toute rubrique qu'elle inventerait — et
  // sans erreur, juste des tests devenus invisibles. L'ordre est celui du bilan,
  // figé à sa création.
  const rubriques = useMemo(() => {
    const par = new Map<string, BilanResultat[]>();
    for (const r of bilan?.resultats ?? []) {
      const titre = r.rubriqueLibelle ?? 'Autres tests';
      const liste = par.get(titre);
      if (liste) liste.push(r); else par.set(titre, [r]);
    }
    return [...par.entries()].map(([titre, tests]) => ({ titre, tests }));
  }, [bilan]);

  // ⚠️ APPARIÉ PAR `testId`, L'IDENTITÉ STABLE — pas par libellé. Renommer un
  // test dans le modèle ne doit pas délier un athlète de son propre passé ; et
  // deux tests peuvent porter le même nom dans deux rubriques.
  const precedentParTest = useMemo(() => {
    const m = new Map<string, BilanResultat>();
    for (const r of precedent?.resultats ?? []) if (r.testId) m.set(r.testId, r);
    return m;
  }, [precedent]);

  const fige = !sel.canMedical || bilan?.statut === 'finalise';

  // ⚠️ DANS L'ORDRE DU BILAN, qui est celui du protocole — donc celui dans lequel
  // la kiné fait passer les tests. « Reprendre » doit ramener là où la séance
  // s'est interrompue, pas au premier trou d'une liste réordonnée.
  const premierNonFait = useMemo(
    () => bilan?.resultats.find(r => !estRenseigne(r)) ?? null,
    [bilan]);

  const premierId = bilan ? (premierNonFait ?? bilan.resultats[0])?.id ?? null : null;
  useEffect(() => {
    if (choisi === null && premierId) setChoisi(premierId);
  }, [choisi, premierId]);

  const resultats = bilan?.resultats ?? [];
  const rang = Math.max(0, resultats.findIndex(r => r.id === choisi));
  const courant = resultats[rang];

  const aller = (resultatId: string) => {
    setChoisi(resultatId);
    setListeOuverte(false);
    // ⚠️ ON REMONTE AU TITRE DU TEST. Changer de test en restant au bas du
    // précédent montrerait « Test suivant » sans que rien ne semble avoir bougé.
    requestAnimationFrame(() =>
      hautDuTest.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  // ⚠️ UN BILAN NE SE FINALISE QUE COMPLET, et c'est le SERVEUR qui le tient
  // (409 `bilan_incomplet`). Le front reprend la même condition — la règle
  // d'affordance du projet : ne pas proposer un geste que le serveur refusera.
  const reste = (bilan?.testsTotal ?? 0) - (bilan?.testsRenseignes ?? 0);
  const complet = Boolean(bilan) && reste === 0;

  // ⚠️ ON N'ENVOIE QUE LE CHAMP TOUCHÉ. La route est un `PATCH` et le serveur
  // écrit ce qu'il reçoit (`exclude_unset`) : renvoyer la ligne entière — ce
  // qu'exigeait le `PUT` d'avant — rejouerait à chaque frappe des valeurs qu'on
  // n'a pas modifiées, et écraserait une saisie concurrente sur le même test.
  const enregistrer = (resultatId: string, valeurs: Partial<BilanResultat>) => {
    ecrire.mutate({ resultatId, valeurs }, { onError: toastSaveError });
  };

  if (!bilan) return null;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      {/* Le titre de la page : d'où l'on vient, quel bilan. Ce qui suit la
          progression des tests est plus bas, dans la barre qui colle. */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          // ⚠️ `?vue=bilans` ET NON `/kine` TOUT COURT. Depuis que le suivi a des
          // sous-onglets, revenir sans préciser retomberait sur « Au jour le
          // jour » — on aurait quitté la liste des bilans pour réapparaître
          // ailleurs, et il faudrait la retrouver à chaque aller-retour.
          onClick={() => navigate('/kine?vue=bilans')}
          // Bordure DORÉE : c'est la seule sortie de cette page, et sur un fond
          // sombre une bordure grise se confond avec les cartes qui l'entourent.
          className="inline-flex h-10 items-center gap-1 rounded-lg border border-primary/50 bg-background px-3 text-sm text-foreground hover:bg-accent"
        >
          <ChevronLeft className="h-4 w-4" /> {t("bilan.suiviKine")}
        </button>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold uppercase leading-tight tracking-tight sm:text-3xl">
            {bilan.statut === 'finalise' && <Lock className="h-5 w-5 text-muted-foreground" />}
            Bilan du {formatJour(bilan.date)}
          </h1>
          <p className="text-xs text-muted-foreground">{bilan.modeleNom}</p>
        </div>
      </div>

      {bilan.statut === 'finalise' && (
        <p className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          {t("bilan.bilanFinalise")}.
        </p>
      )}

      {/* ⚠️ LE DOSSIER, AVANT LES TESTS : ce qu'on sait de l'athlète et ce que le
          kiné vise. Côte à côte quand l'objectif est là — il ne l'est que pour
          le kiné. */}
      <div className={cn('grid gap-4', bilan.objectifKine !== undefined && 'lg:grid-cols-2')}>
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">
          {t('bilan.antecedents')}
        </h2>
        <Antecedents
          valeur={bilan.antecedents}
          lecture={fige}
          onCommit={v => patch.mutate({ antecedents: v }, { onError: toastSaveError })}
        />
      </section>

      {/* ⚠️ L'OBJECTIF DU KINÉ, AU-DESSUS DES TESTS — ce que le praticien vise,
          et pour quand. La section s'ouvre sur la PRÉSENCE de la clé : brokkr
          l'omet pour l'athlète et refuse qu'il l'écrive. */}
      {bilan.objectifKine !== undefined && (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-2 flex items-baseline gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
            {t('bilan.objectifKine')}
            <span className="font-normal normal-case tracking-normal text-muted-foreground">
              {t('bilan.partDuKine')}
            </span>
          </h2>
          {fige ? (
            <p className="whitespace-pre-wrap text-sm text-foreground">
              {bilan.objectifKine || <span className="text-muted-foreground">{t('bilan.aucunObjectif')}</span>}
              {bilan.objectifEcheance && (
                <span className="ml-2 font-mono text-xs tabular-nums text-muted-foreground">
                  {t('bilan.objectifEcheance')} {bilan.objectifEcheance}
                </span>
              )}
            </p>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <textarea
                defaultValue={bilan.objectifKine ?? ''}
                key={`objectif-${bilan.id}`}
                rows={1}
                aria-label={t('bilan.objectifKine')}
                placeholder={t('bilan.objectifKinePlaceholder')}
                onBlur={e => {
                  const v = e.target.value.trim();
                  if (v !== (bilan.objectifKine ?? '')) {
                    patch.mutate({ objectifKine: v || null }, { onError: toastSaveError });
                  }
                }}
                className="max-h-[50vh] min-h-10 w-full resize-y rounded-md field-sizing-content border border-border bg-background px-2 py-2 text-sm text-foreground placeholder:text-muted-foreground/60"
              />
              <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                {t('bilan.objectifEcheance')}
                <input
                  type="date"
                  defaultValue={bilan.objectifEcheance ?? ''}
                  key={`echeance-${bilan.id}`}
                  // ⚠️ `''` → `null` : un champ date vidé veut dire « pas
                  // d'échéance », et brokkr refuse la chaîne vide pour une date.
                  onBlur={e => {
                    const v = e.target.value || null;
                    if (v !== (bilan.objectifEcheance ?? null)) {
                      patch.mutate({ objectifEcheance: v }, { onError: toastSaveError });
                    }
                  }}
                  className="h-10 rounded-md border border-border bg-background px-2 font-mono text-sm tabular-nums text-foreground"
                />
              </label>
            </div>
          )}
        </section>
      )}
      </div>

      {/* ⚠️ LA BARRE DES TESTS COLLE EN HAUT. La progression, « Reprendre » et
          « Finaliser » sont ce qu'on cherche après avoir déroulé quinze tests ; les
          laisser filer obligerait à remonter toute la page pour les atteindre.

          ⚠️ ELLE VIENT APRÈS LES ANTÉCÉDENTS ET L'OBJECTIF, qui ne dépendent pas
          des tests : placés sous la progression, ils se lisaient comme une étape
          du décompte. */}
      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-background/95 px-1 py-3 backdrop-blur">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-primary">{t('bilan.lesTests')}</h2>
          <p className="font-mono text-sm tabular-nums text-foreground">
            {bilan.testsRenseignes} / {bilan.testsTotal}
          </p>
        </div>
        {!fige && (
          <div className="ml-auto flex items-center gap-2">
            {/* ⚠️ « REPRENDRE » EST LE GESTE CENTRAL D'UN BILAN, pas un confort. Il
                se remplit sur plusieurs séances (§5) : à la reprise, la question
                n'est pas « combien ai-je fait » mais « où me suis-je arrêté ». Le
                compteur répond à la première, ce bouton à la seconde.

                Caché quand tout est fait — un bouton qui ne mène nulle part est
                pire qu'un bouton absent. */}
            {premierNonFait && (
              <button
                type="button"
                title={t("bilan.allerAuPremierNonRenseigne", { libelle: premierNonFait.testLibelle })}
                onClick={() => aller(premierNonFait.id)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent"
              >
                <PlayCircle className="h-3.5 w-3.5 shrink-0 text-primary" />
                {/* ⚠️ « REPRENDRE » ET NON LE NOM DU TEST. J'avais mis le libellé du
                    test, pensant qu'il informait mieux — il informait moins : dans
                    une barre d'outils, un nom se lit comme une ÉTIQUETTE et non
                    comme une action, si bien qu'on ne savait plus que c'était
                    cliquable. Un verbe dit qu'on peut agir ; la destination va dans
                    l'infobulle, où elle précise sans brouiller.

                    Ce qui rendait vraiment le geste perceptible, c'était le liseré
                    sur le test visé — pas le libellé. */}
                Reprendre
              </button>
            )}
            {/* ⚠️ LE TITRE EST SUR LE SPAN, PAS SUR LE BOUTON. Un bouton `disabled`
                n'émet aucun événement de souris dans plusieurs navigateurs : son
                `title` ne s'affiche donc jamais — c'est-à-dire précisément dans le
                cas où l'explication est la plus nécessaire.

                Et il explique dans LES DEUX états : grisé, pourquoi ; actif, ce
                qu'il va faire — parce que finaliser est IRRÉVERSIBLE, et qu'un
                geste sans retour mérite d'être annoncé avant le clic, pas seulement
                dans la boîte de confirmation. */}
            <span
              // ⚠️ `pointer-events-none` SUR LE BOUTON, ET C'EST CE QUI FAIT MARCHER
              // L'INFOBULLE. Un bouton `disabled` avale le survol sans émettre
              // d'événement : le curseur « interdit » s'affichait bien, mais aucune
              // explication n'apparaissait — constaté par William, et c'est le pire
              // des deux mondes, un refus sans motif.
              //
              // En neutralisant ses événements, le survol tombe sur le span, qui
              // porte le `title` ET le curseur.
              className={cn('inline-flex', !complet && 'cursor-not-allowed')}
              title={!complet
                ? t('bilan.resteATest', { count: reste })
                : t('bilan.figerCeBilan')}>
            <button
              type="button"
              // ⚠️ REFUSÉ SUR UN BILAN VIDE. Finaliser, c'est déclarer une
              // référence de comparaison — et l'opération est irréversible côté
              // serveur. Un bilan à 0/32 finalisé serait une référence sans
              // contenu, qu'aucun bilan suivant ne pourrait comparer à rien.
              disabled={!complet}
              onClick={() => void (async () => {
                if (!await confirm({
                  title: t("bilan.finaliserCeBilan", { count: bilan.testsTotal }),
                  description: t('bilan.deviendraLaReference'),
                  confirmLabel: t('bilan.finaliser'),
                  tone: 'commit',
                })) return;
                patch.mutate({ statut: 'finalise' }, {
                  onError: toastSaveError,
                  onSuccess: () => navigate('/kine'),
                });
              })()}
              className="h-10 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
            >
              {t('bilan.finaliser')}
            </button>
            </span>
          </div>
        )}

        {/* ⚠️ UNE BARRE PLUTÔT QU'UN SEUL CHIFFRE. « 12 / 32 » demande une division
            mentale à chaque coup d'œil ; la barre donne l'avancement sans lecture,
            ce qui compte sur un écran qu'on consulte entre deux tests, debout.
            Le chiffre reste — il dit ce que la barre ne peut pas : combien
            exactement, et sur combien. */}
        {/* ⚠️ LE MOTIF EST ÉCRIT, PAS SEULEMENT SURVOLABLE. Une infobulle n'existe
            pas sur téléphone — et c'est justement là que ce bilan se remplit. Un
            bouton grisé dont la raison se cache derrière un survol est un refus
            sans motif pour la moitié des gens qui le rencontrent. */}
        {!complet && (
          <p className="w-full text-[11px] text-muted-foreground">
            {t('bilan.resteATest', { count: reste })}
          </p>
        )}

        <div className="h-1 w-full overflow-hidden rounded-full bg-border">
          <div
            className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-300 ease-ui"
            style={{ transform: `scaleX(${bilan.testsRenseignes / Math.max(bilan.testsTotal, 1)})` }}
          />
        </div>

        {/* ⚠️ LES ENVOIS DE VIDÉO SE VOIENT D'ICI, quel que soit le test affiché :
            ils continuent quand on passe au suivant, et un envoi qu'on ne voit
            plus est un envoi qu'on croit fini — ou qu'on coupe en fermant. */}
        {envois.length > 0 && (
          <ul className="flex w-full flex-col gap-1">
            {envois.map(e => (
              <li key={e.cle}>
                <button type="button" onClick={() => aller(e.resultatId)}
                        className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs text-muted-foreground hover:bg-accent">
                  <Upload className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    {e.etat === 'echec'
                      ? t('bilan.envoiEchoueSur', { libelle: e.libelle, vue: t(`bilan.vue.${e.vue}`) })
                      : t('bilan.envoiEnCoursSur', { libelle: e.libelle, vue: t(`bilan.vue.${e.vue}`) })}
                  </span>
                  {e.etat === 'en_cours' && (
                    <span className="font-mono tabular-nums text-foreground">
                      {Math.round((e.total ? e.envoye / e.total : 0) * 100)} %
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ⚠️ LA LISTE À GAUCHE, UN TEST EN GRAND À DROITE. 32 tests déroulés font un
          mur où chaque test n'a de place que pour une vignette ; la liste garde la
          vue d'ensemble, et le test affiché prend la largeur qu'il lui faut.

          Sur téléphone la liste passe AU-DESSUS, repliée : dépliée d'office, il
          faudrait la faire défiler en entier avant d'atteindre le test. */}
      {courant && athleteId && (
        <div ref={hautDuTest} className={cn('flex scroll-mt-32 flex-col gap-4',
          !listeMasquee && 'lg:flex-row lg:items-start lg:gap-8')}>
          <aside className={cn(!listeMasquee
            && 'lg:sticky lg:top-32 lg:max-h-[calc(100vh-9rem)] lg:w-72 lg:shrink-0 lg:overflow-y-auto')}>
            <button
              type="button"
              onClick={() => { if (listeMasquee) setListeMasquee(false); else setListeOuverte(o => !o); }}
              aria-expanded={listeOuverte}
              className={cn('flex h-11 w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-foreground',
                !listeMasquee && 'lg:hidden')}
            >
              <ChevronDown className={cn('h-4 w-4 shrink-0 text-primary transition-transform',
                !listeOuverte && '-rotate-90')} />
              <span className="min-w-0 flex-1 truncate text-left">{t('bilan.tousLesTests')}</span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {t('bilan.testNSurM', { n: rang + 1, m: resultats.length })}
              </span>
            </button>
            <div className={cn('mt-3 lg:mt-0', !listeOuverte && 'hidden', !listeMasquee && 'lg:block')}>
              <button
                type="button"
                onClick={() => { setListeMasquee(true); setListeOuverte(false); }}
                className="mb-2 hidden h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground lg:inline-flex"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> {t('bilan.masquerLaListe')}
              </button>
              <NavDesTests rubriques={rubriques} courantId={courant.id} onAller={aller} />
            </div>
          </aside>

          <div className="min-w-0 flex-1">
            <TestEnGrand
              key={courant.id}
              athleteId={athleteId}
              bilanId={bilan.id}
              resultat={courant}
              rang={rang + 1}
              total={resultats.length}
              precedent={courant.testId ? precedentParTest.get(courant.testId) : undefined}
              lecture={fige}
              avant={resultats[rang - 1]}
              apres={resultats[rang + 1]}
              onAller={aller}
              onEcrire={v => enregistrer(courant.id, v)}
            />
          </div>
        </div>
      )}

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">{t('bilan.notes')}</h2>
        {fige ? (
          <p className="whitespace-pre-wrap text-sm text-foreground">
            {bilan.notes || <span className="text-muted-foreground">{t('bilan.aucuneNote')}</span>}
          </p>
        ) : (
          <textarea
            defaultValue={bilan.notes ?? ''}
            key={`notes-${bilan.id}`}
            rows={3}
            onBlur={e => patch.mutate({ notes: e.target.value || null }, { onError: toastSaveError })}
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground"
          />
        )}
      </section>
    </div>
  );
}

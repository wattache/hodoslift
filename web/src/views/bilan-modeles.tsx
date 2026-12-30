import { useState } from 'react';
import {
  Archive, ArrowLeft, ChevronDown, ClipboardList, EyeOff, Image as ImageIcone, Plus, Trash2,
  Undo2,
} from 'lucide-react';

import {
  useArchiverModele, useBilanModele, useBilanModeles, useCreerModele, useCreerRubrique,
  useCreerTest, usePatchModele, usePatchRubrique, usePatchTest, useSupprimerModele,
  useSupprimerRubrique, useSupprimerTest,
} from '@/api/hooks/use-bilan-modeles';
import { useSlugCourant } from '@/api/hooks/use-structure-choisie';
import type { BilanModele, BilanTest } from '@/api/types';
import { AjouterAvecMenu } from '@/components/ajouter-avec-menu';
import { MediaDuTest } from '@/components/kine/media-du-test';
import { useTranslation } from 'react-i18next';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { toastSaveError } from '@/lib/save-error';
import { cn } from '@/lib/utils';

/** LES MODÈLES DE BILAN — ce que la kiné compose. Spec : `brokkr/docs/bilan-kine.md`.
 *
 *  ⚠️ RÉSERVÉE À LA KINÉ DU CLUB : chaque club a ses modèles, et ne voit pas ceux
 *  des autres. Décider quels tests cliniques existent, sous quel
 *  protocole et quelle charge, est un acte de praticien : le serveur le tient
 *  (`require_kine`), et la navigation ne propose donc l'entrée qu'à elle.
 *
 *  ⚠️ ET ON LE DIT À L'ÉCRAN : éditer ici ne touche AUCUN bilan déjà passé. Un
 *  bilan copie son modèle à sa création — sans cette phrase, on n'ose pas
 *  corriger une charge de peur d'abîmer l'historique, et le modèle se fige par
 *  prudence plutôt que par choix.
 */

const MESURES = [
  { valeur: 'aucune', cle: 'bilan.mesureAucune' },
  { valeur: 'reps', cle: 'bilan.mesureReps' },
  { valeur: 'secondes', cle: 'bilan.mesureSecondes' },
] as const;

const VUES = ['face', 'profil', 'dos'] as const;

function Champ({ label, valeur, onCommit, placeholder, type = 'text', large = false }: {
  label: string;
  valeur: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  type?: 'text' | 'number';
  large?: boolean;
}) {
  return (
    <label className={cn('flex flex-col gap-1 text-xs text-muted-foreground', large && 'w-full')}>
      {label}
      <input
        type={type}
        defaultValue={valeur}
        placeholder={placeholder}
        key={valeur}
        onBlur={e => { if (e.target.value !== valeur) onCommit(e.target.value); }}
        className={cn(
          'h-10 rounded-md border border-border bg-background px-2 text-sm text-foreground',
          large ? 'w-full' : 'w-28',
        )}
      />
    </label>
  );
}

/** Une zone de texte qui s'enregistre en la quittant — la consigne, ce qu'on
 *  recherche. ⚠️ `''` → `null` chez l'appelant : brokkr refuse la chaîne vide. */
function Zone({ label, aide, valeur, onCommit, placeholder, grande = false }: {
  label: string;
  aide?: string;
  valeur: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  grande?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      {label}
      <textarea
        defaultValue={valeur}
        key={valeur}
        rows={2}
        placeholder={placeholder}
        onBlur={e => { const v = e.target.value.trim(); if (v !== valeur) onCommit(v); }}
        className={cn(
          'max-h-[50vh] min-h-12 w-full resize-y rounded-lg field-sizing-content border border-border bg-background px-3 py-2.5 font-normal normal-case leading-relaxed tracking-normal text-foreground placeholder:text-muted-foreground/60',
          grande ? 'text-lg' : 'text-base',
        )}
      />
      {aide && <span className="text-xs font-normal normal-case tracking-normal">{aide}</span>}
    </label>
  );
}

/** UN TEST DU MODÈLE, EN GRAND : sa consigne, ce qu'il recherche, ses photos, ce
 *  que l'athlète saisit et sous quels angles il se filme. */
function EditeurDeTest({ test, modeleId, rubrique }: {
  test: BilanTest; modeleId: string; rubrique: string;
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const patch = usePatchTest(modeleId);
  const supprimer = useSupprimerTest(modeleId);

  const ecrire = (corps: Parameters<typeof patch.mutate>[0]['corps']) =>
    patch.mutate({ testId: test.id, corps }, { onError: toastSaveError });

  return (
    <article className={cn('flex min-w-0 flex-col gap-6',
      // ⚠️ UN TEST RETIRÉ RESTE VISIBLE, EN GRISÉ. Il ne part plus dans les
      // nouveaux bilans, mais la kiné doit pouvoir le retrouver et le réactiver —
      // le faire disparaître transformerait un retrait en suppression.
      test.retire && 'opacity-60')}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex min-w-0 flex-1 basis-80 flex-col gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <span>
            {rubrique} · {t('bilan.libelle')}
            {test.retire && <span className="ml-2 font-normal normal-case tracking-normal">{t('bilan.retire')}</span>}
          </span>
          <input
            defaultValue={test.libelle}
            key={test.libelle}
            onBlur={e => { if (e.target.value !== test.libelle) ecrire({ libelle: e.target.value }); }}
            className="h-14 w-full rounded-lg border border-border bg-background px-3 font-display text-3xl font-bold uppercase tracking-tight text-foreground"
          />
        </label>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => ecrire({ retire: !test.retire })}
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm text-foreground hover:bg-accent"
          >
            {test.retire ? <Undo2 className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {test.retire ? t('bilan.remettreLeTest') : t('bilan.retirerDesProchains')}
          </button>
          <button
            type="button"
            title={t('bilan.supprimerDefinitivementTest')}
            aria-label={t('bilan.supprimerDefinitivementTest')}
            onClick={() => void (async () => {
              if (!await confirm({ title: t('bilan.supprimerTest', { libelle: test.libelle }) })) return;
              supprimer.mutate(test.id, { onError: toastSaveError });
            })()}
            className="grid h-11 w-11 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </header>

      <Zone grande label={t('bilan.consigne')} valeur={test.protocole ?? ''}
            placeholder={t('bilan.protocole')}
            onCommit={v => ecrire({ protocole: v || null })} />

      {/* ⚠️ À PART DE LA CONSIGNE. La consigne dit quoi faire ; ceci dit ce que le
          test cherche à voir — ce que l'athlète ne devine pas devant « une minute
          de gainage à 40 kg ». Il le lit sous la consigne, dans son bilan. */}
      <Zone label={t('bilan.ceQuOnRecherche')} aide={t('bilan.ceQuOnRechercheAide')}
            valeur={test.recherche ?? ''}
            onCommit={v => ecrire({ recherche: v || null })} />

      {/* ⚠️ LES IMAGES VIVENT AVEC LA CONSIGNE, pas dans un écran à part. C'est
          en écrivant les consignes qu'on se dit « une photo dirait ça mieux ». */}
      <MediaDuTest test={test} onChoisir={ids => ecrire({ mediaIds: ids })} />

      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('bilan.ceQueLAthleteSaisit')}
          </h3>
          {/* ⚠️ DEUX ÉTAGES, DITS SÉPARÉMENT. Ce qui est TOUJOURS demandé (ressenti,
              côté d'une gêne ou d'une douleur, commentaire), puis la mesure qu'on
              demande EN PLUS. Mêlés, « Gauche / droite » sous la mesure se lisait
              comme l'interrupteur du côté — alors qu'il ne règle que le nombre de
              mesures, et que le côté ne se règle nulle part : il est toujours là. */}
          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-foreground">{t('bilan.toujours')}</span>
            <p className="text-sm text-muted-foreground">{t('bilan.ressentiToujoursDemande')}</p>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-foreground">{t('bilan.mesureEnPlus')}</span>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <div role="group" aria-label={t('bilan.mesureEnPlus')}
                   className="flex overflow-hidden rounded-lg border border-border">
                {MESURES.map(m => (
                  <button key={m.valeur} type="button" aria-pressed={test.mesure === m.valeur}
                          onClick={() => ecrire({ mesure: m.valeur })}
                          className={cn('h-11 px-3 text-sm',
                            test.mesure === m.valeur
                              ? 'bg-primary font-semibold text-primary-foreground'
                              : 'text-muted-foreground hover:bg-accent')}>
                    {t(m.cle)}
                  </button>
                ))}
              </div>
              {/* ⚠️ PAS DE DEUXIÈME MESURE SANS MESURE (§3.5). Deux résultats
                  n'ont de sens que s'il y a quelque chose à mettre dedans — le
                  serveur ne l'accepterait pas, l'écran ne le propose donc pas. */}
              {test.mesure !== 'aucune' && (
                <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={test.bilateral}
                    onChange={e => ecrire({ bilateral: e.target.checked })}
                    className="h-5 w-5 accent-[var(--primary)]"
                  />
                  {t('bilan.gaucheDroite')}
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Champ label={t('bilan.chargeKg')} type="number" valeur={test.chargeKg?.toString() ?? ''}
                     onCommit={v => ecrire({ chargeKg: v === '' ? null : Number(v) })} />
              <Champ label={t('bilan.materiel')} valeur={test.materiel ?? ''} placeholder={t('bilan.materielPlaceholder')}
                     onCommit={v => ecrire({ materiel: v || null })} />
              <Champ label={t('bilan.cible')} valeur={test.cible ?? ''} placeholder={t('bilan.dureePlaceholder')}
                     onCommit={v => ecrire({ cible: v || null })} />
            </div>
          </div>
        </section>

        {/* ⚠️ LES ANGLES SONT CE QUI OUVRE L'ENVOI D'UNE VIDÉO. Dans le bilan,
            l'athlète a une case par angle coché ici — et brokkr refuse une vidéo
            sous un angle que le test ne demande pas. */}
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('bilan.videoDemandee')}
          </h3>
          <div role="group" aria-label={t('bilan.videoDemandee')} className="flex flex-wrap gap-2">
            {VUES.map(v => {
              const cochee = test.vues.includes(v);
              return (
                <button key={v} type="button" aria-pressed={cochee}
                        onClick={() => ecrire({
                          vues: cochee ? test.vues.filter(x => x !== v) : [...test.vues, v],
                        })}
                        className={cn('h-11 rounded-full border px-4 text-sm',
                          cochee
                            ? 'border-primary bg-primary font-semibold text-primary-foreground'
                            : 'border-border text-foreground hover:bg-accent')}>
                  {t(`bilan.vue.${v}`)}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">{t('bilan.unEnvoiParAngle')}</p>
        </section>
      </div>
    </article>
  );
}

function Composeur({ modeleId, onFermer }: { modeleId: string; onFermer: () => void }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { data: modele } = useBilanModele(modeleId);
  const patch = usePatchModele(modeleId);
  const creerRubrique = useCreerRubrique(modeleId);
  const patchRubrique = usePatchRubrique(modeleId);
  const supprimerRubrique = useSupprimerRubrique(modeleId);
  const creerTest = useCreerTest(modeleId);

  const [choisi, setChoisi] = useState<string | null>(null);
  // « Sans photo » : ce qu'il reste à illustrer, d'un coup d'œil.
  const [sansPhoto, setSansPhoto] = useState(false);
  // Les rubriques REPLIÉES, par identité : l'ensemble vide veut dire « tout ouvert ».
  const [replies, setReplies] = useState<Set<string>>(() => new Set());
  const basculer = (id: string) => setReplies(s => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  if (!modele) return null;

  const tous = modele.rubriques.flatMap(r => r.tests.map(test => ({ test, rubrique: r.libelle })));
  const vifs = tous.filter(x => !x.test.retire);
  const nbSansPhoto = vifs.filter(x => x.test.medias.length === 0).length;
  const montre = (test: BilanTest) => !sansPhoto || (!test.retire && test.medias.length === 0);
  const courant = tous.find(x => x.test.id === choisi) ?? tous.find(x => montre(x.test)) ?? tous[0];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onFermer}
          className="inline-flex h-11 items-center gap-1 rounded-lg border border-primary/50 bg-background px-3 text-sm hover:bg-accent"
        >
          <ArrowLeft className="h-4 w-4" /> {t("bilan.modeles")}
        </button>
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-bold uppercase tracking-tight">{modele.nom}</h1>
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {t("bilan.testsCount", { count: modele.nbTests })} · {modele.nbTestsAvecPhoto} {t('bilan.avecPhoto')}
          </p>
        </div>
      </header>

      {/* ⚠️ LA PHRASE QUI PERMET D'OSER. Sans elle, on n'édite pas un modèle de
          peur d'abîmer les bilans déjà passés — et le modèle se fige par
          prudence. Elle dit la garantie du schéma, elle ne la promet pas. */}
      <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
        {t("bilan.modifierNAffecteQue")} <strong className="text-foreground">{t("bilan.prochains")}</strong>{' '}
        {t("bilan.bilansDejaPassesGardent")}
      </p>

      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row">
        <Champ label={t('bilan.nom')} valeur={modele.nom} large
               onCommit={v => patch.mutate({ nom: v }, { onError: toastSaveError })} />
        <Champ label={t('common.description')} valeur={modele.description ?? ''} large
               onCommit={v => patch.mutate({ description: v || null }, { onError: toastSaveError })} />
      </section>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        <nav aria-label={t('bilan.tousLesTests')} className="flex flex-col gap-4 lg:w-80 lg:shrink-0">
          <div role="group" aria-label={t('bilan.filtrer')} className="flex gap-2">
            <button type="button" aria-pressed={!sansPhoto} onClick={() => setSansPhoto(false)}
                    className={cn('h-11 rounded-full border px-4 text-sm',
                      !sansPhoto ? 'border-primary bg-primary/15 text-primary' : 'border-border text-foreground hover:bg-accent')}>
              {t('bilan.tous')} · <span className="font-mono tabular-nums">{vifs.length}</span>
            </button>
            <button type="button" aria-pressed={sansPhoto} onClick={() => setSansPhoto(true)}
                    className={cn('h-11 rounded-full border px-4 text-sm',
                      sansPhoto ? 'border-primary bg-primary/15 text-primary' : 'border-border text-foreground hover:bg-accent')}>
              {t('bilan.sansPhoto')} · <span className="font-mono tabular-nums">{nbSansPhoto}</span>
            </button>
          </div>

          {modele.rubriques.map(r => (
            <div key={r.id} className="flex flex-col gap-0.5">
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => basculer(r.id)} aria-expanded={!replies.has(r.id)}
                        aria-label={t('bilan.replierLaRubrique', { libelle: r.libelle })}
                        className="grid h-11 w-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent">
                  <ChevronDown className={cn('h-4 w-4 transition-transform', replies.has(r.id) && '-rotate-90')} />
                </button>
                <input
                  defaultValue={r.libelle}
                  key={r.libelle}
                  aria-label={t("bilan.libelleDeLaRubrique", { libelle: r.libelle })}
                  onBlur={e => {
                    if (e.target.value !== r.libelle) {
                      patchRubrique.mutate({ rubriqueId: r.id, corps: { libelle: e.target.value } },
                                           { onError: toastSaveError });
                    }
                  }}
                  className="h-11 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold uppercase tracking-wider text-primary hover:border-border focus:border-border"
                />
                <button
                  type="button"
                  onClick={() => {
                    // Un test ajouté à une rubrique repliée doit se voir : on la rouvre.
                    setReplies(s => { const n = new Set(s); n.delete(r.id); return n; });
                    creerTest.mutate(
                      { rubriqueId: r.id,
                        corps: { libelle: t('bilan.nouveauTest'), mesure: 'aucune', bilateral: false } },
                      { onError: toastSaveError, onSuccess: cree => setChoisi(cree.id) });
                  }}
                  className="inline-flex h-11 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent"
                >
                  <Plus className="h-3.5 w-3.5" /> {t('bilan.test')}
                </button>
                <button
                  type="button"
                  title={t("bilan.supprimerRubrique")}
                  aria-label={t("bilan.supprimerRubrique")}
                  onClick={() => void (async () => {
                    if (!await confirm({
                      title: t("bilan.supprimerLaRubrique", { libelle: r.libelle }),
                      description: t("bilan.refuseSiRubriquePorteDesTests"),
                    })) return;
                    supprimerRubrique.mutate(r.id, { onError: toastSaveError });
                  })()}
                  className="grid h-11 w-11 place-items-center rounded-md text-muted-foreground hover:bg-accent"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {!replies.has(r.id) && r.tests.length === 0 && (
                <p className="px-2 py-1 text-xs text-muted-foreground">{t("bilan.aucunTestDansCetteRubrique")}</p>
              )}
              {!replies.has(r.id) && r.tests.filter(montre).map(test => {
                const actif = test.id === courant?.test.id;
                return (
                  <button key={test.id} type="button" onClick={() => setChoisi(test.id)}
                          aria-current={actif ? 'true' : undefined}
                          className={cn(
                            'flex min-h-9 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm',
                            actif ? 'bg-primary/15 font-semibold text-foreground' : 'text-foreground hover:bg-accent',
                            test.retire && 'opacity-50',
                          )}>
                    <span className="min-w-0 flex-1">
                      {test.libelle}
                      {test.retire && <span className="ml-2 text-xs font-normal text-muted-foreground">{t('bilan.retire')}</span>}
                    </span>
                    {test.medias.length > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground">
                        <ImageIcone className="h-3.5 w-3.5" aria-hidden /> {test.medias.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          <button
            type="button"
            onClick={() => creerRubrique.mutate({ libelle: t('bilan.nouvelleRubrique') },
                                                { onError: toastSaveError })}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-dashed border-border px-3 text-sm hover:bg-accent"
          >
            <Plus className="h-4 w-4" /> {t("bilan.ajouterUneRubrique")}
          </button>
        </nav>

        <div className="min-w-0 flex-1">
          {courant
            ? <EditeurDeTest key={courant.test.id} test={courant.test} modeleId={modeleId} rubrique={courant.rubrique} />
            : <p className="text-sm text-muted-foreground">{t('bilan.aucunTestDansLeModele')}</p>}
        </div>
      </div>
    </div>
  );
}

function Compteur({ nombre, libelle }: { nombre: number; libelle: string }) {
  return (
    <div className="flex flex-col">
      <span className="font-mono text-2xl tabular-nums text-foreground">{nombre}</span>
      <span className="text-xs text-muted-foreground">{libelle}</span>
    </div>
  );
}

/** ⚠️ Changer de club referme le modèle ouvert : sa photothèque n'est pas celle
 *  de l'autre club. */
export function BilanModelesView() {
  const { slug } = useSlugCourant();
  return <ModelesDuClub key={slug} />;
}

function ModelesDuClub() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [ouvert, setOuvert] = useState<string | null>(null);
  const { data: modeles = [] } = useBilanModeles(!ouvert);
  const creer = useCreerModele();
  const archiver = useArchiverModele();
  const supprimer = useSupprimerModele();

  if (ouvert) return <Composeur modeleId={ouvert} onFermer={() => setOuvert(null)} />;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-2 font-display text-3xl font-bold uppercase tracking-tight">
            <ClipboardList className="h-6 w-6 text-primary" />
            {t("bilan.modelesDeBilan")}
          </h1>
          <p className="text-sm text-muted-foreground">{t('bilan.unModeleFixe')}</p>
        </div>
        {/* ⚠️ UN SEUL POINT D'ENTRÉE POUR CRÉER, duplication comprise. On cherche
            « dupliquer » là où l'on crée, pas sur la carte de l'objet qu'on ne
            crée pas : posée en icône sur chaque ligne, la duplication était
            passée pour disparue. Dupliquer est LA VOIE NORMALE (§6) — personne
            ne recompose 32 protocoles à la main —, d'où une seule affordance, et
            ici. Même mécanique que « + Bloc » côté entraînement. */}
        <AjouterAvecMenu
          label={t("bilan.modele")}
          sources={modeles.map(m => ({ label: t("bilan.modeleEtTests", { nom: m.nom, count: m.nbTests }) }))}
          titreSources={t("bilan.dupliquerUnModele")}
          iconeSource={ClipboardList}
          alignement="droite"
          classeDeclencheur="inline-flex h-12 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          onChoisir={i => {
            const source = i === undefined ? undefined : modeles[i];
            creer.mutate(
              source
                ? { nom: t("bilan.copieDe", { nom: source.nom }), description: source.description, dupliquerDe: source.id }
                : { nom: t("bilan.nouveauModele") },
              { onError: toastSaveError, onSuccess: (m: BilanModele) => setOuvert(m.id) },
            );
          }}
        />
      </header>

      {modeles.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("bilan.aucunModele")}</p>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {modeles.map(m => (
          <li key={m.id}
              className={cn('flex flex-col gap-4 rounded-2xl border p-5',
                m.archive ? 'border-dashed border-border' : 'border-border bg-card')}>
            <div className="flex flex-col gap-1">
              <h2 className={cn('font-display text-2xl font-bold uppercase leading-tight tracking-tight',
                m.archive && 'text-muted-foreground')}>
                {m.nom}
                {m.archive && <span className="ml-2 align-middle font-sans text-xs font-normal normal-case tracking-normal">{t('bilan.archive')}</span>}
              </h2>
              {m.description && <p className="text-sm text-muted-foreground">{m.description}</p>}
            </div>
            <div className="flex gap-6">
              <Compteur nombre={m.nbTests} libelle={t('bilan.tests')} />
              <Compteur nombre={m.nbTestsAvecPhoto} libelle={t('bilan.avecPhoto')} />
              <Compteur nombre={m.nbBilans} libelle={t('bilan.bilansPasses')} />
            </div>
            <div className="mt-auto flex gap-2">
              <button
                type="button"
                onClick={() => setOuvert(m.id)}
                className="h-11 flex-1 rounded-lg border border-primary text-sm font-semibold text-primary hover:bg-primary/10"
              >
                {t('bilan.ouvrir')}
              </button>
              {/* ⚠️ ARCHIVER PLUTÔT QUE SUPPRIMER, et c'est le geste PRINCIPAL : un
                  modèle utilisé par des bilans ne se supprime pas (le serveur
                  refuse), parce que le lien qui relie ces bilans entre eux
                  disparaîtrait sans que personne ne le voie. */}
              <button
                type="button"
                title={m.archive ? t("bilan.remettreDansLesModeles") : t("bilan.archiverModele")}
                aria-label={m.archive ? t("bilan.remettreDansLesModeles") : t("bilan.archiverModele")}
                onClick={() => archiver.mutate({ modeleId: m.id, archive: !m.archive },
                                               { onError: toastSaveError })}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-accent"
              >
                {m.archive ? <Undo2 className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
              </button>
              <button
                type="button"
                title={t("bilan.supprimerDefinitivementModele")}
                aria-label={t("bilan.supprimerDefinitivementModele")}
                onClick={() => void (async () => {
                  if (!await confirm({
                    title: t("bilan.supprimerLeModele", { nom: m.nom }),
                    description: t("bilan.refuseSiModeleUtilise"),
                  })) return;
                  supprimer.mutate(m.id, { onError: toastSaveError });
                })()}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-accent"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

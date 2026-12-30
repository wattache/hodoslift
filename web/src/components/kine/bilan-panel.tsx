import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, Loader2, Lock, Plus, Trash2 } from 'lucide-react';

import {
  useBilanModelesDisponibles, useBilans, useCreerBilan, useSupprimerBilan,
} from '@/api/hooks/use-bilans';
import { todayIso } from '@/lib/dates';
import { formatJour } from '@/lib/dates-ui';
import { cn } from '@/lib/utils';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { toastSaveError } from '@/lib/save-error';

/** LA LISTE DES BILANS — la carte d'entrée, dans la page « Suivi kiné ».
 *
 *  ⚠️ ELLE NE FAIT QUE LISTER. Le bilan lui-même s'ouvre sur SA page
 *  (`/kine/bilans/:id`, cf. `views/bilan.tsx`) : 32 tests dépliés sous le
 *  questionnaire quotidien et son historique, c'est impraticable sur un téléphone.
 *
 *  Ce que la liste doit montrer sans qu'on ouvre : la date, l'avancement
 *  (« 12 / 32 ») et le fait qu'un bilan soit figé. C'est ce qui permet de choisir
 *  lequel reprendre.
 */
export function BilanPanel({ athleteId, lectureSeule }: {
  athleteId: string | null;
  /** `true` pour un consultant qui n'a pas le droit d'écrire ici. */
  lectureSeule: boolean;
}) {
  const { t: traduire } = useTranslation();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { data: bilans = [] } = useBilans(athleteId);
  const { data: dispo } = useBilanModelesDisponibles(athleteId);
  const creer = useCreerBilan(athleteId);
  const supprimer = useSupprimerBilan(athleteId);

  const modeles = dispo?.modeles ?? [];
  const [choix, setChoix] = useState(false);

  const ouvrir = (modeleId: string) => {
    if (creer.isPending) return;
    setChoix(false);
    creer.mutate({ modeleId, date: todayIso(), antecedents: null }, {
      onError: toastSaveError,
      // On ouvre le bilan neuf : le créer sans y aller obligerait à le retrouver
      // dans la liste juste après l'avoir demandé.
      onSuccess: b => navigate(`/kine/bilans/${b.id}`),
    });
  };

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-tight">
          <ClipboardList className="h-5 w-5 text-primary" />
          {traduire('suiviKine.bilans')}
        </h2>
        {/* ⚠️ PAS DE CHOIX QUAND IL N'Y EN A PAS. Avec un seul modèle — le cas de
            départ, et probablement pour longtemps — un sélecteur ferait faire un
            clic pour rien. Il n'apparaît qu'à partir de deux, et le bouton dit
            alors qu'il ouvre une liste. */}
        {!lectureSeule && modeles.length > 0 && (
          <button
            type="button"
            onClick={() => (modeles.length === 1 ? ouvrir(modeles[0].id) : setChoix(v => !v))}
            disabled={creer.isPending}
            aria-busy={creer.isPending}
            className="inline-flex h-12 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {creer.isPending
              ? <Loader2 className="h-4 w-4 animate-spin" />
              : <Plus className="h-4 w-4" />}
            {traduire('suiviKine.nouveauBilan')}
          </button>
        )}
        {/* Aucun modèle : on le DIT, plutôt que de masquer le bouton sans motif —
            un écran muet se diagnostique mal, surtout à distance. */}
        {!lectureSeule && modeles.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {traduire('suiviKine.aucunModeleDisponible')}
          </p>
        )}
      </header>

      {choix && (
        <ul className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-2">
          {modeles.map(m => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => ouvrir(m.id)}
                className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{m.nom}</span>
                  {m.description && (
                    <span className="block truncate text-xs text-muted-foreground">{m.description}</span>
                  )}
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                  {traduire('suiviKine.nbTests', { count: m.nbTests })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {bilans.length === 0 && (
        <p className="text-sm text-muted-foreground">{traduire('suiviKine.aucunBilan')}</p>
      )}

      {/* ⚠️ UNE CARTE PAR BILAN, comme pour les modèles. Ce qu'on lit sans ouvrir :
          sa date, s'il est en cours ou figé, et où il en est — c'est ce qui
          permet de choisir lequel reprendre. */}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {bilans.map(b => {
          const fige = b.statut === 'finalise';
          return (
            <li key={b.id} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-2xl font-bold uppercase leading-tight tracking-tight">
                    {formatJour(b.date)}
                  </h3>
                  <p className="truncate text-sm text-muted-foreground">{b.modeleNom}</p>
                </div>
                <span className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
                  fige ? 'border-border text-muted-foreground' : 'border-primary/50 text-primary',
                )}>
                  {fige && <Lock className="h-3 w-3" aria-hidden />}
                  {traduire(fige ? 'suiviKine.finalise' : 'suiviKine.enCours')}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono text-xl tabular-nums text-foreground">{b.testsRenseignes}</span>
                  <span className="font-mono tabular-nums"> / {b.testsTotal}</span> {traduire('bilan.tests')}
                </p>
                <div className="h-1.5 overflow-hidden rounded-full bg-border">
                  <div className="h-full origin-left rounded-full bg-primary"
                       style={{ transform: `scaleX(${b.testsRenseignes / Math.max(b.testsTotal, 1)})` }} />
                </div>
              </div>

              <div className="mt-auto flex gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/kine/bilans/${b.id}`)}
                  className="h-11 flex-1 rounded-lg border border-primary text-sm font-semibold text-primary hover:bg-primary/10"
                >
                  {traduire(fige || lectureSeule ? 'bilan.ouvrir' : 'bilan.reprendre')}
                </button>
                {!lectureSeule && !fige && (
                  <button
                    type="button"
                    title={traduire('suiviKine.supprimerBilanEnCours')}
                    aria-label={traduire('suiviKine.supprimerBilanEnCours')}
                    onClick={() => void (async () => {
                      if (!await confirm({
                        title: traduire('suiviKine.supprimerLeBilanDu', { date: formatJour(b.date) }),
                        description: traduire('suiviKine.resultatsPartentAvec'),
                      })) return;
                      supprimer.mutate(b.id, { onError: toastSaveError });
                    })()}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-accent"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

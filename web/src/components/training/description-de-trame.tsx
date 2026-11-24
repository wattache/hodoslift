import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, PenLine } from 'lucide-react';

import type { ProposalTurn, TrameProposal } from '@/api/types';
import { cn } from '@/lib/utils';

/** DÉCRIRE SES RETOUCHES, LES LIRE DANS LA GRILLE, PUIS LES CORRIGER.
 *
 *  Le coach écrit ce qu'il veut changer ; brokkr rend une trame PROPOSÉE, que
 *  l'aperçu juste en dessous montre avec son écart. Il peut alors répondre —
 *  corriger, compléter, lever une question — et chaque message retouche la
 *  proposition, pas la trame d'origine. Tant qu'il n'a pas cliqué « Appliquer »,
 *  rien n'est enregistré.
 *
 *  ⚠️ CE COMPOSANT NE DÉCIDE RIEN. Il ne sait ni ce qu'est une trame, ni ce que
 *  la proposition change : il affiche ce que brokkr a rendu (les réponses, les
 *  exercices inconnus) et remonte les gestes. L'état vit dans l'éditeur, parce
 *  que c'est lui qui tient l'aperçu.
 *
 *  ⚠️ UN EXERCICE INCONNU BLOQUE « APPLIQUER ». brokkr refuserait la ligne à
 *  l'enregistrement (`mouvement_inconnu`), et la trame entière avec elle : le
 *  coach crée l'entrée ou choisit un voisin d'abord. */
interface Props {
  /** `null` : pas de proposition en attente — seule la zone de saisie est montrée. */
  proposition: TrameProposal | null;
  /** Les tours déjà joués : ce que le coach a écrit, ce qui lui a été répondu. */
  echange: readonly ProposalTurn[];
  /** L'aperçu a-t-il trouvé une différence ? `null` tant qu'il n'a pas répondu. */
  change: boolean | null;
  /** « Appliquer » reportera aussi sur la semaine 1. */
  reporte: boolean;
  enLigne: boolean;
  redaction: boolean;
  application: boolean;
  onDecrire: (texte: string) => void;
  onCreer: (nom: string) => void;
  onRemplacer: (inconnu: string, par: string) => void;
  onAppliquer: () => void;
  onAbandonner: () => void;
}

export function DescriptionDeTrame({
  proposition, echange, change, reporte, enLigne, redaction, application,
  onDecrire, onCreer, onRemplacer, onAppliquer, onAbandonner,
}: Props) {
  const { t } = useTranslation();
  const [texte, setTexte] = useState('');
  // Un tour de plus est arrivé (ou l'échange est clos) : la zone se vide. Une
  // demande restée sans réponse garde son texte, le coach n'a pas à le retaper.
  useEffect(() => { setTexte(''); }, [echange.length]);

  const vide = texte.trim() === '';
  const envoiBloque = vide || redaction || application || !enLigne;
  const envoyer = () => { if (!envoiBloque) onDecrire(texte.trim()); };
  const saisie = (id: string, exemple: string, bouton: string, rangs: number) => (
    <>
      <textarea
        id={id}
        value={texte}
        onChange={e => setTexte(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); envoyer(); } }}
        rows={rangs}
        maxLength={2000}
        placeholder={exemple}
        disabled={redaction || application}
        className="w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-gold"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        {!enLigne && <span className="text-xs text-muted-foreground">{t('training.disponibleAuRetourDuReseau')}</span>}
        <button
          type="button"
          disabled={envoiBloque}
          onClick={envoyer}
          className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium',
            envoiBloque
              ? 'cursor-not-allowed bg-muted text-muted-foreground'
              : proposition ? 'border border-gold/50 text-gold hover:bg-gold/10'
                            : 'bg-gold text-gold-foreground hover:bg-gold/90')}
        >
          {redaction && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {redaction ? t('base.decrire.enCours') : bouton}
        </button>
      </div>
    </>
  );

  if (!proposition) {
    return (
      <div className="mb-3 rounded-lg border border-border/70 bg-background/40 p-3">
        <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold" htmlFor="description-de-trame">
          <PenLine className="h-3.5 w-3.5 text-gold" /> {t('base.decrire.titre')}
        </label>
        <p className="mb-2 text-xs text-muted-foreground">{t('base.decrire.aide')}</p>
        {saisie('description-de-trame', t('base.decrire.exemple'), t('base.decrire.proposer'), 3)}
      </div>
    );
  }

  const inconnus = proposition.unknownMovements;
  // `change === null` : l'aperçu de CETTE proposition n'est pas encore arrivé, il
  // n'y a donc pas de résumé à faire valider. Pendant qu'un tour se rédige, la
  // proposition à l'écran est sur le point de changer.
  const bloque = inconnus.length > 0 || application || redaction || !enLigne || change !== true;
  return (
    <div className="mb-3 rounded-lg border border-gold/40 bg-gold/5 p-3 text-xs">
      <p className="mb-2 font-semibold">{t('base.decrire.aVerifier')}</p>
      {/* L'ÉCHANGE, du plus ancien au plus récent. Une réponse est une NOTE, pas
          une alerte : le rédacteur y dit ce qu'il a fait ou ce qu'il demande. Ce
          qui bloque vraiment — un exercice inconnu — a son cadre rouge. */}
      <ol role="log" aria-label={t('base.decrire.echange')} className="mb-2 space-y-2">
        {echange.map((tour, i) => (
          <li key={i}>
            <p className="whitespace-pre-wrap border-l-2 border-gold/60 pl-2 font-medium">{tour.text}</p>
            {(tour.remarks ?? []).map((remarque, j) => (
              <p key={j} className="mt-1 whitespace-pre-wrap pl-2.5 text-muted-foreground">{remarque}</p>
            ))}
          </li>
        ))}
      </ol>
      {change === false && <p className="mb-2 text-muted-foreground">{t('base.decrire.rienNeChange')}</p>}
      {inconnus.map(inconnu => (
        <div key={inconnu.name} className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 px-2 py-1.5">
          <span className="font-medium text-destructive">{t('base.decrire.inconnu', { nom: inconnu.name })}</span>
          <button type="button" onClick={() => onCreer(inconnu.name)}
                  className="rounded border border-border px-2 py-0.5 hover:bg-muted">
            {t('base.decrire.creer')}
          </button>
          {inconnu.suggestions.map(voisin => (
            <button key={voisin} type="button" onClick={() => onRemplacer(inconnu.name, voisin)}
                    className="rounded border border-border px-2 py-0.5 hover:bg-muted">
              {t('base.decrire.remplacerPar', { nom: voisin })}
            </button>
          ))}
        </div>
      ))}
      <label className="sr-only" htmlFor="suite-de-l-echange">{t('base.decrire.suite')}</label>
      {saisie('suite-de-l-echange', t('base.decrire.suiteExemple'), t('base.decrire.envoyer'), 2)}
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-gold/20 pt-2">
        <button type="button" onClick={onAbandonner} disabled={application || redaction}
                className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-muted">
          {t('base.decrire.abandonner')}
        </button>
        <button type="button" onClick={onAppliquer} disabled={bloque}
                className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium',
                  bloque ? 'cursor-not-allowed bg-muted text-muted-foreground'
                         : 'bg-gold text-gold-foreground hover:bg-gold/90')}>
          {application && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {reporte ? t('base.decrire.appliquerEtReporter') : t('base.decrire.appliquer')}
        </button>
      </div>
    </div>
  );
}

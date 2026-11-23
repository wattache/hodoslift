import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, PenLine } from 'lucide-react';

import type { TrameProposal } from '@/api/types';
import { cn } from '@/lib/utils';

/** DÉCRIRE SES RETOUCHES, PUIS LES LIRE DANS LA GRILLE.
 *
 *  Le coach écrit ce qu'il veut changer ; brokkr rend une trame PROPOSÉE, que
 *  l'aperçu juste en dessous montre avec son écart. Tant qu'il n'a pas cliqué
 *  « Appliquer », rien n'est enregistré.
 *
 *  ⚠️ CE COMPOSANT NE DÉCIDE RIEN. Il ne sait ni ce qu'est une trame, ni ce que
 *  la proposition change : il affiche ce que brokkr a rendu (les remarques, les
 *  exercices inconnus) et remonte les gestes. L'état vit dans l'éditeur, parce
 *  que c'est lui qui tient l'aperçu.
 *
 *  ⚠️ UN EXERCICE INCONNU BLOQUE « APPLIQUER ». brokkr refuserait la ligne à
 *  l'enregistrement (`mouvement_inconnu`), et la trame entière avec elle : le
 *  coach crée l'entrée ou choisit un voisin d'abord. */
interface Props {
  /** `null` : pas de proposition en attente — la zone de saisie est montrée. */
  proposition: TrameProposal | null;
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
  proposition, change, reporte, enLigne, redaction, application,
  onDecrire, onCreer, onRemplacer, onAppliquer, onAbandonner,
}: Props) {
  const { t } = useTranslation();
  const [texte, setTexte] = useState('');

  if (!proposition) {
    const vide = texte.trim() === '';
    return (
      <div className="mb-3 rounded-lg border border-border/70 bg-background/40 p-3">
        <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold" htmlFor="description-de-trame">
          <PenLine className="h-3.5 w-3.5 text-gold" /> {t('base.decrire.titre')}
        </label>
        <p className="mb-2 text-xs text-muted-foreground">{t('base.decrire.aide')}</p>
        <textarea
          id="description-de-trame"
          value={texte}
          onChange={e => setTexte(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder={t('base.decrire.exemple')}
          disabled={redaction}
          className="w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-gold"
        />
        <div className="mt-2 flex items-center justify-end gap-2">
          {!enLigne && <span className="text-xs text-muted-foreground">{t('training.disponibleAuRetourDuReseau')}</span>}
          <button
            type="button"
            disabled={vide || redaction || !enLigne}
            onClick={() => onDecrire(texte.trim())}
            className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium',
              vide || redaction || !enLigne
                ? 'cursor-not-allowed bg-muted text-muted-foreground'
                : 'bg-gold text-gold-foreground hover:bg-gold/90')}
          >
            {redaction && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {redaction ? t('base.decrire.enCours') : t('base.decrire.proposer')}
          </button>
        </div>
      </div>
    );
  }

  const inconnus = proposition.unknownMovements;
  // `change === null` : l'aperçu de CETTE proposition n'est pas encore arrivé, il
  // n'y a donc pas de résumé à faire valider.
  const bloque = inconnus.length > 0 || application || !enLigne || change !== true;
  return (
    <div role="status" className="mb-3 rounded-lg border border-gold/40 bg-gold/5 p-3 text-xs">
      <p className="mb-2 font-semibold">{t('base.decrire.aVerifier')}</p>
      {/* Une NOTE, pas une alerte : le rédacteur y récapitule souvent ce qu'il a
          fait. Ce qui bloque vraiment — un exercice inconnu — a son cadre rouge. */}
      {proposition.remarks.map((remarque, i) => (
        <p key={i} className="mb-2 text-muted-foreground">{remarque}</p>
      ))}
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
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={onAbandonner} disabled={application}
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

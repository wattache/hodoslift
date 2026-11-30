import { useEffect, useState } from 'react';

import { api } from '@/api/client';
import type { BaseCompare, BlockBase, WeekCompared } from '@/api/types';
import { isFirebaseConfigured } from '@/firebase';

const isMock = !isFirebaseConfigured;

/** L'APERÇU DE LA SEMAINE QUE LA BASE PRODUIRAIT, ET CE QU'IL CHANGE (FRE-29).
 *
 *  ⚠️ CE N'EST PAS UN CALCUL LOCAL. La génération vit côté serveur ; garder
 *  l'aperçu ici laisserait LA MÊME RÈGLE ÉCRITE EN DEUX LANGUES, invisible
 *  jusqu'au jour où l'aperçu et la génération ne disent plus la même chose. Le
 *  serveur répond aux deux, et une spec brokkr vérifie qu'ils s'accordent.
 *
 *  ⚠️ L'ÉCART NON PLUS. Ce qu'une retouche change à la semaine 1 est calculé
 *  par brokkr, avec l'appariement que l'écriture (`alignWeek`) emprunte :
 *  l'écran annonce ce qui sera écrit, il ne le devine pas.
 *
 *  `reference` est la trame à laquelle comparer quand la semaine 1 ne peut pas
 *  servir de repère — celle d'avant une proposition.
 *
 *  ⚠️ PAS `useQuery`, ET C'EST DÉLIBÉRÉ. Ce qu'on interroge n'est pas une
 *  ressource : c'est un BROUILLON en cours de frappe, qui n'a ni identité ni
 *  cache à peupler. Une clé de requête construite sur son contenu créerait une
 *  entrée de cache par frappe — un cache qui grossit et ne resert jamais.
 *
 *  ⚠️ ET LE DERNIER MOT EST AU DERNIER APPEL. Deux aperçus peuvent être en vol :
 *  sans le drapeau `perime`, une réponse lente arrivée après une plus récente
 *  repeindrait l'écran avec un état ancien — le coach verrait sa modification
 *  s'annuler toute seule.
 *
 *  `relire` change quand la semaine 1 a été réécrite : l'écart se recalcule
 *  alors que la trame, elle, n'a pas bougé. */
export function useApercuSemaine(
  base: BlockBase, blockId: string, programId: string | null | undefined,
  reference?: BlockBase | null, relire = 0,
  /** Les natures de ligne dont on veut l'ÉCART : celles du domaine où l'on
   *  travaille. La semaine rendue, elle, est entière. */
  natures?: BaseCompare['natures'],
) {
  // ⚠️ `pour` : la trame dont cet aperçu parle. Tant que ce n'est pas celle qui
  // est à l'écran (une frappe plus récente, une réponse en vol), l'éditeur ne
  // laisse rien valider — le résumé décrirait une trame qu'on n'écrit pas.
  const [apercu, setApercu] = useState<(WeekCompared & { pour: BlockBase }) | null>(null);
  // Une CHAÎNE dans les dépendances : la liste est refaite à chaque rendu, et
  // relancerait l'aperçu à chaque fois.
  const portee = (natures ?? []).join(',');

  useEffect(() => {
    // En maquette il n'y a personne à qui demander, et on ne resimule pas : ce
    // serait réécrire ce qu'on vient de retirer.
    if (isMock || !programId) return;

    let perime = false;
    // Le même délai que les écritures de l'éditeur : une rafale de clics sur la
    // grille ne produit qu'un aperçu.
    const timer = setTimeout(() => {
      api.post<WeekCompared, BaseCompare>(
        `/programs/${programId}/blocks/${blockId}/base/week-diff`,
        { base, ...(reference ? { reference } : {}),
          ...(portee ? { natures: portee.split(',') as NonNullable<BaseCompare['natures']> } : {}) })
        .then(res => { if (!perime) setApercu({ ...res, pour: base }); })
        // ⚠️ SILENCIEUX, ET C'EST LE SEUL ENDROIT OÙ JE L'ACCEPTE : un aperçu
        // est une aide à la composition, pas une écriture. Un toast à chaque
        // frappe pendant une coupure réseau serait pire que l'aperçu figé.
        .catch(() => {});
    }, 400);

    return () => { perime = true; clearTimeout(timer); };
  }, [base, blockId, programId, reference, relire, portee]);

  return apercu;
}

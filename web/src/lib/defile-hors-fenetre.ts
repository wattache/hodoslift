import type { SyntheticEvent } from 'react';

const garderPourSoi = (e: SyntheticEvent) => e.stopPropagation();

/** À poser sur une liste flottante qui peut s'ouvrir depuis une fenêtre.
 *
 *  Une fenêtre Radix annule, au niveau du document, tout défilement hors d'elle.
 *  Or la liste est rendue à côté, dans `body` : sans ceci, ni la molette ni le
 *  doigt ne la font avancer. */
export const DEFILE_HORS_FENETRE = { onWheel: garderPourSoi, onTouchMove: garderPourSoi };

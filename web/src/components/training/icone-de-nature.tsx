import { Dumbbell, Flame, HeartPulse } from 'lucide-react';
import type { ExerciseKind } from '@/api/types';

/** La NATURE d'une ligne (FRE-10) en icône, la même dans la BASE et dans la
 *  semaine : haltère pour l'entraînement, flamme pour l'échauffement, cœur
 *  pour le kiné. L'entraînement reste discret — presque toutes les lignes en
 *  sont — et les deux autres portent leur couleur. */
export const ICONE_DE_NATURE = { training: Dumbbell, warmup: Flame, rehab: HeartPulse } as const;

export const TON_DE_NATURE = {
  training: 'text-muted-foreground/60 hover:text-foreground',
  warmup: 'text-[var(--warning)]',
  rehab: 'text-success',
} as const satisfies Record<ExerciseKind, string>;

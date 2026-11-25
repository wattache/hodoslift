import { useCallback } from 'react';

import { api } from '@/api/client';
import type { TexteDicte } from '@/api/types';
import { enWav } from '@/lib/wav';
import type { Transcrire } from '@/lib/dictee';

/** CE QUE LE COACH A DIT, TRANSCRIT PAR BROKKR avec le vocabulaire du programme.
 *
 *  ⚠️ HORS DE LA FILE HORS LIGNE : ce n'est pas une écriture, et une voix rejouée
 *  plus tard arriverait dans une zone qui a changé.
 *  ⚠️ `api.upload` : la route attend du MULTIPART (champ `audio`). */
export function useTranscription(programId: string | null | undefined, blockId: string): Transcrire | undefined {
  const transcrire = useCallback<Transcrire>(async (audio, langue) => {
    const fichier = new File([await enWav(audio)], 'dictee.wav', { type: 'audio/wav' });
    const { text } = await api.upload<TexteDicte>(
      `/programs/${programId}/blocks/${blockId}/base/dictation?lang=${encodeURIComponent(langue)}`,
      fichier, 'audio');
    return text;
  }, [programId, blockId]);
  return programId ? transcrire : undefined;
}

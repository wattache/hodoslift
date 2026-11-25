/** UN ENREGISTREMENT DU NAVIGATEUR, RAMENÉ À UN WAV 16 kHz MONO.
 *
 *  Chaque navigateur enregistre dans son format (Safari en AAC, Chrome et
 *  Firefox en Opus) ; le WAV est le seul que Google lit à coup sûr. 16 kHz mono
 *  suffit à la voix, et une minute pèse 1,92 Mo — sous la borne de brokkr
 *  (`dictee.AUDIO_MAX`). Le navigateur décode et rééchantillonne lui-même. */

export const FREQUENCE = 16_000;

/** Des échantillons dans [-1, 1], en WAV PCM 16 bits mono. */
export function wav(echantillons: Float32Array, frequence: number = FREQUENCE): ArrayBuffer {
  const tampon = new ArrayBuffer(44 + echantillons.length * 2);
  const v = new DataView(tampon);
  const ecrire = (position: number, texte: string) => {
    for (let i = 0; i < texte.length; i += 1) v.setUint8(position + i, texte.charCodeAt(i));
  };
  ecrire(0, 'RIFF');
  v.setUint32(4, 36 + echantillons.length * 2, true);
  ecrire(8, 'WAVE');
  ecrire(12, 'fmt ');
  v.setUint32(16, 16, true);            // taille du bloc fmt
  v.setUint16(20, 1, true);             // PCM
  v.setUint16(22, 1, true);             // mono
  v.setUint32(24, frequence, true);
  v.setUint32(28, frequence * 2, true); // octets par seconde
  v.setUint16(32, 2, true);             // octets par échantillon
  v.setUint16(34, 16, true);            // bits par échantillon
  ecrire(36, 'data');
  v.setUint32(40, echantillons.length * 2, true);
  echantillons.forEach((e, i) => {
    const borne = Math.max(-1, Math.min(1, e));
    v.setInt16(44 + i * 2, borne < 0 ? borne * 0x8000 : borne * 0x7fff, true);
  });
  return tampon;
}

/** L'enregistrement, décodé puis rééchantillonné à 16 kHz mono, en WAV. */
export async function enWav(enregistrement: Blob): Promise<Blob> {
  const contexte = new AudioContext();
  try {
    const son = await contexte.decodeAudioData(await enregistrement.arrayBuffer());
    const hors = new OfflineAudioContext(1, Math.ceil(son.duration * FREQUENCE), FREQUENCE);
    const source = hors.createBufferSource();
    source.buffer = son;
    source.connect(hors.destination);
    source.start();
    const rendu = await hors.startRendering();
    return new Blob([wav(rendu.getChannelData(0))], { type: 'audio/wav' });
  } finally {
    void contexte.close();
  }
}

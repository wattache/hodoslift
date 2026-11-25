import { describe, expect, it } from 'vitest';

import { langueDeDictee, texteDicte } from './dictee';
import { wav } from './wav';

/** MUTATIONS QUI ROUGISSENT : oublier ce que la zone portait avant ; coller sans
 *  espace ; garder les blancs de la transcription. */
describe('le texte de la zone après la dictée', () => {
  it('ajoute ce qui est dit à ce que la zone portait', () => {
    expect(texteDicte('dips au lundi', 'et trois séries de shrug')).toBe('dips au lundi et trois séries de shrug');
  });
  it('resserre les blancs de la transcription', () => {
    expect(texteDicte('', ' mardi tu ajoutes  pull over ')).toBe('mardi tu ajoutes pull over');
  });
  it('laisse la zone telle quelle quand rien n’est dit', () => {
    expect(texteDicte('dips au lundi ', '')).toBe('dips au lundi');
    expect(texteDicte('', ' ')).toBe('');
  });
});

describe('la langue de la dictée', () => {
  it('suit la langue de l’interface, le français à défaut', () => {
    expect(langueDeDictee('fr')).toBe('fr-FR');
    expect(langueDeDictee('en-GB')).toBe('en-US');
    expect(langueDeDictee('pl')).toBe('pl-PL');
    expect(langueDeDictee(undefined)).toBe('fr-FR');
  });
});

/** Le WAV que Google lit : un en-tête faux, et la transcription échoue en 503
 *  sans rien dire de plus. MUTATIONS QUI ROUGISSENT : la fréquence en dur ; le
 *  signe perdu ; un échantillon hors borne qui déborde. */
describe('le WAV envoyé à brokkr', () => {
  it('porte un en-tête PCM 16 bits mono à la bonne fréquence', () => {
    const v = new DataView(wav(new Float32Array([0, 0.5, -1, 2]), 16_000));
    const texte = (debut: number) => String.fromCharCode(...new Uint8Array(v.buffer, debut, 4));
    expect([texte(0), texte(8), texte(12), texte(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16_000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(8);
    expect(v.byteLength).toBe(44 + 8);
    expect([0, 1, 2, 3].map(i => v.getInt16(44 + i * 2, true))).toEqual([0, 16383, -32768, 32767]);
  });
});

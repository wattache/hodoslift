import { describe, expect, it } from 'vitest';
import { videoDeLaLigne } from './exercise';

const BIBLIOTHEQUE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const PROPRE = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';

describe('videoDeLaLigne', () => {
  /** Une ligne montre son lien propre, sinon la vidéo de démonstration que la
   *  bibliothèque tient pour son couple (exercice, variantes).
   *  MUTATIONS QUI ROUGISSENT : la vidéo de la bibliothèque ignorée (l'athlète
   *  ne voit rien tant que le coach n'a pas collé un lien ligne par ligne) ; la
   *  bibliothèque qui passe devant le lien posé sur la ligne. */
  it('sans lien propre, la vidéo de la bibliothèque', () => {
    expect(videoDeLaLigne({ link: '', video: BIBLIOTHEQUE })).toBe(BIBLIOTHEQUE);
    expect(videoDeLaLigne({ link: null, video: BIBLIOTHEQUE })).toBe(BIBLIOTHEQUE);
  });

  it('le lien posé sur la ligne passe devant', () => {
    expect(videoDeLaLigne({ link: PROPRE, video: BIBLIOTHEQUE })).toBe(PROPRE);
  });

  it('ni l’un ni l’autre : rien à montrer — et un lien d’espaces n’en est pas un', () => {
    expect(videoDeLaLigne({ link: '', video: null })).toBeNull();
    expect(videoDeLaLigne({ link: '   ', video: null })).toBeNull();
    expect(videoDeLaLigne({})).toBeNull();
  });
});

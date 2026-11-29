import { describe, expect, it } from 'vitest';

import { coteDe, cotesCoches } from './bilan-mesures';

describe('le côté d’une gêne ou d’une douleur : deux cases, une valeur', () => {
  it.each([
    [{ gauche: false, droite: false }, null],
    [{ gauche: true, droite: false }, 'gauche'],
    [{ gauche: false, droite: true }, 'droite'],
    // ⚠️ Les deux cases cochées S'ÉCRIVENT : ce n'est pas l'absence de côté.
    [{ gauche: true, droite: true }, 'les_deux'],
  ] as const)('%o ↔ %s', (cases, valeur) => {
    expect(coteDe(cases)).toBe(valeur);
    expect(cotesCoches(valeur)).toEqual(cases);
  });

  it('un résultat que le serveur n’a pas encore rendu ne coche rien', () => {
    expect(cotesCoches(undefined)).toEqual({ gauche: false, droite: false });
  });
});

import { describe, expect, it } from 'vitest';

import { langueDeDictee, texteDicte } from './dictee';

const morceaux = (...dits: string[]) =>
  Object.assign(dits.map(transcript => [{ transcript }]), { length: dits.length });

/** MUTATIONS QUI ROUGISSENT : ne lire que le dernier morceau ; oublier ce que la
 *  zone portait avant ; coller sans espace. */
describe('le texte de la zone pendant la dictée', () => {
  it('ajoute ce qui est dit à ce que la zone portait', () => {
    expect(texteDicte('dips au lundi', morceaux('et trois séries de shrug'))).toBe('dips au lundi et trois séries de shrug');
  });
  it('relit tous les morceaux, le dernier étant encore en cours', () => {
    expect(texteDicte('', morceaux('mardi tu ajoutes ', ' pull over', ' trois fois huit'))).toBe('mardi tu ajoutes pull over trois fois huit');
  });
  it('laisse la zone telle quelle tant que rien n’est dit', () => {
    expect(texteDicte('dips au lundi ', morceaux())).toBe('dips au lundi');
    expect(texteDicte('', morceaux(' '))).toBe('');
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

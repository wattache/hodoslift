import { describe, expect, it } from 'vitest';
import { domaineApresBascule } from './library';

describe('domaineApresBascule', () => {
  /** Deux pastilles, « Renfo » et « Kiné » : les deux allumées, l'exercice est
   *  partagé. MUTATIONS QUI ROUGISSENT : la dernière pastille qui s'éteint (un
   *  exercice qui ne sert à personne) ; une bascule qui remplace au lieu
   *  d'ajouter (Y RAISE passerait au kiné seul d'un clic). */
  it('allumer l’autre pastille partage l’exercice', () => {
    expect(domaineApresBascule('coach', 'kine')).toBe('les_deux');
    expect(domaineApresBascule('kine', 'coach')).toBe('les_deux');
  });

  it('éteindre une des deux le laisse à l’autre', () => {
    expect(domaineApresBascule('les_deux', 'coach')).toBe('kine');
    expect(domaineApresBascule('les_deux', 'kine')).toBe('coach');
  });

  it('il en reste toujours une : éteindre la dernière ne change rien', () => {
    expect(domaineApresBascule('coach', 'coach')).toBe('coach');
    expect(domaineApresBascule('kine', 'kine')).toBe('kine');
  });
});

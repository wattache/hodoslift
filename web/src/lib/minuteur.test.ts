import { describe, expect, it } from 'vitest';

import { allonger, formatDecompte, lancerUnAmrap, lancerUnEmom, lancerUnRepos, lire, mettreEnPause, passage,
         relireMinuteur, reprendre } from './minuteur';

const T0 = 1_000_000;

describe('le minuteur de la séance', () => {
  /** LA PROMESSE : quitter l'app ne l'arrête pas. Rien ne tourne entre deux
   *  lectures — on relit dix minutes plus tard, et le temps est juste.
   *  MUTATION QUI ROUGIT : compter les lectures au lieu des instants. */
  it('reste juste quand on revient longtemps après, sans aucune lecture entre-temps', () => {
    const repos = lancerUnRepos(180_000, T0);
    expect(lire(repos, T0 + 72_000).resteMs).toBe(108_000);
    const emom = lancerUnEmom(60_000, 8, T0);
    const auRetour = lire(emom, T0 + 2 * 60_000 + 18_000);
    expect(auRetour.tour).toBe(3);
    expect(formatDecompte(auRetour.resteMs)).toBe('0:42');
  });

  it('survit au disque : ce qui est relu reprend où il en était', () => {
    const relu = relireMinuteur(JSON.parse(JSON.stringify(lancerUnRepos(180_000, T0, 'ligne-1'))));
    expect(relu?.ligneId).toBe('ligne-1');
    expect(lire(relu!, T0 + 60_000).resteMs).toBe(120_000);
    expect(relireMinuteur({ genre: 'sablier', intervalleMs: 1, tours: 1, cumulMs: 0, enMarcheDepuis: null })).toBeNull();
  });

  it('un repos dépassé compte en négatif, et « +30 s » allonge sans toucher l\'écoulé', () => {
    const repos = lancerUnRepos(180_000, T0);
    const depasse = lire(repos, T0 + 220_000);
    expect(depasse.fini).toBe(true);
    expect(formatDecompte(depasse.resteMs)).toBe('+0:40');
    expect(lire(allonger(repos, 30_000), T0 + 60_000).resteMs).toBe(150_000);
  });

  it('la pause gèle le temps, la reprise repart de là', () => {
    const emom = mettreEnPause(lancerUnEmom(60_000, 8, T0), T0 + 30_000);
    expect(lire(emom, T0 + 600_000).resteMs).toBe(30_000);
    expect(lire(reprendre(emom, T0 + 600_000), T0 + 610_000).resteMs).toBe(20_000);
  });

  it('un EMOM s\'arrête à zéro sur son dernier tour, un AMRAP à la fin de sa durée', () => {
    const fin = lire(lancerUnEmom(60_000, 8, T0), T0 + 9 * 60_000);
    expect(fin).toMatchObject({ resteMs: 0, tour: 8, fini: true });
    expect(lire(lancerUnAmrap(720_000, T0), T0 + 700_000).resteMs).toBe(20_000);
  });

  it('signale le changement de tour d\'un EMOM et la fin d\'un repos', () => {
    const emom = lancerUnEmom(60_000, 8, T0);
    expect(passage(emom, T0 + 59_000, T0 + 61_000)).toBe('tour');
    expect(passage(emom, T0 + 10_000, T0 + 20_000)).toBeNull();
    expect(passage(lancerUnRepos(60_000, T0), T0 + 59_500, T0 + 60_500)).toBe('fin');
  });

  it('affiche la seconde entamée tant qu\'il reste du temps', () => {
    expect(formatDecompte(107_200)).toBe('1:48');
    expect(formatDecompte(0)).toBe('0:00');
    expect(formatDecompte(400)).toBe('0:01');
  });
});

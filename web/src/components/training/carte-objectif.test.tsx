// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import i18next from 'i18next';
import { afterEach, describe, expect, it } from 'vitest';

import '@/i18n';
import type { BlockObjective } from '@/api/types';
import { CarteObjectif } from './block-objectives-editor';

await i18next.changeLanguage('fr');
afterEach(cleanup);

/** UNE CASE PAR SEMAINE (FRE-267) — William, 14/11, sur la maquette B. Le plan
 *  s'affiche dès le début du bloc, avant la première séance : c'est ce qui
 *  remplace « rien de comparable ». */
const objectif = (semaines: { semaine: number; prevu: number | null; fait: number | null }[],
                  etat: 'en_route' | 'sans_mesure' = 'sans_mesure'): BlockObjective => ({
  id: 'o1', exercise: 'SQUAT', variant: '', format: '', clusterMode: '', clusterRest: '', tempo: '',
  sets: '4', reps: '4', weightMin: '70', weightMax: '', assistance: '', atteintLe: null, source: 'principe', tier: 1,
  avancement: { etat, fait: null, semaine: null, depart: null, reste: null, jauge: null, semaines },
} as BlockObjective);

const etats = (c: HTMLElement) => [...c.querySelectorAll('[data-semaines] [data-etat]')].map(e => e.getAttribute('data-etat'));
const libelles = (c: HTMLElement) => [...c.querySelectorAll('[data-semaines] > div:last-child > span')].map(e => e.textContent);

describe('l’avancement semaine par semaine', () => {
  it('avant la première séance : le plan, la S1 à jouer', () => {
    const { container } = render(<CarteObjectif peutEcrire={false} o={objectif([
      { semaine: 1, prevu: 62.5, fait: null }, { semaine: 2, prevu: 65, fait: null },
      { semaine: 3, prevu: 67.5, fait: null }, { semaine: 4, prevu: 70, fait: null }])} />);
    expect(etats(container)).toEqual(['prochaine', 'a-venir', 'a-venir', 'a-venir']);
    expect(libelles(container)).toEqual(['62,5', '65', '67,5', '70']);
  });

  /** MUTATION QUI ROUGIT : remplir toute semaine jouée — une S2 sous le plan
   *  passerait pour tenue. */
  it('tenue, jouée en dessous, prochaine : trois états distincts', () => {
    const { container } = render(<CarteObjectif peutEcrire={false} o={objectif([
      { semaine: 1, prevu: 62.5, fait: 62.5 }, { semaine: 2, prevu: 65, fait: 62.5 },
      { semaine: 3, prevu: 67.5, fait: null }, { semaine: 4, prevu: 70, fait: null }], 'en_route')} />);
    expect(etats(container)).toEqual(['tenue', 'sous', 'prochaine', 'a-venir']);
    expect(libelles(container)).toEqual(['62,5', '62,5', '67,5', '70']);
  });

  it('sans plan ni semaine jouée, pas de cases', () => {
    const { container } = render(<CarteObjectif peutEcrire={false} o={objectif([])} />);
    expect(container.querySelector('[data-semaines]')).toBeNull();
    expect(container.textContent).toContain('pas encore fait sur ce bloc');
  });
});

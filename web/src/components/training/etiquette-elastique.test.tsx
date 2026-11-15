// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { EtiquetteElastique } from './etiquette-elastique';

beforeAll(async () => { await i18n.changeLanguage('fr'); });
afterEach(cleanup);

/** William, 15/11 : un signe − / + ne se lisait pas, « RB30 aide » en texte brut
 *  était laid. La bande garde son chiffre, le sens passe en étiquette.
 *  MUTATION QUI ROUGIT : ignorer `resiste`. */
describe('l’étiquette d’un élastique', () => {
  it('dit « aide » pour une bande qui aide', () => {
    render(<EtiquetteElastique bande="RB30" resiste={false} />);
    expect(screen.getByText('RB30')).toBeTruthy();
    expect(screen.getByText('aide')).toBeTruthy();
  });
  it('dit « résiste » pour une bande qui résiste', () => {
    render(<EtiquetteElastique bande="RB15" resiste />);
    expect(screen.getByText('résiste')).toBeTruthy();
  });
});

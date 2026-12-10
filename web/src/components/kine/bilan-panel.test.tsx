// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import i18n from '@/i18n';
import { BilanPanel } from './bilan-panel';

const creation = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));
vi.mock('@/api/hooks/use-bilans', () => ({
  useBilans: () => ({ data: [] }),
  useBilanModelesDisponibles: () => ({
    data: { modeles: [{ id: 'm1', nom: 'Bilan', description: null, nbTests: 32 }] },
  }),
  useCreerBilan: () => creation,
  useSupprimerBilan: () => ({ mutate: vi.fn(), isPending: false }),
}));

beforeAll(async () => { await i18n.changeLanguage('fr'); });
afterEach(() => { cleanup(); creation.mutate.mockReset(); creation.isPending = false; });

const bouton = () => screen.getByRole('button', { name: /Nouveau bilan/ });

/** « Nouveau bilan » CRÉE au premier clic : un second clic pendant l'envoi en
 *  créerait un autre. Le bouton se fige le temps de la création.
 *  MUTATION QUI ROUGIT : retirer `disabled` et la garde de `ouvrir`. */
it('pendant la création, le bouton est désactivé et un clic n’envoie rien', () => {
  creation.isPending = true;
  render(<MemoryRouter><BilanPanel athleteId="a1" lectureSeule={false} /></MemoryRouter>);
  expect(bouton().hasAttribute('disabled')).toBe(true);
  fireEvent.click(bouton());
  expect(creation.mutate).not.toHaveBeenCalled();
});

it('au repos, un clic crée le bilan', () => {
  render(<MemoryRouter><BilanPanel athleteId="a1" lectureSeule={false} /></MemoryRouter>);
  fireEvent.click(bouton());
  expect(creation.mutate).toHaveBeenCalledTimes(1);
});

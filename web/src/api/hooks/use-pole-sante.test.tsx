// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import type { Patient } from '@/api/types';

/** LES LISTES DU PÔLE SANTÉ SE DEMANDENT BORNÉES.
 *
 *  brokkr borne ce qu'on lui nomme : la structure sélectionnée pour les patients
 *  et les signalements, la fiche ouverte pour les kinés qu'on peut lui attribuer.
 *  Un hook qui ne nomme rien reçoit tout — le patient d'une structure paraît
 *  dans l'autre, et la fiche se voit offrir les kinés d'ailleurs.
 *
 *  Vues rouges, une faute par test : le paramètre retiré de l'URL, la clé de
 *  cache sans la structure, l'interrupteur qui vise la clé d'avant. */

const monde = vi.hoisted(() => ({
  slug: 'elgustolift' as string | null,
  get: vi.fn<(chemin: string) => Promise<unknown>>(async () => []),
  patch: vi.fn<(chemin: string, corps: unknown) => Promise<unknown>>(() => new Promise(() => {})),
}));
vi.mock('@/firebase', () => ({ isFirebaseConfigured: true }));
vi.mock('@/api/client', () => ({ api: { get: monde.get, patch: monde.patch } }));
vi.mock('@/api/hooks/use-structure-choisie', () => ({
  useSlugCourant: () => ({ slug: monde.slug, pret: true }),
}));

import { usePatients, useRangerLeSuivi } from './use-pole-sante';
import { useSignalements } from './use-signalements';
import { useKines } from './use-users';

const monter = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
};

afterEach(() => { monde.get.mockClear(); monde.patch.mockClear(); monde.slug = 'elgustolift'; });

it('les patients se demandent dans la structure sélectionnée', async () => {
  const { wrapper } = monter();
  renderHook(() => usePatients(), { wrapper });
  await waitFor(() => expect(monde.get).toHaveBeenCalledWith('/pole-sante/patients?structure=elgustolift'));
});

it('les signalements aussi, sans perdre leur fenêtre', async () => {
  const { wrapper } = monter();
  renderHook(() => useSignalements(7), { wrapper });
  await waitFor(() => expect(monde.get).toHaveBeenCalledWith('/athletes/signalements?jours=7&structure=elgustolift'));
});

it('changer de structure relit les deux listes, sans servir celles d’avant', async () => {
  const { wrapper } = monter();
  const { rerender } = renderHook(() => ({ p: usePatients(), s: useSignalements() }), { wrapper });
  await waitFor(() => expect(monde.get).toHaveBeenCalledTimes(2));

  monde.slug = 'french-forge';
  rerender();
  await waitFor(() => {
    expect(monde.get).toHaveBeenCalledWith('/pole-sante/patients?structure=french-forge');
    expect(monde.get).toHaveBeenCalledWith('/athletes/signalements?jours=30&structure=french-forge');
  });
});

it('les kinés se demandent pour LA FICHE, pas pour la structure affichée', async () => {
  const { wrapper } = monter();
  renderHook(() => useKines('fiche 1', true), { wrapper });
  await waitFor(() => expect(monde.get).toHaveBeenCalledWith('/kines?athlete=fiche%201'));
});

it('l’interrupteur déplace le patient dans la liste de SA structure, sous le doigt', async () => {
  const { client, wrapper } = monter();
  const theo = { athleteId: 'a-theo', suiviTermineLe: null } as Patient;
  client.setQueryData(['patients', 'elgustolift'], [theo]);

  const { result } = renderHook(() => useRangerLeSuivi(), { wrapper });
  // L'écriture ne répond jamais : ce qu'on lit est la réponse optimiste.
  act(() => { result.current.mutate({ athleteId: 'a-theo', termine: true }); });
  await waitFor(() => expect(
    client.getQueryData<Patient[]>(['patients', 'elgustolift'])?.[0].suiviTermineLe,
  ).toEqual(expect.any(String)));
});

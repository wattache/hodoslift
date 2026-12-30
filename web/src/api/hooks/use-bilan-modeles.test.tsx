// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

/** UN MODÈLE DE BILAN EST AU CLUB QU'ON REGARDE : on y lit, on y crée, on y dépose.
 *
 *  Vues rouges, une faute par test : la structure retirée du corps de création ou de
 *  l'adresse de dépôt (le modèle naît dans le PREMIER club du kiné, pas dans celui
 *  de l'écran), la clé de cache sans le club, puis sans l'athlète. */

const monde = vi.hoisted(() => ({
  slug: 'scappulift',
  get: vi.fn<(chemin: string) => Promise<unknown>>(async () => []),
  post: vi.fn<(chemin: string, corps: unknown) => Promise<unknown>>(async () => ({ id: 'm1' })),
  upload: vi.fn<(chemin: string, fichier: File) => Promise<unknown>>(async () => ({ id: 'p1' })),
}));
vi.mock('@/firebase', () => ({ isFirebaseConfigured: true }));
vi.mock('@/api/client', () => ({ api: { get: monde.get, post: monde.post, upload: monde.upload } }));
vi.mock('@/api/hooks/use-structure-choisie', () => ({
  useSlugCourant: () => ({ slug: monde.slug, pret: true }),
}));

import { useMediasDemo, useTeleverserMedia } from './use-bilan-medias';
import { useBilanModeles, useCreerModele } from './use-bilan-modeles';
import { useBilanModelesDisponibles } from './use-bilans';

const monter = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
};

afterEach(() => { vi.clearAllMocks(); monde.slug = 'scappulift'; });

it('la liste et les photos se demandent dans le club, et se relisent quand on en change', async () => {
  const { rerender } = renderHook(() => ({ m: useBilanModeles(), p: useMediasDemo(true) }), { wrapper: monter() });
  await waitFor(() => {
    expect(monde.get).toHaveBeenCalledWith('/bilan-modeles?structure=scappulift');
    expect(monde.get).toHaveBeenCalledWith('/bilan-medias-demo?structure=scappulift');
  });
  monde.slug = 'french-forge';
  rerender();
  await waitFor(() => {
    expect(monde.get).toHaveBeenCalledWith('/bilan-modeles?structure=french-forge');
    expect(monde.get).toHaveBeenCalledWith('/bilan-medias-demo?structure=french-forge');
  });
});

it('ce qu’on crée ou dépose naît dans le club de l’écran', async () => {
  const { result } = renderHook(() => ({ creer: useCreerModele(), deposer: useTeleverserMedia() }), { wrapper: monter() });
  await result.current.creer.mutateAsync({ nom: 'Cycliste' });
  expect(monde.post).toHaveBeenCalledWith('/bilan-modeles', { nom: 'Cycliste', structure: 'scappulift' });
  const photo = new File(['x'], 'a.png');
  await result.current.deposer.mutateAsync(photo);
  expect(monde.upload).toHaveBeenCalledWith('/bilan-medias-demo?structure=scappulift', photo);
});

it('les modèles proposables se demandent par athlète : ceux de l’un ne servent pas à l’autre', async () => {
  const { rerender } = renderHook(({ id }) => useBilanModelesDisponibles(id), { wrapper: monter(), initialProps: { id: 'lea' } });
  await waitFor(() => expect(monde.get).toHaveBeenCalledWith('/athletes/lea/bilans/modeles'));
  rerender({ id: 'theo' });
  await waitFor(() => expect(monde.get).toHaveBeenCalledWith('/athletes/theo/bilans/modeles'));
});

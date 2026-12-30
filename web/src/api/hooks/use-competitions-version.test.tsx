// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

/** DEUX COACHS AU MÊME PLATEAU. Un envoi remplace la liste des participants : il
 *  doit donc présenter la version de la liste qu'on a MODIFIÉE, pas la plus
 *  fraîche du cache — sinon il efface le verdict de l'autre avec sa bénédiction. */
vi.mock('@/firebase', () => ({ isFirebaseConfigured: true, auth: null }));
vi.mock('@/api/hooks/use-structure-choisie', () => ({ useSlugCourant: () => ({ slug: 'ff', pret: true }) }));
const patch = vi.fn();
vi.mock('@/api/client', async () => ({
  ...(await vi.importActual<typeof import('@/api/client')>('@/api/client')), api: { patch, get: vi.fn(async () => []) },
}));
const { usePatchCompetition } = await import('@/api/hooks/use-competitions');

let qc: QueryClient;
const cache = () => (qc.getQueryData(['competitions', 'ff']) as { version: string; participants: { name: string }[] }[])[0];
const monter = () => renderHook(() => usePatchCompetition(), {
  wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
}).result;
const participants = (name: string) => ({ participants: [{ name, movements: [] }] }) as never;

beforeEach(() => {
  patch.mockReset();
  qc = new QueryClient();
  qc.setQueryData(['competitions', 'ff'], [{ id: 'c1', version: 'v2', participants: [{ name: 'Lea' }] }]);
});

it('présente la version de la liste MODIFIÉE, même si le cache en a reçu une plus fraîche', async () => {
  patch.mockResolvedValue({ version: 'v3' });
  const m = monter();
  await act(async () => { await m.current.mutateAsync({ id: 'c1', patch: participants('Paul'), lecture: { current: 'v1' } }); });
  expect(patch.mock.calls[0][1].version).toBe('v1');
});

it('mais suit ses PROPRES écritures : deux envois de suite ne se refusent pas l’un l’autre', async () => {
  patch.mockResolvedValueOnce({ version: 'v3' }).mockResolvedValueOnce({ version: 'v4' });
  const m = monter();
  const lecture = { current: 'v2' };
  await act(async () => {
    const un = m.current.mutateAsync({ id: 'c1', patch: participants('Paul'), lecture });
    const deux = m.current.mutateAsync({ id: 'c1', patch: participants('Paule'), lecture });
    await Promise.all([un, deux]);
  });
  expect(patch.mock.calls.map(c => c[1].version)).toEqual(['v2', 'v3']);
});

it('le cache garde la liste ET sa version ensemble, dès l’acquittement', async () => {
  patch.mockResolvedValue({ version: 'v3' });
  const m = monter();
  await act(async () => { await m.current.mutateAsync({ id: 'c1', patch: participants('Paul'), lecture: { current: 'v2' } }); });
  expect(cache()).toMatchObject({ version: 'v3', participants: [{ name: 'Paul' }] });
});

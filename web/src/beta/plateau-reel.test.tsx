// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** LE PLATEAU, DE LA CASE AU SERVEUR. ⚠️ La version est ici ce qu'elle est chez
 *  brokkr : une EMPREINTE du contenu, pas un compteur. Revenir à une liste déjà
 *  vue rend une version déjà vue. */
vi.mock('@/firebase', () => ({ isFirebaseConfigured: true, auth: null }));
vi.mock('@/api/hooks/use-structure-choisie', () => ({ useSlugCourant: () => ({ slug: 'ff', pret: true }) }));
const patch = vi.fn(); const get = vi.fn();
vi.mock('@/api/client', async () => ({
  ...(await vi.importActual<typeof import('@/api/client')>('@/api/client')), api: { patch, get },
}));
const toastSaveError = vi.fn();
vi.mock('@/lib/save-error', async () => ({
  ...(await vi.importActual<typeof import('@/lib/save-error')>('@/lib/save-error')), toastSaveError,
}));
const { ApiError } = await import('@/api/client');
const { usePatchCompetition, useCompetitions } = await import('@/api/hooks/use-competitions');
const { useParticipants } = await import('./use-participants');

let qc: QueryClient;
let no = 0;
let bdd: { id: string; name: string; participants: unknown[] };
const empreinte = () => `h:${JSON.stringify([bdd.name, bdd.participants])}`;
const lue = () => ({ ...structuredClone(bdd), version: empreinte() });
const liste = (nom: string) => [{ name: nom, movements: [] }] as never;
const attendre = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const plateau = () => renderHook(() => {
  const { data = [] } = useCompetitions();
  const m = usePatchCompetition();
  return useParticipants(data[0] as never, m.isPending, (p, lecture) => m.mutateAsync({ id: bdd.id, patch: p as never, lecture }));
}, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });

beforeEach(() => {
  vi.useFakeTimers();
  patch.mockReset(); get.mockReset(); toastSaveError.mockReset();
  bdd = { id: `c${++no}`, name: 'Open', participants: [{ name: 'Lea', movements: [] }] };
  get.mockImplementation(async () => [lue()]);
  patch.mockImplementation(async (_url: string, { version, ...champs }: { version: string }) => {
    if (version !== empreinte()) throw new ApiError(409, 'périmée');
    Object.assign(bdd, structuredClone(champs));
    return { version: empreinte() };
  });
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['competitions', 'ff'], [lue()]);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('un verdict posé, annulé, reposé : chaque saisie s’écrit', async () => {
  const { result } = plateau();
  for (const nom of ['Bon', 'Lea', 'Bon', 'Lea', 'Bon']) {
    act(() => { result.current.poser(liste(nom)); });
    await attendre(1_000);
    expect(bdd.participants[0]).toMatchObject({ name: nom });
  }
  expect(toastSaveError).not.toHaveBeenCalled();
});

it('une saisie faite pendant un envoi part après lui, sans se faire refuser', async () => {
  const { result } = plateau();
  const vrai = patch.getMockImplementation()!;
  patch.mockImplementationOnce(async (...a) => { await new Promise(r => setTimeout(r, 2_000)); return vrai(...a); });
  act(() => { result.current.poser(liste('Un')); });
  await attendre(700);
  act(() => { result.current.poser(liste('Deux')); });
  await attendre(5_000);
  expect(bdd.participants[0]).toMatchObject({ name: 'Deux' });
  expect(toastSaveError).not.toHaveBeenCalled();
});

it('renommer la compétition pendant une saisie ne la fait pas refuser', async () => {
  const { result } = plateau();
  act(() => { result.current.poser(liste('Un')); });
  act(() => { void result.current.ecrire({ name: 'Open 2' }); });
  await attendre(2_000);
  expect(bdd).toMatchObject({ name: 'Open 2', participants: [{ name: 'Un' }] });
  expect(toastSaveError).not.toHaveBeenCalled();
});

it('un envoi qui échoue laisse la saisie à l’écran, le dit, et repart', async () => {
  const { result } = plateau();
  patch.mockImplementationOnce(async () => { await new Promise(r => setTimeout(r, 150)); throw new TypeError('Failed to fetch'); });
  act(() => { result.current.poser(liste('Saisi')); });
  await attendre(2_000);
  expect(result.current.participants[0].name).toBe('Saisi');
  expect(toastSaveError).toHaveBeenCalledTimes(1);
  await attendre(60_000);
  expect(bdd.participants[0]).toMatchObject({ name: 'Saisi' });
});

it('un autre coach a écrit : la saisie est refusée, et l’écran montre la sienne', async () => {
  const { result } = plateau();
  bdd.participants = [{ name: 'Lea', movements: [] }, { name: 'Paul', movements: [] }];
  act(() => { result.current.poser(liste('Saisi')); });
  await attendre(2_000);
  expect(toastSaveError).toHaveBeenCalledTimes(1);
  expect(result.current.participants.map(p => p.name)).toEqual(['Lea', 'Paul']);
});

it('quitter l’écran : la dernière saisie part, et son échec se dit', async () => {
  const { result, unmount } = plateau();
  patch.mockRejectedValue(new TypeError('Failed to fetch'));
  act(() => { result.current.poser(liste('Saisi')); });
  unmount();
  await attendre(300);
  expect(patch).toHaveBeenCalledTimes(1);
  expect(toastSaveError).toHaveBeenCalledTimes(1);
});

it('fermer l’onglet pendant le calme : la saisie part, et le navigateur demande', async () => {
  const { result } = plateau();
  act(() => { result.current.poser(liste('Saisi')); });
  const fermeture = new Event('beforeunload', { cancelable: true });
  act(() => { window.dispatchEvent(fermeture); });
  expect(fermeture.defaultPrevented).toBe(true);
  await attendre(0);
  expect(patch).toHaveBeenCalledTimes(1);
});

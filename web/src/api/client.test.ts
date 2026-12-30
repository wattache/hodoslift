import { afterEach, expect, it, vi } from 'vitest';

vi.stubEnv('VITE_BROKKR_URL', 'https://brokkr.test');
vi.mock('@/firebase', () => ({ auth: { currentUser: { getIdToken: async () => 'jeton' } } }));
const { api } = await import('@/api/client');
const { aGarderPourPlusTard } = await import('@/lib/save-error');

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('une écriture suspendue finit par rendre la main, et compte comme jamais partie', async () => {
  const minuteur = new AbortController();
  const delai = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(minuteur.signal);
  vi.stubGlobal('fetch', (_: string, o: RequestInit) => new Promise((_ok, ko) => {
    o.signal?.addEventListener('abort', () => ko(o.signal!.reason));
  }));
  const envoi = api.patch<unknown, object>('/x', {}).catch(e => e);
  await vi.waitFor(() => expect(delai).toHaveBeenCalled());
  await Promise.resolve();
  minuteur.abort(new DOMException('trop long', 'TimeoutError'));
  expect(aGarderPourPlusTard(await envoi)).toBe(true);
});

it('une lecture, elle, prend le temps qu’il faut', async () => {
  const delai = vi.spyOn(AbortSignal, 'timeout');
  vi.stubGlobal('fetch', async () => new Response('{}'));
  await api.get('/x');
  expect(delai).not.toHaveBeenCalled();
});

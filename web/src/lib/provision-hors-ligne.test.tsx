// @vitest-environment jsdom
import { QueryClient, useQuery } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UN TÉLÉPHONE, DEUX PERSONNES. Le vrai fournisseur et le vrai persisteur ; seul
 *  le disque est une table en mémoire. */
const disque = vi.hoisted(() => new Map<string, string>());
vi.mock('idb-keyval', () => ({
  get: async (c: string) => disque.get(c),
  set: async (c: string, v: string) => { disque.set(c, v); },
  del: async (c: string) => { disque.delete(c); },
}));
const { ProvisionHorsLigne } = await import('./provision-hors-ligne');
const { CLE_DU_CACHE } = await import('./persistance-hors-ligne');

const vus: string[] = [];
function Ecran() {
  const { data } = useQuery<string>({ queryKey: ['me'], queryFn: () => '', enabled: false });
  vus.push(data ?? 'rien');
  return <p>{data ?? 'rien'}</p>;
}
let client: QueryClient;
const app = (uid: string | null) => <ProvisionHorsLigne client={client} uid={uid}><Ecran /></ProvisionHorsLigne>;
const passer = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

// Le persisteur est unique, et sa cadence suit l'horloge : chaque test part d'une
// heure plus tard que le précédent.
let heure = Date.now();
beforeEach(() => { heure += 3_600_000; vi.useFakeTimers({ now: heure }); disque.clear(); vus.length = 0; client = new QueryClient(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** MUTATION QUI ROUGIT : retirer `client.clear()`. */
it('B n’aperçoit jamais les données de A, pas même un rendu', async () => {
  const { rerender } = render(app('A'));
  await passer(0);
  act(() => { client.setQueryData(['me'], 'fiche de A'); });
  await passer(2_000);
  expect(screen.getByText('fiche de A')).toBeTruthy();
  vus.length = 0;
  rerender(app('B'));
  await passer(2_000);
  expect(new Set(vus)).toEqual(new Set(['rien']));
});

/** MUTATION QUI ROUGIT : retirer la `key`. */
it('se connecter SANS recharger range les données sous son compte : lui seul les retrouve', async () => {
  const { rerender, unmount } = render(app(null));
  await passer(0);
  rerender(app('A'));
  await passer(0);
  act(() => { client.setQueryData(['me'], 'fiche de A'); });
  await passer(2_000);
  expect(JSON.parse(disque.get(CLE_DU_CACHE)!)).toMatchObject({ buster: 'A' });
  unmount();
  const garde = disque.get(CLE_DU_CACHE)!;

  for (const [uid, attendu] of [[null, 'rien'], ['B', 'rien'], ['A', 'fiche de A']] as const) {
    disque.set(CLE_DU_CACHE, garde);
    client = new QueryClient();
    const vue = render(app(uid));
    await passer(0);
    expect(screen.getByText(attendu), `ouvert par ${uid}`).toBeTruthy();
    vue.unmount();
  }
});

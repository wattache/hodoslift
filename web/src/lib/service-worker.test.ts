import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** LE WORKER, tel que le navigateur l'exécute : on joue `public/sw.js` contre un
 *  cache et un réseau de poche. */

const SOURCE = readFileSync('public/sw.js', 'utf8');
const ORIGINE = 'https://hodos.test';

type Evenement = { request?: unknown; waitUntil: (p: Promise<unknown>) => void; respondWith: (p: Promise<unknown>) => void };

function monter(source = SOURCE) {
  const ecouteurs = new Map<string, (e: Evenement) => void>();
  const magasins = new Map<string, Map<string, string>>();
  const cle = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, ORIGINE).pathname;
  const reseau = vi.fn(async (r: string | { url: string }) => ({ ok: true, corps: `réseau ${cle(r)}`, headers: new Headers(), clone() { return this; } }));
  const ouvrir = async (nom: string) => {
    const magasin = magasins.get(nom) ?? magasins.set(nom, new Map()).get(nom)!;
    return {
      addAll: async (urls: string[]) => { for (const u of urls) { await reseau(u); magasin.set(cle(u), `cache ${cle(u)}`); } },
      put: async (r: { url: string }, reponse: { corps: string }) => { magasin.set(cle(r), reponse.corps); },
    };
  };
  const caches = {
    open: ouvrir,
    keys: async () => [...magasins.keys()],
    delete: async (nom: string) => magasins.delete(nom),
    match: async (r: string | { url: string }) => [...magasins.values()].map(m => m.get(cle(r))).find(Boolean),
  };
  const self = {
    addEventListener: (nom: string, f: (e: Evenement) => void) => { ecouteurs.set(nom, f); },
    skipWaiting: vi.fn(), clients: { claim: vi.fn() }, location: { origin: ORIGINE },
  };
  new Function('self', 'caches', 'fetch', source)(self, caches, reseau);

  const jouer = async (nom: string, request?: unknown): Promise<unknown> => {
    let attente: Promise<unknown> = Promise.resolve();
    ecouteurs.get(nom)!({ request, waitUntil: p => { attente = p; }, respondWith: p => { attente = p; } });
    return attente;
  };
  const lire = (chemin: string, mode = 'no-cors') =>
    jouer('fetch', { url: ORIGINE + chemin, method: 'GET', mode, destination: mode === 'navigate' ? 'document' : 'script' });
  return { jouer, lire, reseau, magasins };
}

describe('le service worker', () => {
  const construit = SOURCE.replace('const FICHIERS_DU_BUILD = [];', 'const FICHIERS_DU_BUILD = ["/assets/index-abc.js"];');
  let w: ReturnType<typeof monter>;

  beforeEach(async () => {
    expect(construit).not.toBe(SOURCE);
    w = monter(construit);
    w.magasins.set('eitri-ancienne-version', new Map([['/assets/index-vieux.js', 'cache']]));
    await w.jouer('install');
    await w.jouer('activate');
    w.reseau.mockRejectedValue(new TypeError('Failed to fetch'));
  });

  it('⚠️ après un déploiement, l’app s’ouvre SANS réseau : le code du build est là', async () => {
    expect([...w.magasins.keys()]).toHaveLength(1);
    expect(await w.lire('/', 'navigate')).toBe('cache /');
    expect(await w.lire('/assets/index-abc.js')).toBe('cache /assets/index-abc.js');
  });

  it('une page jamais ouverte rend la page de l’app — ou de la bêta', async () => {
    expect(await w.lire('/training', 'navigate')).toBe('cache /');
    expect(await w.lire('/beta/forme', 'navigate')).toBe('cache /beta');
    expect(await w.lire('/beta', 'navigate')).toBe('cache /beta');
  });

  it('un script absent ne reçoit JAMAIS une page à la place', async () => {
    expect(await w.lire('/assets/inconnu.js')).toBeUndefined();
  });
});

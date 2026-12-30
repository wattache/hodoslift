// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** DEUX CHEMINS POUR UNE MÊME VALEUR : l'envoi direct et le disque. Chaque cas
 *  se juge sur ce que le SERVEUR a à la fin (`bdd`), pas sur les appels. */
const auth = vi.hoisted(() => ({ currentUser: null as null | { uid: string } }));
vi.mock('@/firebase', () => ({ isFirebaseConfigured: true, auth }));
type Appel = (url: string, corps?: unknown) => Promise<unknown>;
const api = { get: vi.fn<Appel>(), post: vi.fn<Appel>(), patch: vi.fn<Appel>(), put: vi.fn<Appel>(), delete: vi.fn<Appel>() };
const { ApiError } = await vi.importActual<typeof import('@/api/client')>('@/api/client');
vi.mock('@/api/client', async () => ({ api, ApiError: (await vi.importActual<typeof import('@/api/client')>('@/api/client')).ApiError }));
const toastSaveError = vi.fn();
vi.mock('@/lib/save-error', async () => ({
  ...(await vi.importActual<typeof import('@/lib/save-error')>('@/lib/save-error')), toastSaveError,
}));
const disque = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => disque.get(k),
  set: async (k: string, v: unknown) => { disque.set(k, v); },
  del: async (k: string) => { disque.delete(k); },
}));
const { usePatchsEnAttente } = await import('@/lib/patchs-en-attente');
const { garderPourPlusTard, lireLaFile, rejouerLaFile } = await import('@/lib/file-hors-ligne');

const UNE_HEURE = 3_600_000;
const promesse = () => {
  let ok!: (v?: unknown) => void, ko!: (e: unknown) => void;
  const p = new Promise((a, b) => { ok = a; ko = b; });
  return { p, ok, ko };
};
const attendre = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const monter = () => renderHook(() => usePatchsEnAttente('prog-1'), {
  wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children),
}).result;
const trame = () => ({ genre: 'base' as const, programId: 'prog-1', id: 'b1', corps: { base: { principles: [] } as never } });
const frappe = (id: string, patch: Record<string, unknown>) => ({ genre: 'patch' as const, programId: 'prog-1', cible: 'exercises' as const, id, patch });
const creation = (id: string) => ({ genre: 'creation' as const, programId: 'prog-1', cible: 'exercises' as const, id, parent: 's1', corps: { id, name: '' } });
const suppression = (id: string) => ({ genre: 'suppression' as const, programId: 'prog-1', cible: 'exercises' as const, id });
const dernier = (url: string) => url.split('/').pop()!;

/** Ce que la base contient, ligne par ligne. */
let bdd: Record<string, Record<string, unknown>>;
const ecrireEnBase = async (url: string, corps?: unknown) => { Object.assign(bdd[dernier(url)] ??= {}, corps as object); };

beforeEach(() => {
  disque.clear(); auth.currentUser = null; bdd = {};
  vi.useFakeTimers();
  for (const e of Object.values(api)) { e.mockReset(); e.mockResolvedValue({}); }
  toastSaveError.mockClear();
});
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('la dernière valeur tapée est celle qui reste', () => {
  it('un réessai ne repasse pas par-dessus la correction partie par le disque', async () => {
    let panne = true;
    api.patch.mockImplementation(async (url, corps) => { if (panne) throw new ApiError(503, 'x'); await ecrireEnBase(url, corps); });
    const { current } = monter();
    await attendre(3_200);
    act(() => { current.schedulePatch('exercises', 'ex-1', { weight: '70' }); });   // épuise ses réessais : au disque
    await attendre(6_800);
    act(() => { current.schedulePatch('exercises', 'ex-2', { weight: '80' }); });   // attend son dernier réessai
    await attendre(6_000);
    panne = false;
    act(() => { current.schedulePatch('exercises', 'ex-2', { weight: '85' }); });
    await attendre(20_000);
    expect(bdd['ex-2']).toEqual({ weight: '85' });
  });

  it('l’acquittement d’un envoi n’efface pas du disque la correction faite pendant son vol', async () => {
    const lente = promesse();
    api.patch.mockImplementation(ecrireEnBase);
    api.patch.mockImplementationOnce(async (url, corps) => { await lente.p; await ecrireEnBase(url, corps); });
    const { current } = monter();
    act(() => { current.schedulePatch('exercises', 'ex-2', { weight: '80' }); });
    await attendre(400);
    api.put.mockRejectedValueOnce(new ApiError(503, 'x'));
    await act(async () => { await current.ecrire(trame()); });                      // autre chose est sur le disque
    act(() => { current.schedulePatch('exercises', 'ex-2', { weight: '85' }); });
    await attendre(500);
    await act(async () => { lente.ok(); });
    await attendre(UNE_HEURE);
    expect(bdd['ex-2']).toEqual({ weight: '85' });
  });
});

describe('un AUTRE onglet a rangé une valeur plus vieille : elle ne repart pas par-dessus', () => {
  /** L'événement `FILE_CHANGEE` ne traverse pas les onglets : celui-ci ne le sait pas. */
  const parUnAutreOnglet = (geste: object) => disque.set('eitri-file-ecritures', [{ cle: 'autre', ...geste }]);

  it('une frappe', async () => {
    api.patch.mockImplementation(ecrireEnBase);
    const { current } = monter();
    await attendre(0);
    parUnAutreOnglet(frappe('ex-1', { weight: '70', reps: '5' }));
    act(() => { current.schedulePatch('exercises', 'ex-1', { weight: '80' }); });
    await attendre(500);
    await rejouerLaFile();
    expect(bdd['ex-1']).toEqual({ weight: '80', reps: '5' });
  });

  it('une trame', async () => {
    const { current } = monter();
    await attendre(0);
    parUnAutreOnglet(trame());
    await act(async () => { await current.ecrire(trame()); });
    await rejouerLaFile();
    expect(api.put).toHaveBeenCalledTimes(1);
  });
});

it('un réessai attend l’envoi en l’air sur la même ligne, et tout finit réglé', async () => {
  const lente = promesse();
  api.patch.mockImplementation(ecrireEnBase);
  api.patch.mockRejectedValueOnce(new ApiError(500, 'boom'));
  const { current } = monter();
  act(() => { current.schedulePatch('exercises', 'ex-1', { weight: '80' }); });
  await attendre(500);
  api.patch.mockImplementationOnce(async (url, corps) => { await lente.p; await ecrireEnBase(url, corps); });
  act(() => { current.schedulePatch('exercises', 'ex-1', { reps: '5' }); });
  await attendre(5_000);                                   // l'échéance du réessai passe pendant ce vol
  await act(async () => { lente.ok(); });
  await attendre(5_000);
  expect(bdd['ex-1']).toEqual({ weight: '80', reps: '5' });
  expect(current.hasPendingWrites()).toBe(false);
});

it('supprimer une séance attend la création de la ligne qu’elle emporte', async () => {
  const lente = promesse();
  api.post.mockReturnValueOnce(lente.p);
  const { current } = monter();
  act(() => { void current.ecrire(creation('n1')); });
  act(() => { void current.ecrire({ ...suppression('s1'), cible: 'sessions' }, ['s1', 'n1']); });
  await attendre(100);
  expect(api.delete).not.toHaveBeenCalled();
  await act(async () => { lente.ok(); });
  await attendre(100);
  expect(api.delete).toHaveBeenCalledTimes(1);
});

describe('supprimer ce qu’on vient de créer', () => {
  beforeEach(() => {
    api.post.mockImplementation(async (_url, corps) => { bdd[(corps as { id: string }).id] = {}; });
    api.delete.mockImplementation(async url => {
      if (!(dernier(url) in bdd)) throw new ApiError(404, 'x');
      delete bdd[dernier(url)];
    });
  });

  it('la création a échoué en 504 mais le serveur l’avait reçue : elle est bien supprimée', async () => {
    api.post.mockImplementationOnce(async (_url, corps) => { bdd[(corps as { id: string }).id] = {}; throw new ApiError(504, 'x'); });
    const { current } = monter();
    await act(async () => { await current.ecrire(creation('n1')); });
    await act(async () => { await current.ecrire(suppression('n1'), ['n1']); });
    await attendre(UNE_HEURE);
    expect(Object.keys(bdd)).toEqual([]);
  });

  it('le rejeu en cours vient de l’envoyer : elle est bien supprimée', async () => {
    const lente = promesse();
    api.patch.mockImplementation(async () => { await lente.p; });
    await garderPourPlusTard(creation('n1'));
    await garderPourPlusTard(frappe('ex-9', { weight: '1' }));
    const { current } = monter();
    await attendre(0);
    void rejouerLaFile();
    await attendre(10);
    await act(async () => { await current.ecrire(suppression('n1'), ['n1']); });
    lente.ok();
    await attendre(UNE_HEURE);
    expect(Object.keys(bdd)).toEqual([]);
  });

  it('le serveur ne l’avait jamais vue : le 404 ne se dit à personne, et rien ne reste', async () => {
    await garderPourPlusTard(creation('n1'));
    await garderPourPlusTard(suppression('n1'), ['n1']);
    await rejouerLaFile();
    expect(toastSaveError).not.toHaveBeenCalled();
    expect(await lireLaFile()).toEqual([]);
  });
});

describe('ce qui est gardé finit par partir', () => {
  it('gardé sur un 503, sans autre geste ni retour de réseau : il repart seul', async () => {
    api.put.mockRejectedValueOnce(new ApiError(503, 'x'));
    const { current } = monter();
    await act(async () => { await current.ecrire(trame()); });
    await attendre(UNE_HEURE);
    expect(await lireLaFile()).toEqual([]);
    expect(api.put).toHaveBeenCalledTimes(2);
  });

  it('des frappes rapprochées n’épuisent pas les essais d’un geste sur lequel le serveur plante', async () => {
    await garderPourPlusTard(frappe('ex-1', { weight: '80' }));
    api.patch.mockRejectedValue(new ApiError(500, 'boom'));
    const { current } = monter();
    await attendre(0);
    for (let i = 0; i < 8; i++) {
      act(() => { current.schedulePatch('exercises', 'ex-2', { reps: String(i) }); });
      await attendre(500);
    }
    expect((await lireLaFile()).map(e => e.id)).toContain('ex-1');
    // Et il finit quand même par sortir : il retiendrait tous les suivants.
    await attendre(24 * UNE_HEURE);
    expect(await lireLaFile()).toEqual([]);
  });
});

describe('les objectifs d’un bloc et leur version', () => {
  it('retouchés pendant que le rejeu envoie la première liste : la seconde n’est pas refusée', async () => {
    const serveur = { version: 1, liste: 'départ' as unknown };
    const remplacer: Appel = async (_url, corps) => {
      const { objectives, version } = corps as { objectives: unknown; version: string };
      if (version !== `v${serveur.version}`) throw new ApiError(409, 'périmé');
      serveur.version += 1; serveur.liste = objectives;
      return { version: `v${serveur.version}` };
    };
    api.put.mockImplementation(remplacer);
    await garderPourPlusTard({ genre: 'objectifs', programId: 'prog-1', id: 'b1', corps: { objectives: ['un'], version: 'v1' } } as never);
    const { current } = monter();
    await attendre(0);
    const lente = promesse();
    api.put.mockImplementationOnce(async (url, corps) => { const r = await remplacer(url, corps); await lente.p; return r; });
    void rejouerLaFile();
    await attendre(0);
    act(() => { current.planifierObjectifs('b1', 'm/b1', ['un', 'deux'] as never, () => 'v1', () => {}); });
    await attendre(500);
    lente.ok();
    await attendre(5_000);
    expect(serveur.liste).toEqual(['un', 'deux']);
    expect(toastSaveError).not.toHaveBeenCalled();
  });
});

it('la version gardée est la PREMIÈRE lue : relire entre deux ne donne pas le droit d’effacer', async () => {
  const objectifs = (liste: string[], version: string) =>
    ({ genre: 'objectifs', programId: 'prog-1', id: 'b1', corps: { objectives: liste, version } }) as never;
  await garderPourPlusTard(objectifs(['un'], 'v1'));
  await garderPourPlusTard(objectifs(['un', 'deux'], 'v2'));
  expect(await lireLaFile()).toMatchObject([{ corps: { objectives: ['un', 'deux'], version: 'v1' } }]);
});

describe('la vignette après un rejeu', () => {
  it('un geste REFUSÉ au rejeu : « échec », pas « enregistré »', async () => {
    api.patch.mockRejectedValueOnce(new Error('Failed to fetch'));
    const r = monter();
    act(() => { r.current.schedulePatch('exercises', 'ex-1', { weight: 'PDC' }); });
    await attendre(1_000);
    api.patch.mockRejectedValue(new ApiError(422, 'non'));
    await act(async () => { await rejouerLaFile(); });
    await attendre(1_000);
    expect(r.current.etatEnregistrement).toBe('echec');
  });

  it('un rejeu à vide n’efface pas un échec', async () => {
    api.put.mockRejectedValue(new ApiError(422, 'non'));
    const r = monter();
    await act(async () => { await r.current.ecrire(trame()); });
    await attendre(1_000);
    await act(async () => { await rejouerLaFile(); });
    await attendre(1_000);
    expect(r.current.etatEnregistrement).toBe('echec');
  });

  it('un rejeu à vide sur un écran au repos n’annonce rien', async () => {
    const r = monter();
    await attendre(1_000);
    await act(async () => { await rejouerLaFile(); });
    await attendre(1_000);
    expect(r.current.etatEnregistrement).toBe('repos');
  });
});

describe('un geste appartient au compte qui l’a FAIT', () => {
  it.each(['trame', 'frappe'] as const)('%s partie sous A, échouée après sa déconnexion : B ne la voit pas', async quoi => {
    auth.currentUser = { uid: 'A' };
    const lente = promesse();
    api.put.mockReturnValueOnce(lente.p);
    api.patch.mockReturnValueOnce(lente.p);
    const { current } = monter();
    act(() => { if (quoi === 'trame') void current.ecrire(trame()); else current.schedulePatch('exercises', 'ex-1', { weight: '80' }); });
    await attendre(500);
    auth.currentUser = null;
    lente.ko(new Error('Failed to fetch'));
    await attendre(100);
    auth.currentUser = { uid: 'B' };
    expect(await lireLaFile()).toEqual([]);
    auth.currentUser = { uid: 'A' };
    expect(await lireLaFile()).toHaveLength(1);
  });
});

it('deux onglets rangent au même instant : les deux gestes restent', async () => {
  vi.useRealTimers();
  // Le verrou du navigateur, partagé par les onglets ; et un disque qui prend son temps.
  let tour: Promise<unknown> = Promise.resolve();
  vi.stubGlobal('navigator', { locks: { request: (_nom: string, f: () => Promise<unknown>) => (tour = tour.then(f, f)) } });
  vi.doMock('idb-keyval', () => {
    const lent = () => new Promise(r => setTimeout(r, 5));
    return {
      get: async (k: string) => { const v = disque.get(k); await lent(); return v; },
      set: async (k: string, v: unknown) => { await lent(); disque.set(k, v); },
      del: async (k: string) => { disque.delete(k); },
    };
  });
  try {
    vi.resetModules();
    const un = await import('@/lib/file-hors-ligne');
    vi.resetModules();
    const deux = await import('@/lib/file-hors-ligne');
    await Promise.all([un.garderPourPlusTard(frappe('ex-1', { weight: '1' })), deux.garderPourPlusTard(frappe('ex-2', { weight: '2' }))]);
    expect((await un.lireLaFile()).map(e => e.id).sort()).toEqual(['ex-1', 'ex-2']);
  } finally {
    vi.unstubAllGlobals();
  }
});

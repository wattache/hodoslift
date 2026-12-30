// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** AUCUNE SAISIE NE SE PERD SANS UN MOT.
 *
 *  Chaque spec joue une panne partielle : le serveur vacille, répond 503, ou le
 *  réseau revient pendant qu'on écrit. Ce qu'on vérifie est toujours la même
 *  chose : la valeur tapée part, reste sur le disque, ou est annoncée perdue. */

vi.mock('@/firebase', () => ({ isFirebaseConfigured: true, auth: null }));

type Appel = (url: string, corps?: unknown) => Promise<unknown>;
const api = {
  get: vi.fn<Appel>(), post: vi.fn<Appel>(), patch: vi.fn<Appel>(), put: vi.fn<Appel>(), delete: vi.fn<Appel>(),
};
const { ApiError } = await vi.importActual<typeof import('@/api/client')>('@/api/client');
vi.mock('@/api/client', async () => ({
  api, ApiError: (await vi.importActual<typeof import('@/api/client')>('@/api/client')).ApiError,
}));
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

const { usePatchsEnAttente, nouvelleIdentite } = await import('@/lib/patchs-en-attente');
const { garderPourPlusTard, lireLaFile, rejouerLaFile } = await import('@/lib/file-hors-ligne');

const DEBOUNCE = 400;
const horsLigne = () => new Error('Failed to fetch');
const promesse = () => {
  let ok!: (v?: unknown) => void, ko!: (e: unknown) => void;
  const p = new Promise((a, b) => { ok = a; ko = b; });
  return { p, ok, ko };
};
const attendre = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const monter = () => renderHook(() => usePatchsEnAttente('prog-1'), {
  wrapper: ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: new QueryClient() }, children),
});
const patchs = () => api.patch.mock.calls.map(c => c[1]);
const base = (nom: string, plus: object = {}) =>
  ({ genre: 'base' as const, programId: 'prog-1', id: 'b1', corps: { base: { principles: [{ name: nom }] } as never, ...plus } });
const frappe = (id: string, patch: Record<string, unknown>) =>
  ({ genre: 'patch' as const, programId: 'prog-1', cible: 'exercises' as const, id, patch });

beforeEach(() => {
  disque.clear();
  vi.useFakeTimers();
  for (const e of Object.values(api)) { e.mockReset(); e.mockResolvedValue({}); }
  toastSaveError.mockClear();
});
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); });

describe('une ligne, deux champs', () => {
  it('la charge refusée puis réessayée survit à un RPE tapé entre-temps', async () => {
    api.patch.mockRejectedValueOnce(new ApiError(500, 'boom'));
    const { result } = monter();
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: '100' }); });
    await attendre(DEBOUNCE);
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { feltRpe: '8' }); });
    await attendre(DEBOUNCE + 12_000);
    const recu = Object.assign({}, ...patchs().slice(1) as object[]);
    expect(recu).toEqual({ weight: '100', feltRpe: '8' });
  });

  it('la seconde frappe attend que la première ait répondu : elles n’arrivent pas dans le désordre', async () => {
    const lente = promesse();
    api.patch.mockReturnValueOnce(lente.p);
    const { result } = monter();
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: '100' }); });
    await attendre(DEBOUNCE);
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: '105' }); });
    await attendre(DEBOUNCE);
    expect(patchs()).toEqual([{ weight: '100' }]);
    expect(result.current.hasPendingWrites()).toBe(true);
    lente.ok({});
    await attendre(0);
    expect(patchs()).toEqual([{ weight: '100' }, { weight: '105' }]);
  });

  it('le réseau tombe pendant qu’une autre case attend : les DEUX valeurs vont sur le disque', async () => {
    const lente = promesse();
    api.patch.mockReturnValueOnce(lente.p);
    const { result } = monter();
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: '100' }); });
    await attendre(DEBOUNCE);
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { feltRpe: '8' }); });
    lente.ko(horsLigne());
    api.patch.mockRejectedValue(horsLigne());
    await attendre(DEBOUNCE);
    expect(await lireLaFile()).toMatchObject([{ patch: { weight: '100', feltRpe: '8' } }]);
  });

  it('un champ refusé reste en échec quand un AUTRE champ de la ligne passe', async () => {
    api.patch.mockRejectedValue(new ApiError(422, 'non'));
    const { result } = monter();
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: 'x' }); });
    await attendre(DEBOUNCE + 12_000);
    api.patch.mockReset(); api.patch.mockResolvedValue({});
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { feltRpe: '8' }); });
    await attendre(DEBOUNCE + 300);
    expect(result.current.etatEnregistrement).toBe('echec');
  });
});

describe('le serveur est INDISPONIBLE : il n’a rien refusé', () => {
  it.each([503, 502, 429, 401])('au rejeu, un %i garde le geste', async statut => {
    await garderPourPlusTard(frappe('ex-1', { weight: '80' }));
    api.patch.mockRejectedValue(new ApiError(statut, 'plus tard'));
    await rejouerLaFile();
    expect(await lireLaFile()).toHaveLength(1);
  });

  it('le geste gardé sur 503 repart de lui-même, sans attendre `online`', async () => {
    await garderPourPlusTard(frappe('ex-1', { weight: '80' }));
    api.patch.mockRejectedValueOnce(new ApiError(503, 'plus tard'));
    await rejouerLaFile();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(api.patch).toHaveBeenCalledTimes(2);
    expect(await lireLaFile()).toEqual([]);
  });

  it('une vraie erreur du serveur ne bloque pas la file pour toujours, et se DIT', async () => {
    await garderPourPlusTard(frappe('ex-1', { weight: '80' }));
    await garderPourPlusTard(frappe('ex-2', { weight: '90' }));
    api.patch.mockImplementation(async url => { if (url.endsWith('ex-1')) throw new ApiError(500, 'boom'); });
    await rejouerLaFile();
    expect(await lireLaFile()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(await lireLaFile()).toEqual([]);
    expect(toastSaveError).toHaveBeenCalledTimes(1);
  });

  it('un refus au rejeu prévient : personne n’a encore rien vu', async () => {
    await garderPourPlusTard(frappe('ex-1', { weight: 'PDC' }));
    api.patch.mockRejectedValue(new ApiError(422, 'non'));
    await rejouerLaFile();
    expect(toastSaveError).toHaveBeenCalledTimes(1);
  });

  it('en direct, un 503 qui dure met la frappe sur le disque au lieu de l’abandonner', async () => {
    api.patch.mockRejectedValue(new ApiError(503, 'plus tard'));
    const { result } = monter();
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: '80' }); });
    await attendre(DEBOUNCE + 12_000);
    expect(await lireLaFile()).toMatchObject([{ patch: { weight: '80' } }]);
    expect(toastSaveError).not.toHaveBeenCalled();
  });

  it('une trame reçue par un 503 est gardée, pas refusée', async () => {
    api.put.mockRejectedValue(new ApiError(503, 'plus tard'));
    const { result } = monter();
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.ecrire(base('SQUAT')); });
    expect(ok).toBe(true);
    expect(await lireLaFile()).toHaveLength(1);
  });
});

describe('le disque porte encore des gestes, et on continue d’écrire', () => {
  it('renommer un bloc n’efface pas sa trame ni ce qu’on a créé dessous', async () => {
    const { result } = monter();
    await attendre(0);
    await garderPourPlusTard(base('SQUAT'));
    await garderPourPlusTard({ genre: 'creation', programId: 'prog-1', cible: 'sessions', id: 's9', parent: 'b1', corps: { id: 's9', name: 'Jeudi' } } as never);
    act(() => { result.current.schedulePatch('blocks', 'b1', { name: 'Force' }); });
    await attendre(DEBOUNCE);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(patchs()).toEqual([{ name: 'Force' }]);
  });

  it('la vieille trame gardée part AVANT la neuve, jamais après', async () => {
    const { result } = monter();
    await garderPourPlusTard(base('VIEILLE'));
    await attendre(0);
    await act(async () => { await result.current.ecrire(base('NEUVE')); });
    await act(async () => { await rejouerLaFile(); });
    const dernier = api.put.mock.calls.at(-1)?.[1] as { base: { principles: { name: string }[] } };
    expect(dernier.base.principles[0].name).toBe('NEUVE');
    expect(await lireLaFile()).toEqual([]);
  });

  it('remplir une ligne dont la création attend sur le disque : la création part d’abord', async () => {
    const id = nouvelleIdentite();
    const { result } = monter();
    await garderPourPlusTard({ genre: 'creation', programId: 'prog-1', cible: 'exercises', id, parent: 's1', corps: { id, name: '' } });
    await attendre(0);
    const ordre: string[] = [];
    api.post.mockImplementation(async () => { ordre.push('creation'); });
    api.patch.mockImplementation(async () => { ordre.push('charge'); });
    act(() => { result.current.schedulePatch('exercises', id, { weight: '80' }); });
    await attendre(DEBOUNCE);
    expect(ordre).toEqual(['creation', 'charge']);
  });

  it('une trame gardée puis remplacée garde le REDATAGE des semaines de la première', async () => {
    await garderPourPlusTard(base('A', { weekDates: [{ weekId: 'w1', startDate: '2026-01-05', endDate: '2026-01-11' }], natures: ['training'] }));
    await garderPourPlusTard(base('B', { natures: ['rehab'] }));
    expect(await lireLaFile()).toMatchObject([{ corps: {
      base: { principles: [{ name: 'B' }] }, natures: ['training', 'rehab'],
      weekDates: [{ weekId: 'w1', startDate: '2026-01-05' }] } }]);
  });
});

describe('les trames, une à la fois', () => {
  it('une frappe par touche : la dernière version arrive en dernier, sans envoyer les intermédiaires', async () => {
    const lente = promesse();
    api.put.mockReturnValueOnce(lente.p);
    const { result } = monter();
    act(() => { for (const n of ['S', 'SQ', 'SQU', 'SQUAT']) void result.current.ecrire(base(n)); });
    await attendre(0);
    expect(api.put).toHaveBeenCalledTimes(1);
    lente.ok({});
    await attendre(0);
    expect(api.put.mock.calls.map(c => (c[1] as { base: { principles: { name: string }[] } }).base.principles[0].name))
      .toEqual(['S', 'SQUAT']);
  });
});

describe('supprimer ce qu’on vient de créer', () => {
  const creer = (id: string) => ({ genre: 'creation' as const, programId: 'prog-1', cible: 'exercises' as const, id, parent: 's1', corps: { id, name: '' } });
  it('une création REFUSÉE n’envoie pas la suppression : il n’y a rien à supprimer', async () => {
    const lente = promesse();
    api.post.mockReturnValueOnce(lente.p);
    const id = nouvelleIdentite();
    const { result } = monter();
    act(() => { void result.current.ecrire(creer(id)); void result.current.ecrire({ genre: 'suppression', programId: 'prog-1', cible: 'exercises', id }); });
    lente.ko(new ApiError(422, 'non'));
    await attendre(0);
    expect(api.delete).not.toHaveBeenCalled();
    expect(toastSaveError).toHaveBeenCalledTimes(1);
  });
});

describe('les objectifs d’un bloc', () => {
  it('sans réseau, ils sont gardés, et repartent avec leur version', async () => {
    api.put.mockRejectedValueOnce(horsLigne());
    const { result } = monter();
    const objectifs = [{ exercise: 'SQUAT' }] as never;
    act(() => { result.current.planifierObjectifs('b1', 'm1/b1', objectifs, () => 'v1', () => {}); });
    await attendre(DEBOUNCE);
    expect(toastSaveError).not.toHaveBeenCalled();
    expect(await lireLaFile()).toHaveLength(1);
    await act(async () => { await rejouerLaFile(); });
    expect(api.put).toHaveBeenLastCalledWith('/programs/prog-1/blocks/b1/objectives', { objectives: objectifs, version: 'v1' });
  });
});

describe('fermer l’onglet', () => {
  const fermer = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  it('prévient tant qu’un envoi est en l’air', async () => {
    api.patch.mockReturnValue(promesse().p);
    const { result } = monter();
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: '80' }); });
    await attendre(DEBOUNCE);
    expect(fermer()).toBe(true);
  });
  it('laisse partir quand tout est sur le disque', async () => {
    api.patch.mockRejectedValue(horsLigne());
    const { result } = monter();
    act(() => { result.current.schedulePatch('exercises', 'ex-1', { weight: '80' }); });
    await attendre(DEBOUNCE + 300);
    expect(fermer()).toBe(false);
  });
});

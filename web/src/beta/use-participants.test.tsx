// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Comp } from '@/components/competition/types';
import { useParticipants } from './use-participants';

const comp = (version: string, ...noms: string[]) => ({
  id: 'c1', name: 'Open', date: '2026-01-01', maxAttempts: 3, movementNames: [], version,
  participants: noms.map(name => ({ name, movements: [] })),
}) as unknown as Comp;
const noms = (r: { current: ReturnType<typeof useParticipants> }) => r.current.participants.map(p => p.name);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('l’envoi porte la version de la liste AFFICHÉE, pas celle qu’un autre coach vient d’écrire', () => {
  const envoyer = vi.fn(async () => undefined);
  const { result, rerender } = renderHook(({ c }) => useParticipants(c, false, envoyer), { initialProps: { c: comp('v1', 'Lea') } });
  act(() => { result.current.poser([{ name: 'Lea B', movements: [] } as never]); });
  rerender({ c: comp('v2', 'Lea', 'Ajout de l’autre') });   // arrive pendant le calme
  act(() => { vi.advanceTimersByTime(600); });
  expect(envoyer).toHaveBeenCalledWith(expect.anything(), { current: 'v1' });
});

it('ce qu’un autre a écrit PENDANT l’envoi finit par s’afficher', () => {
  const { result, rerender } = renderHook(({ c, vol }) => useParticipants(c, vol, async () => undefined), { initialProps: { c: comp('v1', 'Lea'), vol: false } });
  act(() => { result.current.poser([{ name: 'Lea B', movements: [] } as never]); });
  act(() => { vi.advanceTimersByTime(600); });
  const autre = comp('v2', 'Lea', 'Paul');
  rerender({ c: autre, vol: true });
  expect(noms(result)).toEqual(['Lea B']);
  rerender({ c: autre, vol: false });   // refusé : la relecture rend la MÊME référence
  expect(noms(result)).toEqual(['Lea', 'Paul']);
});

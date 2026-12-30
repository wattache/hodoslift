// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@/i18n';

/** Les objectifs, de la case au serveur, quand l'écran s'en va sous la saisie. */
vi.mock('@/firebase', () => ({ isFirebaseConfigured: true, auth: null }));
const put = vi.fn();
vi.mock('@/api/client', async () => ({
  ...(await vi.importActual<typeof import('@/api/client')>('@/api/client')), api: { put, get: vi.fn(() => new Promise(() => {})) },
}));
const toastSaveError = vi.fn();
vi.mock('@/lib/save-error', async () => ({
  ...(await vi.importActual<typeof import('@/lib/save-error')>('@/lib/save-error')), toastSaveError,
}));
const { ConfirmProvider } = await import('@/components/ui/confirm-dialog');
const { GoalsList } = await import('./goals-list');
const { useGoals, useReplaceGoals } = await import('@/api/hooks/use-goals');

const objectif = (weight: string) => ({ id: 'g1', exercise: 'SQUAT', sets: '1', reps: '1', weight, motivation: '', createdAt: '2026-01-01' });
function Ecran({ id }: { id: string }) {
  const { data: goals = [] } = useGoals(id);
  const remplacer = useReplaceGoals(id);
  return <GoalsList athleteId={id} goals={goals} mouvements={['SQUAT']} onReplace={g => remplacer.mutate(g)} />;
}
const saisir120 = () => {
  const qc = new QueryClient();
  qc.setQueryData(['goals', 'A'], { goals: [objectif('100')], version: 'vA' });
  qc.setQueryData(['goals', 'B'], { goals: [objectif('60')], version: 'vB' });
  const page = (id: string | null) => (
    <QueryClientProvider client={qc}><ConfirmProvider>{id && <Ecran id={id} />}</ConfirmProvider></QueryClientProvider>
  );
  const r = render(page('A'));
  fireEvent.click(screen.getAllByRole('button').find(b => /modifier|edit/i.test(b.textContent ?? ''))!);
  fireEvent.change([...r.container.querySelectorAll('input')].find(i => i.value === '100')!, { target: { value: '120' } });
  return (id: string | null) => { r.rerender(page(id)); return act(async () => { await new Promise(f => setTimeout(f, 50)); }); };
};
beforeEach(() => { put.mockReset(); toastSaveError.mockReset(); });
afterEach(cleanup);

it('quitter l’écran, et le serveur refuse : ça se dit', async () => {
  put.mockRejectedValue(new Error('409'));
  await saisir120()(null);
  expect(toastSaveError).toHaveBeenCalledTimes(1);
});

it('changer d’athlète en pleine saisie : elle s’enregistre, chez le bon athlète', async () => {
  put.mockResolvedValue({});
  await saisir120()('B');
  expect(put).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledWith('/athletes/A/goals', { goals: [objectif('120')], version: 'vA' });
});

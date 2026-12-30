// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { ConfirmProvider } from '@/components/ui/confirm-dialog';
import { GoalsList } from './goals-list';

afterEach(cleanup);
const objectif = { id: 'g1', exercise: 'SQUAT', sets: '1', reps: '1', weight: '100', motivation: '', createdAt: '2026-01-01' } as never;

/** L'édition ne s'enregistre qu'en la refermant : quitter l'écran la referme. */
it('quitter l’écran en pleine édition enregistre ce qui a été tapé', () => {
  const onReplace = vi.fn();
  const { unmount, container } = render(<ConfirmProvider><GoalsList athleteId="A" goals={[objectif]} mouvements={['SQUAT']} onReplace={onReplace} /></ConfirmProvider>);
  fireEvent.click(screen.getAllByRole('button').find(b => /modifier|edit/i.test(b.textContent ?? ''))!);
  const champ = [...container.querySelectorAll('input')].find(i => i.value === '100')!;
  fireEvent.change(champ, { target: { value: '120' } });
  unmount();
  expect(onReplace).toHaveBeenCalledTimes(1);
  expect(onReplace.mock.calls[0][0][0].weight).toBe('120');
});

it('quitter sans rien avoir changé n’écrit rien', () => {
  const onReplace = vi.fn();
  const { unmount } = render(<ConfirmProvider><GoalsList athleteId="A" goals={[objectif]} mouvements={['SQUAT']} onReplace={onReplace} /></ConfirmProvider>);
  fireEvent.click(screen.getAllByRole('button').find(b => /modifier|edit/i.test(b.textContent ?? ''))!);
  unmount();
  expect(onReplace).not.toHaveBeenCalled();
});

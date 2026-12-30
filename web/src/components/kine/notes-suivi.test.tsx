// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import i18n from '@/i18n';
import { ConfirmProvider } from '@/components/ui/confirm-dialog';

const note = (id: string, kineUid: string) =>
  ({ id, kineUid, contenu: `note de ${kineUid}`, creeLe: '2026-08-01T09:00:00Z', modifieLe: '2026-08-01T09:00:00Z' });
const muet = () => ({ mutate: vi.fn(), isPending: false });
vi.mock('@/api/hooks/use-me', () => ({ useMe: () => ({ data: { uid: 'ines' } }) }));
vi.mock('@/api/hooks/use-notes-kine', () => ({
  useNotesKine: () => ({ data: [note('n1', 'ines'), note('n2', 'thomas')], isLoading: false }),
  useCreerNoteKine: muet, useCorrigerNoteKine: muet, useSupprimerNoteKine: muet,
}));
const { NotesSuivi } = await import('./notes-suivi');

beforeAll(async () => { await i18n.changeLanguage('fr'); });
afterEach(cleanup);

/** MUTATION QUI ROUGIT : montrer les boutons sans comparer `kineUid`. */
it('le kiné lit la note du précédent, et ne corrige que la sienne', () => {
  render(<ConfirmProvider><NotesSuivi athleteId="a1" /></ConfirmProvider>);
  const ligne = (texte: string) => screen.getByText(texte).closest('li')!;
  expect(ligne('note de ines').querySelectorAll('button')).toHaveLength(2);
  expect(ligne('note de thomas').querySelectorAll('button')).toHaveLength(0);
  expect(ligne('note de thomas').textContent).toMatch(/d.un autre kiné/);
  expect(ligne('note de ines').textContent).not.toMatch(/d.un autre kiné/);
});

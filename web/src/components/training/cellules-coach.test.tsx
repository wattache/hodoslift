// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { EditCell, NoteArea } from './cellules-coach';

/** LA VALEUR PART À CHAQUE FRAPPE, PAS SEULEMENT EN QUITTANT LA CASE.
 *
 *  Une charge tapée puis l'onglet fermé sans quitter la case ne partait jamais
 *  (cas d'Aubin, 30/10). MUTATION QUI ROUGIT : revenir au commit au seul blur. */
afterEach(cleanup);

it('une charge tapée part sans quitter la case', () => {
  const onCommit = vi.fn();
  render(<EditCell value="" label="Charge" onCommit={onCommit} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Charge' }), { target: { value: '137,5' } });
  expect(onCommit).toHaveBeenCalledWith('137,5');
});

it('une note tapée part sans quitter la zone', () => {
  const onCommit = vi.fn();
  render(<NoteArea value="" label="Note" placeholder="" onCommit={onCommit} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'genou' } });
  expect(onCommit).toHaveBeenCalledWith('genou');
});

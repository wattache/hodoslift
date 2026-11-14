// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import '@/i18n';
import { ConfirmProvider, useConfirm, type ConfirmOptions } from './confirm-dialog';

/** UNE VALIDATION NE SE PEINT PAS COMME UNE SUPPRESSION.
 *
 *  Finaliser un bilan ne détruit rien : son bouton n'est pas rouge. Une
 *  suppression le reste. Les deux passent par la même boîte.
 *
 *  MUTATION QUI ROUGIT : ignorer `tone` (`valide = false`) — le bouton
 *  « Finaliser » reprend la classe destructive. */

let confirmer: ((o: ConfirmOptions) => Promise<boolean>) | null = null;
function Sonde() {
  confirmer = useConfirm();
  return null;
}

afterEach(cleanup);

async function ouvrir(options: ConfirmOptions) {
  render(<ConfirmProvider><Sonde /></ConfirmProvider>);
  await act(async () => { void confirmer!(options); });
}

describe('ConfirmProvider', () => {
  it('une validation définitive a un bouton qui n’est pas rouge', async () => {
    await ouvrir({ title: 'Finaliser ce bilan ?', confirmLabel: 'Finaliser', tone: 'commit' });
    expect(screen.getByRole('button', { name: 'Finaliser' }).className).not.toMatch(/destructive/);
  });

  it('une suppression garde son bouton rouge', async () => {
    await ouvrir({ title: 'Supprimer la séance « Push A » ?', confirmLabel: 'Supprimer' });
    expect(screen.getByRole('button', { name: 'Supprimer' }).className).toMatch(/destructive/);
  });

  // Les tests tournent en anglais : « Annuler » écrit en dur y resterait.
  it('le bouton de renoncement parle la langue de l’appli', async () => {
    await ouvrir({ title: 'Delete session “Push A”?' });
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });
});

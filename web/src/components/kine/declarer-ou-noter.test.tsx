// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Douleur, KinesDisponibles } from '@/api/types';
import i18n from '@/i18n';
import { DeclarerOuNoter } from './declarer-ou-noter';

/** « À QUELLE DOULEUR ? » EST UNE LISTE (FRE-196) : une zone peut porter
 *  plusieurs douleurs vivantes, et l'écran doit toutes les proposer — l'ancien
 *  n'en tenait qu'une, plus « nouvelle ».
 *  MUTATION QUI ROUGIT : ne garder que la première candidate. */
vi.mock('@/api/hooks/use-douleurs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/hooks/use-douleurs')>()),
  useNoterDouleur: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeclarerEtNoter: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const kine = vi.hoisted(() => ({
  disponibles: undefined as KinesDisponibles | undefined,
  choisir: vi.fn<(uid: string) => Promise<unknown>>(async () => ({ ok: true })),
}));
vi.mock('@/api/hooks/use-pole-sante', () => ({
  useKinesDisponibles: () => ({ data: kine.disponibles }),
  useChoisirSonKine: () => ({ mutateAsync: kine.choisir, isPending: false }),
}));

const douleur = (id: string, nom: string, zones: string[], date: string, intensite: number): Douleur => ({
  id, nom, zones, debut: null, fin: null, logs: 1, recurrente: false,
  derniere: { date, intensite, commentaire: null, exercices: [] },
});

beforeAll(async () => { await i18n.changeLanguage('fr'); });
afterEach(() => {
  cleanup();
  kine.choisir.mockReset();
  kine.choisir.mockImplementation(async () => ({ ok: true }));
  kine.disponibles = undefined;
});

it('une zone portée par DEUX douleurs les propose toutes, la plus récemment notée d’abord', () => {
  render(<DeclarerOuNoter athleteId="a" jour="2026-10-28" zones={['biceps:droite']}
                          vivantes={[
                            douleur('d1', 'Mon épaule', ['deltoids:droite', 'biceps:droite'], '2026-10-20', 3),
                            douleur('d2', 'Claquage', ['biceps:droite'], '2026-10-27', 5),
                          ]}
                          onFini={() => {}} onAnnuler={() => {}} />);
  const radios = screen.getAllByRole('radio');
  expect(radios.map(r => r.textContent)).toEqual([
    expect.stringContaining('Claquage'), expect.stringContaining('Mon épaule'),
    expect.stringContaining('nouvelle douleur'),
  ]);
  expect(radios[0].getAttribute('aria-checked')).toBe('true');
  // Choisir l'autre reprend SA dernière note.
  fireEvent.click(radios[1]);
  expect(screen.getByRole('button', { name: /Enregistrer la note \(3\/10\)/ })).toBeTruthy();
});

/** « À QUI SIGNALER ? » — l'athlète SANS kiné attitré choisit qui reçoit, une
 *  fois la note écrite. Vues rouges, une faute par spec : demander à tout le
 *  monde, ne jamais demander, sauter la liste d'un seul nom, envoyer le premier
 *  de la liste au lieu du choisi, écrire sur « Pas maintenant », rendre la main
 *  avant le choix. */
describe('à qui signaler', () => {
  const thomas = { uid: 'k1', displayName: 'Thomas Roux', estLeCoach: false };
  const ines = { uid: 'k2', displayName: 'Inès Morel', estLeCoach: false };

  /** Note une douleur déjà suivie, et rend l'espion de `onFini`. */
  function signaler() {
    const onFini = vi.fn();
    render(<DeclarerOuNoter athleteId="a" jour="2026-10-28" zones={['biceps:droite']}
                            vivantes={[douleur('d1', 'Mon épaule', ['biceps:droite'], '2026-10-20', 3)]}
                            onFini={onFini} onAnnuler={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la note/ }));
    return onFini;
  }
  const feuille = () => document.querySelector('[data-choix-du-kine]');

  it('avec un kiné attitré, signaler ne demande rien', async () => {
    kine.disponibles = { kineUid: 'k1', kines: [thomas] };
    const onFini = signaler();
    await waitFor(() => expect(onFini).toHaveBeenCalledTimes(1));
    expect(feuille()).toBeNull();
  });

  it('sans kiné attitré, la LISTE paraît après la note — même d’un seul nom', async () => {
    kine.disponibles = { kineUid: null, kines: [thomas] };
    const onFini = signaler();
    const radios = await screen.findAllByRole('radio', { name: /Thomas Roux/ });
    expect(radios).toHaveLength(1);
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    // Le formulaire ne rend pas la main tant que la question est posée.
    expect(onFini).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Signaler à Thomas Roux' }));
    await waitFor(() => expect(onFini).toHaveBeenCalledTimes(1));
    expect(kine.choisir).toHaveBeenCalledWith('k1');
  });

  it('entre deux kinés, celui qu’on touche est celui qu’on envoie', async () => {
    kine.disponibles = { kineUid: null, kines: [thomas, ines] };
    const onFini = signaler();
    fireEvent.click(await screen.findByRole('radio', { name: /Inès Morel/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Signaler à Inès Morel' }));
    await waitFor(() => expect(onFini).toHaveBeenCalledTimes(1));
    expect(kine.choisir).toHaveBeenCalledWith('k2');
  });

  it('« Pas maintenant » ferme sans rien écrire', async () => {
    kine.disponibles = { kineUid: null, kines: [thomas] };
    const onFini = signaler();
    fireEvent.click(await screen.findByRole('button', { name: 'Pas maintenant' }));
    await waitFor(() => expect(onFini).toHaveBeenCalledTimes(1));
    expect(kine.choisir).not.toHaveBeenCalled();
  });

  it('sans kiné dans la structure, la liste montre le coach et dit ce que le choix ouvre', async () => {
    kine.disponibles = { kineUid: null, kines: [{ uid: 'c1', displayName: 'Marc Petit', estLeCoach: true }] };
    signaler();
    const radio = await screen.findByRole('radio', { name: /Marc Petit/ });
    expect(radio.textContent).toContain('Ton coach');
    expect(feuille()!.textContent).toContain('Marc Petit devient aussi ton kiné');
    expect(feuille()!.textContent).toContain('tes bilans lui seront visibles');
  });

  it('une liste pas encore arrivée ne retient personne', async () => {
    kine.disponibles = undefined;
    const onFini = signaler();
    await waitFor(() => expect(onFini).toHaveBeenCalledTimes(1));
    expect(feuille()).toBeNull();
  });

  it('un choix refusé le dit, et la feuille reste', async () => {
    kine.disponibles = { kineUid: null, kines: [thomas] };
    kine.choisir.mockRejectedValueOnce(new Error('409'));
    const onFini = signaler();
    fireEvent.click(await screen.findByRole('button', { name: 'Signaler à Thomas Roux' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Réessaie');
    expect(onFini).not.toHaveBeenCalled();
  });
});

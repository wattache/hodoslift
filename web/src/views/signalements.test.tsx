// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

import type { Patient, Signalement } from '@/api/types';
import i18n from '@/i18n';
import { SignalementsView } from './signalements';

/** LE PÔLE SANTÉ : trois listes, et ce que chacune montre.
 *
 *  Vues rouges, une faute par spec : un patient rangé laissé dans « en cours »,
 *  l'interrupteur qui envoie l'état actuel au lieu de son contraire, la puce
 *  retirée du signalement, la recherche sensible aux accents, les onglets de
 *  patients offerts à qui n'en suit aucun. */

const monde = vi.hoisted(() => ({
  patients: [] as unknown[],
  signalements: [] as unknown[],
  estKine: true,
  ranger: vi.fn(),
  choisir: vi.fn(),
}));
vi.mock('@/api/hooks/use-pole-sante', () => ({
  usePatients: () => ({ data: monde.patients }),
  useRangerLeSuivi: () => ({ mutate: monde.ranger }),
}));
vi.mock('@/api/hooks/use-signalements', () => ({
  useSignalements: () => ({ data: monde.signalements, isLoading: false }),
}));
vi.mock('@/lib/athlete-selection', () => ({
  useAthleteSelection: () => ({
    athletes: [{ id: 'a-theo' }], setSelectedId: monde.choisir, me: { isKine: monde.estKine },
  }),
}));

const patient = (p: Partial<Patient> & Pick<Patient, 'athleteId' | 'firstName' | 'lastName'>): Patient => ({
  programId: null, suiviTermineLe: null, douleur: null, seancesKine: null, ...p,
});
const signalement = (athleteId: string, prenom: string, suiviKineTermine: boolean): Signalement => ({
  athleteId, firstName: prenom, lastName: 'Bernard', programId: null, date: '2026-12-04', suiviKineTermine,
  douleurs: [{ id: 'd1', nom: 'Lombaires', zones: ['lower-back:droite'], intensite: 8, commentaire: null,
               logs: 1, recurrente: false, exercices: [] }],
});

const THEO = patient({ athleteId: 'a-theo', firstName: 'Théo', lastName: 'Bernard',
                       seancesKine: { faites: 1, prevues: 3 },
                       douleur: { nom: 'Lombaires', intensite: 8, date: '2026-12-01' } });
const LEA = patient({ athleteId: 'a-lea', firstName: 'Léa', lastName: 'Martin',
                      seancesKine: { faites: 3, prevues: 3 } });
const ELISE = patient({ athleteId: 'a-elise', firstName: 'Élise', lastName: 'Perrin',
                        suiviTermineLe: '2026-10-22T10:00:00+00:00',
                        seancesKine: { faites: 2, prevues: 4 } });

const rendre = () => render(<MemoryRouter><SignalementsView /></MemoryRouter>);
const onglet = (nom: RegExp) => screen.getByRole('tab', { name: nom });
const lignes = () => within(screen.getByRole('tabpanel')).getAllByRole('listitem');

beforeAll(async () => { await i18n.changeLanguage('fr'); });
afterEach(() => {
  cleanup();
  monde.ranger.mockClear(); monde.choisir.mockClear();
  monde.patients = []; monde.signalements = []; monde.estKine = true;
});

it('trois onglets, chacun avec son compte', () => {
  monde.patients = [THEO, LEA, ELISE];
  monde.signalements = [signalement('a-theo', 'Théo', false)];
  rendre();
  expect(onglet(/Signalements/).textContent).toMatch(/1$/);
  expect(onglet(/Suivis en cours/).textContent).toMatch(/2$/);
  expect(onglet(/Suivis terminés/).textContent).toMatch(/1$/);
});

it('« en cours » montre la douleur ouverte et les séances kiné faites sur prévues', () => {
  monde.patients = [THEO, LEA, ELISE];
  rendre();
  fireEvent.click(onglet(/Suivis en cours/));
  const [theo, lea] = lignes();
  expect(lignes()).toHaveLength(2);
  expect(theo.textContent).toContain('Théo Bernard');
  expect(theo.textContent).toContain('8/10');
  expect(theo.textContent).toContain('Lombaires');
  expect(theo.textContent).toContain('1/3');
  expect(lea.textContent).toContain('3/3');
  // Le patient rangé n'y est plus.
  expect(screen.getByRole('tabpanel').textContent).not.toContain('Élise');
});

it('« terminés » dit quand le suivi a été rangé, sans compte de séances', () => {
  monde.patients = [THEO, ELISE];
  rendre();
  fireEvent.click(onglet(/Suivis terminés/));
  expect(lignes()).toHaveLength(1);
  expect(lignes()[0].textContent).toContain('Élise Perrin');
  expect(lignes()[0].textContent).toContain('Suivi terminé le 22 oct.');
  expect(lignes()[0].textContent).not.toContain('2/4');
});

it('l’interrupteur RANGE un suivi en cours, et REPREND un suivi terminé', () => {
  monde.patients = [THEO, ELISE];
  rendre();
  fireEvent.click(onglet(/Suivis en cours/));
  const coche = screen.getByRole('switch', { name: 'Suivi en cours pour Théo Bernard' });
  expect(coche.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(coche);
  expect(monde.ranger).toHaveBeenLastCalledWith({ athleteId: 'a-theo', termine: true }, expect.anything());

  fireEvent.click(onglet(/Suivis terminés/));
  const eteint = screen.getByRole('switch', { name: 'Suivi en cours pour Élise Perrin' });
  expect(eteint.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(eteint);
  expect(monde.ranger).toHaveBeenLastCalledWith({ athleteId: 'a-elise', termine: false }, expect.anything());
});

it('le signalement d’un patient rangé paraît encore, avec sa puce', () => {
  monde.signalements = [signalement('a-theo', 'Théo', true), signalement('a-lea', 'Léa', false)];
  rendre();
  const [theo, lea] = lignes();
  expect(theo.textContent).toContain('suivi terminé');
  expect(lea.textContent).not.toContain('suivi terminé');
});

it('la recherche ignore les accents et la casse', () => {
  monde.patients = [THEO, LEA];
  rendre();
  fireEvent.click(onglet(/Suivis en cours/));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'THEO' } });
  expect(lignes()).toHaveLength(1);
  expect(lignes()[0].textContent).toContain('Théo Bernard');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
  expect(screen.getByRole('tabpanel').textContent).toContain('Personne à ce nom.');
});

it('un nom n’ouvre que la fiche que la sélection connaît', () => {
  monde.patients = [THEO, LEA];
  rendre();
  fireEvent.click(onglet(/Suivis en cours/));
  fireEvent.click(screen.getByRole('link', { name: 'Théo Bernard' }));
  expect(monde.choisir).toHaveBeenCalledWith('a-theo');
  expect(screen.queryByRole('link', { name: 'Léa Martin' })).toBeNull();
});

it('qui ne suit personne et n’est pas kiné ne voit que les signalements', () => {
  monde.estKine = false;
  rendre();
  expect(screen.getAllByRole('tab')).toHaveLength(1);
});

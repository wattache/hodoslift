// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import type { TrameProposal } from '@/api/types';
import { DescriptionDeTrame } from './description-de-trame';

beforeAll(async () => { await i18n.changeLanguage('fr'); });
afterEach(cleanup);

const proposition = (inconnus: string[] = []): TrameProposal => ({
  base: { principles: [], accessories: [] }, remarks: [],
  unknownMovements: inconnus.map(name => ({ name, suggestions: [] })),
} as unknown as TrameProposal);

type Props = ComponentProps<typeof DescriptionDeTrame>;
const monter = (props: Partial<Props> = {}) => {
  const gestes = { onDecrire: vi.fn(), onCreer: vi.fn(), onRemplacer: vi.fn(), onAppliquer: vi.fn(), onAbandonner: vi.fn() };
  const tout: Props = { proposition: null, echange: [], change: null, reporte: false, enLigne: true,
                        redaction: false, application: false, ...gestes, ...props };
  const rendu = render(<DescriptionDeTrame {...tout} />);
  return { gestes, remonter: (suite: Partial<Props>) => rendu.rerender(<DescriptionDeTrame {...tout} {...suite} />) };
};
const zone = () => screen.getByRole('textbox') as HTMLTextAreaElement;

/** William, 24/11 : « c'est pas interactif du tout. Il faut abandonner suite à
 *  son message, puis retaper ». Une proposition à l'écran se CORRIGE.
 *  MUTATIONS QUI ROUGISSENT : pas de zone de saisie sous la proposition ; la zone
 *  qui ne se vide pas après un tour ; l'échange qui n'affiche que la dernière
 *  réponse ; « Appliquer » resté allumé pendant qu'un tour se rédige. */
describe('décrire ses retouches', () => {
  it('sans proposition, envoie la description', () => {
    const { gestes } = monter();
    fireEvent.change(zone(), { target: { value: '  dips au lundi ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Proposer' }));
    expect(gestes.onDecrire).toHaveBeenCalledWith('dips au lundi');
  });

  it('sous une proposition, le coach répond sans l’abandonner', () => {
    const { gestes } = monter({ proposition: proposition(), change: true,
                                echange: [{ text: 'du squat le lundi', remarks: ['En quel tier ?'] }] });
    fireEvent.change(zone(), { target: { value: 'en tertiaire' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(gestes.onDecrire).toHaveBeenCalledWith('en tertiaire');
    expect(gestes.onAbandonner).not.toHaveBeenCalled();
  });

  it('montre tout l’échange, demandes et réponses', () => {
    monter({ proposition: proposition(), change: true, echange: [
      { text: 'du pullover le mardi', remarks: [] },
      { text: 'du squat le lundi', remarks: ['En quel tier ?'] },
    ] });
    const echange = screen.getByRole('log');
    expect(echange.textContent).toBe('du pullover le mardidu squat le lundiEn quel tier ?');
  });

  it('vide la zone quand un tour de plus est arrivé, pas avant', () => {
    const tour = { text: 'du squat le lundi', remarks: [] };
    const { remonter } = monter({ proposition: proposition(), change: true, echange: [tour] });
    fireEvent.change(zone(), { target: { value: 'en tertiaire' } });
    remonter({ proposition: proposition(), change: true, echange: [tour], redaction: true });
    expect(zone().value).toBe('en tertiaire');
    remonter({ proposition: proposition(), change: true, echange: [tour, { text: 'en tertiaire', remarks: [] }] });
    expect(zone().value).toBe('');
  });

  it('n’applique pas une proposition qu’un tour est en train de changer', () => {
    const { remonter } = monter({ proposition: proposition(), change: true, echange: [] });
    const appliquer = () => screen.getByRole('button', { name: 'Appliquer à la trame' }) as HTMLButtonElement;
    expect(appliquer().disabled).toBe(false);
    remonter({ proposition: proposition(), change: true, echange: [], redaction: true });
    expect(appliquer().disabled).toBe(true);
  });

  it('un exercice inconnu bloque « Appliquer », pas la suite de l’échange', () => {
    monter({ proposition: proposition(['SCAPULAR FLY']), change: true, echange: [] });
    expect((screen.getByRole('button', { name: 'Appliquer à la trame' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(zone(), { target: { value: 'remplace-le par du pectoral fly' } });
    expect((screen.getByRole('button', { name: 'Envoyer' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

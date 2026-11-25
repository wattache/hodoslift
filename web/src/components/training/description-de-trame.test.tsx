// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import type { TrameProposal } from '@/api/types';
import { DescriptionDeTrame } from './description-de-trame';

beforeAll(async () => { await i18n.changeLanguage('fr'); });
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  delete (navigator as unknown as Record<string, unknown>).brave;
});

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

  it('ne laisse ni créer ni remplacer un inconnu pendant qu’un tour se rédige', () => {
    const avecVoisin = { ...proposition(), unknownMovements: [{ name: 'SCAPULAR FLY', suggestions: ['REAR DELT FLY'] }] };
    const { gestes } = monter({ proposition: avecVoisin, change: true, redaction: true,
                                echange: [{ text: 'ajoute du scapular fly', remarks: [] }] });
    fireEvent.click(screen.getByRole('button', { name: /Créer/ }));
    fireEvent.click(screen.getByRole('button', { name: /REAR DELT FLY/ }));
    expect(gestes.onCreer).not.toHaveBeenCalled();
    expect(gestes.onRemplacer).not.toHaveBeenCalled();
  });

  it('un exercice inconnu bloque « Appliquer », pas la suite de l’échange', () => {
    monter({ proposition: proposition(['SCAPULAR FLY']), change: true, echange: [] });
    expect((screen.getByRole('button', { name: 'Appliquer à la trame' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(zone(), { target: { value: 'remplace-le par du pectoral fly' } });
    expect((screen.getByRole('button', { name: 'Envoyer' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

/** Le navigateur qui sait écouter, réduit à ce que la dictée lui demande. */
class FausseEcoute {
  static derniere: FausseEcoute | null = null;
  lang = ''; continuous = false; interimResults = false;
  onresult: ((e: { results: unknown }) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  demarree = false; coupee = false;
  constructor() { FausseEcoute.derniere = this; }
  start() { this.demarree = true; }
  stop() { this.onend?.(); }
  abort() { this.coupee = true; this.onend?.(); }
  dire(...dits: string[]) {
    this.onresult?.({ results: Object.assign(dits.map(transcript => [{ transcript }]), { length: dits.length }) });
  }
}
const avecLEcoute = () => {
  (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FausseEcoute;
  FausseEcoute.derniere = null;
};
const ecoute = () => FausseEcoute.derniere!;

/** William, 24/11 : « on peut intégrer les vocaux ? » — le micro du navigateur,
 *  là où il existe.
 *  MUTATIONS QUI ROUGISSENT : le bouton montré sans reconnaissance ; ce qui est
 *  dit écrit ailleurs que dans la zone, ou à la place de ce qu'elle portait ; une
 *  frappe qui laisse la dictée réécrire par-dessus ; un refus du micro muet ;
 *  le bouton montré à Brave ; `network` rendu comme une panne quelconque. */
describe('dicter ses retouches', () => {
  it('ne montre pas de micro à un navigateur qui ne sait pas écouter', () => {
    monter();
    expect(screen.queryByRole('button', { name: 'Dicter' })).toBeNull();
  });

  // Brave expose la classe sans service derrière : l'écoute n'y démarre jamais.
  it('ne montre pas de micro à Brave, qui expose l’écoute sans pouvoir transcrire', () => {
    avecLEcoute();
    (navigator as unknown as Record<string, unknown>).brave = {};
    monter();
    expect(screen.queryByRole('button', { name: 'Dicter' })).toBeNull();
  });

  it('dit qu’un navigateur sans service de transcription ne sait pas dicter', () => {
    avecLEcoute();
    monter();
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    act(() => { ecoute().onerror?.({ error: 'network' }); ecoute().onend?.(); });
    expect(screen.getByRole('alert').textContent).toBe('Ce navigateur ne sait pas dicter. Essaie Chrome ou Safari.');
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    act(() => { ecoute().onerror?.({ error: 'audio-capture' }); ecoute().onend?.(); });
    expect(screen.getByRole('alert').textContent).toBe('La dictée n’a pas démarré.');
  });

  it('écrit ce qui est dit à la suite de la zone, dans la langue de l’interface', () => {
    avecLEcoute();
    const { gestes } = monter();
    fireEvent.change(zone(), { target: { value: 'dips au lundi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    expect(ecoute().demarree).toBe(true);
    expect(ecoute().lang).toBe('fr-FR');
    act(() => ecoute().dire('et trois séries ', 'de shrug'));
    expect(zone().value).toBe('dips au lundi et trois séries de shrug');
    // Un second appui arrête l'écoute ; le texte reste, et part comme s'il était tapé.
    fireEvent.click(screen.getByRole('button', { name: 'Arrêter la dictée' }));
    expect(screen.getByRole('button', { name: 'Dicter' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Proposer' }));
    expect(gestes.onDecrire).toHaveBeenCalledWith('dips au lundi et trois séries de shrug');
  });

  it('rend la main à la première frappe', () => {
    avecLEcoute();
    monter();
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    const premiere = ecoute();
    act(() => premiere.dire('dips au lundi'));
    fireEvent.change(zone(), { target: { value: 'dips au mardi' } });
    expect(premiere.coupee).toBe(true);
    act(() => premiere.dire('dips au lundi et puis'));
    expect(zone().value).toBe('dips au mardi');
  });

  it('dit que le micro est refusé', () => {
    avecLEcoute();
    monter();
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    act(() => { ecoute().onerror?.({ error: 'not-allowed' }); ecoute().onend?.(); });
    expect(screen.getByRole('alert').textContent).toBe('Le navigateur refuse le micro à cette page.');
    // Un silence n'est pas une erreur.
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    act(() => { ecoute().onerror?.({ error: 'no-speech' }); ecoute().onend?.(); });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

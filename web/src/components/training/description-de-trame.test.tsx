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
  vi.unstubAllGlobals();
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

/** Le navigateur qui enregistre, réduit à ce que la dictée lui demande. */
class FauxEnregistreur {
  static dernier: FauxEnregistreur | null = null;
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/mp4';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() { FauxEnregistreur.dernier = this; }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['son'], { type: this.mimeType }) });
    this.onstop?.();
  }
}
const piste = { stop: vi.fn() };
const avecLeMicro = (refus = false) => {
  vi.stubGlobal('MediaRecorder', FauxEnregistreur);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    getUserMedia: refus ? () => Promise.reject(new DOMException('non', 'NotAllowedError'))
                        : () => Promise.resolve({ getTracks: () => [piste] }),
  } });
  FauxEnregistreur.dernier = null;
};
const enregistreur = () => FauxEnregistreur.dernier!;
/** Une transcription qu'on rend quand on veut. */
const transcription = () => {
  let rendre: (texte: string) => void = () => {};
  let echouer: (e: Error) => void = () => {};
  const fn = vi.fn((_audio: Blob, _langue: string) => new Promise<string>((ok, ko) => { rendre = ok; echouer = ko; }));
  return { fn, rendre: (t: string) => act(async () => { rendre(t); }), echouer: () => act(async () => { echouer(new Error('503')); }) };
};
const dicter = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Dicter' })); });
const arreter = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Arrêter la dictée' })); });

/** William, 25/11 : Safari lisait « deep » pour « dips » — la voix part chez
 *  brokkr, qui transcrit avec la bibliothèque.
 *  MUTATIONS QUI ROUGISSENT : le micro montré sans transcription ; ce qui est dit
 *  écrit à la place de ce que la zone portait ; une frappe qui laisse la
 *  transcription réécrire par-dessus ; un refus du micro muet ; un échec muet. */
describe('dicter ses retouches', () => {
  it('ne montre pas de micro sans transcription ni enregistreur', () => {
    avecLeMicro();
    monter();
    expect(screen.queryByRole('button', { name: 'Dicter' })).toBeNull();
    cleanup();
    vi.stubGlobal('MediaRecorder', undefined);
    monter({ onTranscrire: transcription().fn });
    expect(screen.queryByRole('button', { name: 'Dicter' })).toBeNull();
  });

  it('écrit ce qui est dit à la suite de la zone, dans la langue de l’interface', async () => {
    avecLeMicro();
    const t = transcription();
    const { gestes } = monter({ onTranscrire: t.fn });
    fireEvent.change(zone(), { target: { value: 'dips au lundi' } });
    await dicter();
    expect(enregistreur().state).toBe('recording');
    await arreter();
    expect(t.fn).toHaveBeenCalledWith(expect.any(Blob), 'fr-FR');
    expect(piste.stop).toHaveBeenCalled();
    // Pendant la transcription, rien ne part.
    expect((screen.getByRole('button', { name: 'Proposer' }) as HTMLButtonElement).disabled).toBe(true);
    await t.rendre('et trois séries de shrug');
    expect(zone().value).toBe('dips au lundi et trois séries de shrug');
    fireEvent.click(screen.getByRole('button', { name: 'Proposer' }));
    expect(gestes.onDecrire).toHaveBeenCalledWith('dips au lundi et trois séries de shrug');
  });

  it('rend la main à la première frappe', async () => {
    avecLeMicro();
    const t = transcription();
    monter({ onTranscrire: t.fn });
    await dicter();
    await arreter();
    fireEvent.change(zone(), { target: { value: 'dips au mardi' } });
    await t.rendre('dips au lundi');
    expect(zone().value).toBe('dips au mardi');
  });

  it('dit que le micro est refusé, et qu’une transcription a échoué', async () => {
    avecLeMicro(true);
    const t = transcription();
    monter({ onTranscrire: t.fn });
    await dicter();
    expect(screen.getByRole('alert').textContent).toBe('Le navigateur refuse le micro à cette page.');
    avecLeMicro();
    await dicter();
    await arreter();
    await t.echouer();
    expect(screen.getByRole('alert').textContent).toBe('La dictée n’a pas abouti. Tape ta demande, ou réessaie.');
  });
});

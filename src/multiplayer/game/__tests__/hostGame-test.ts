import { getLogEntries, resetLog } from '@/lib/log';
import { PotatoController } from '@/game/potato/controller/PotatoController';
import { createPotatoGame } from '@/game/potato/engine';
import { createRng } from '@/game/rng';
import { fakeClock } from '@/game/testing/fakeClock';
import type { Question } from '@/game/types';

import { HostGame } from '../hostGame';

const DECK: Question[] = Array.from({ length: 6 }, (_, i) => ({
  id: `q${i}`,
  category: 'Historia',
  question: `pytanie ${i}`,
  answers: [`odp${i}`],
  answerType: 'nazwa',
  difficulty: 1,
}));

const PLAYERS = [
  { id: 'h1', name: 'Ala', isHuman: true },
  { id: 'h2', name: 'Ola', isHuman: true },
  { id: 'b1', name: 'Bot', isHuman: false, botId: 'krysia' },
];

function setup() {
  const timers = fakeClock();
  const game = createPotatoGame({ players: PLAYERS, deck: DECK });
  const controller = new PotatoController({ game, difficulty: 'normal', rng: createRng(5), clock: timers.clock, humanEnd: 'all' });
  const send = jest.fn();
  const host = new HostGame(controller, {}, send, timers.clock);
  return { host, controller, send, timers };
}

beforeEach(() => resetLog());

describe('HostGame: publikowanie migawek', () => {
  it('każda zmiana sterownika leci do wszystkich, bez talii pytań', () => {
    const { host, controller, send, timers } = setup();
    controller.start();
    expect(send).toHaveBeenCalled();
    const snapshot = send.mock.calls[send.mock.calls.length - 1][0];
    expect(snapshot.sentAt).toBe(timers.clock.now());
    expect(snapshot.view.game.deck).toEqual([]);
    expect(snapshot.view.game.players).toHaveLength(PLAYERS.length);
    host.dispose();
  });
});

describe('HostGame: kto może co zrobić', () => {
  it('gość spoza stołu (np. bot) nie wykonuje żadnej akcji', () => {
    const { host, controller } = setup();
    controller.start();
    controller.acceptRound();
    expect(host.handleAction('b1', { kind: 'answer', text: 'odp0' })).toBe(false);
    expect(controller.getView().game.holderId).toBe('h1');
    expect(getLogEntries().some((e) => e.message === 'Odrzucona akcja gracza' && e.data?.reason === 'not-a-player')).toBe(true);
    host.dispose();
  });

  it('odpowiedź od gracza, który nie trzyma ziemniaka: odrzucona', () => {
    const { host, controller } = setup();
    controller.start();
    controller.acceptRound();
    expect(host.handleAction('h2', { kind: 'answer', text: 'odp0' })).toBe(false);
    expect(controller.getView().overlay).toBeNull();
    host.dispose();
  });

  it('odpowiedź od trzymającego ziemniak przechodzi do sterownika', () => {
    const { host, controller } = setup();
    controller.start();
    expect(host.handleAction('h1', { kind: 'accept' })).toBe(true);
    expect(host.handleAction('h1', { kind: 'answer', text: 'zupełnie zła' })).toBe(true);
    expect(controller.getView().overlay?.kind).toBe('reveal');
    host.dispose();
  });

  it('wskazanie od gracza, który nie wygrał pytania: odrzucone', () => {
    const { host, controller } = setup();
    controller.start();
    controller.acceptRound();
    expect(host.handleAction('h2', { kind: 'pick', targetId: 'b1' })).toBe(false);
    expect(host.handleAction('h1', { kind: 'blindPass', targetId: 'b1' })).toBe(true);
    host.dispose();
  });

  it('zamknięcie planszy rundy może zrobić każdy człowiek przy stole', () => {
    const { host, controller } = setup();
    controller.start();
    expect(controller.getView().overlay?.kind).toBe('round');
    expect(host.handleAction('h2', { kind: 'accept' })).toBe(true);
    expect(controller.getView().overlay).toBeNull();
    host.dispose();
  });
});

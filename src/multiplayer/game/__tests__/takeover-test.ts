import { BOT_PROFILES } from '@/game/bots/profiles';
import type { PotatoView } from '@/game/potato/controller/PotatoController';
import { createPotatoGame, reducePotato } from '@/game/potato/engine';
import type { Question } from '@/game/types';
import { resetLog } from '@/lib/log';
import type { Skin, SkinCatalog } from '@/skins/catalog';

import type { GameEvent, RoomState } from '../../RoomClient';
import type { GameSnapshot, RoomView } from '../../protocol';
import { RemoteGame } from '../remoteGame';
import { MultiplayerGame, type MultiplayerTransport } from '../multiplayerGame';
import { buildSnapshot, MAX_DECK_LENGTH, readSnapshot } from '../snapshot';

const DECK: Question[] = Array.from({ length: 8 }, (_, i) => ({
  id: `q${i}`,
  category: 'Historia',
  question: `pytanie ${i}`,
  answers: [`odp${i}`],
  answerType: 'nazwa',
  difficulty: 1,
}));

const HUMANS = [
  { id: 'p1', name: 'Ala' },
  { id: 'p2', name: 'Ola' },
];

const frames = { normal: 1, smile: 1, 'closed-eyes': 1 } as const;
const skin = (id: string, pool: Skin['pool']): Skin => ({ id, pool, frames });
const CATALOG: SkinCatalog = {
  male: BOT_PROFILES.map((profile) => skin(profile.skinId, 'male')),
  female: [],
  player: [skin('player/001', 'player'), skin('player/002', 'player')],
  host: null,
};

/** Atrapa połączenia: zbiera wysłane migawki i pozwala podać zdarzenia gry od serwera. */
function fakeTransport(initial: RoomState) {
  let room: RoomState = initial;
  const roomListeners = new Set<() => void>();
  const gameListeners = new Set<(event: GameEvent) => void>();
  const sentStates: GameSnapshot[] = [];
  const transport: MultiplayerTransport = {
    getState: () => room,
    subscribe: (listener) => {
      roomListeners.add(listener);
      return () => {
        roomListeners.delete(listener);
      };
    },
    subscribeGame: (listener) => {
      gameListeners.add(listener);
      return () => {
        gameListeners.delete(listener);
      };
    },
    sendGameAction: () => {},
    sendGameState: (snapshot) => sentStates.push(snapshot),
  };
  return {
    transport,
    sentStates,
    emit(event: GameEvent) {
      for (const listener of gameListeners) listener(event);
    },
    setRoom(next: RoomState) {
      room = next;
      for (const listener of roomListeners) listener();
    },
  };
}

const roomWith = (hostId: string, otherId: string): RoomView => ({
  code: 'ABCDE',
  started: true,
  players: [
    { id: hostId, nick: hostId, host: true, skinId: null, connected: true },
    { id: otherId, nick: otherId, host: false, skinId: null, connected: true },
  ],
  category: 'Historia',
  difficulty: 'normal',
});

/** Host A prowadzi grę i wysyła migawki; gość B je dostaje. Zwraca ostatnią migawkę i id talii. */
function playOnHostA() {
  const a = fakeTransport({ status: 'in-room', room: roomWith('p1', 'p2'), youId: 'p1' });
  const hostGame = new MultiplayerGame(a.transport);
  const host = hostGame.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 5 });
  host.controller.start();
  const lastSnapshot = a.sentStates[a.sentStates.length - 1];
  return { snapshot: lastSnapshot, deckIds: host.controller.getView().game.deck.map((q) => q.id), game: hostGame, sent: a.sentStates };
}

beforeEach(() => resetLog());

describe('kolejność talii w migawce', () => {
  const view = {
    game: reducePotato(
      createPotatoGame({
        players: [
          { id: 'p1', name: 'Ala', isHuman: true },
          { id: 'b1', name: 'Bot', isHuman: false, botId: 'krysia' },
          { id: 'b2', name: 'Bot 2', isHuman: false, botId: 'marek' },
        ],
        deck: DECK,
      }),
      { type: 'start', holderId: 'p1' },
    ),
  } as unknown as PotatoView;

  it('numery pytań wracają z migawką', () => {
    const raw = buildSnapshot(view, {}, 1, { order: [2, 0, 1], questionCount: 3 });
    expect(readSnapshot(raw)?.deck).toEqual({ order: [2, 0, 1], questionCount: 3 });
  });

  it('numer spoza zestawu: talia nieznana (bez przejęcia)', () => {
    const raw = buildSnapshot(view, {}, 1, { order: [0, 9], questionCount: 3 });
    expect(readSnapshot(raw)?.deck).toBeNull();
  });

  it('za długa talia jest odrzucana', () => {
    const order = Array.from({ length: MAX_DECK_LENGTH + 1 }, () => 0);
    const raw = buildSnapshot(view, {}, 1, { order, questionCount: 1 });
    expect(readSnapshot(raw)?.deck).toBeNull();
  });

  it('migawka bez talii (stary host) czyta się jak bez przejęcia', () => {
    const raw = buildSnapshot(view, {}, 1);
    const { deckOrder: _omit, ...rest } = raw;
    expect(readSnapshot(rest)?.deck).toBeNull();
  });

  it('host wysyła kolejność, która wskazuje na to samo talię', () => {
    const { snapshot, deckIds } = playOnHostA();
    const deck = readSnapshot(snapshot)?.deck;
    expect(deck?.questionCount).toBe(DECK.length);
    expect(deck?.order.map((i) => DECK[i].id)).toEqual(deckIds);
  });
});

describe('przejęcie prowadzenia', () => {
  it('gość z migawką przejmuje grę z tą samą talią i fazą', () => {
    const original = playOnHostA();
    const b = fakeTransport({ status: 'in-room', room: roomWith('p1', 'p2'), youId: 'p2' });
    const guest = new MultiplayerGame(b.transport);
    b.emit({ type: 'state', snapshot: original.snapshot });
    expect(guest.canResume()).toBe(true);

    // Poprzedni host wyszedł: p2 jest teraz pierwszy w pokoju.
    b.setRoom({ status: 'in-room', room: roomWith('p2', 'p1'), youId: 'p2' });
    const host = guest.takeOver({ questions: DECK, difficulty: 'normal', catalog: CATALOG });

    expect(host).not.toBeNull();
    expect(host?.controller.getView().game.deck.map((q) => q.id)).toEqual(original.deckIds);
    expect(host?.controller.getView().game.phase).toBe(readSnapshot(original.snapshot)?.view.game.phase);
    guest.dispose();
    original.game.dispose();
  });

  it('pytania o innej liczbie niż w migawce: przejęcia nie ma', () => {
    const original = playOnHostA();
    const b = fakeTransport({ status: 'in-room', room: roomWith('p1', 'p2'), youId: 'p2' });
    const guest = new MultiplayerGame(b.transport);
    b.emit({ type: 'state', snapshot: original.snapshot });
    const host = guest.takeOver({ questions: DECK.slice(0, 5), difficulty: 'normal', catalog: CATALOG });
    expect(host).toBeNull();
    guest.dispose();
    original.game.dispose();
  });

  it('bez migawki nie ma czego wznawiać', () => {
    const b = fakeTransport({ status: 'in-room', room: roomWith('p1', 'p2'), youId: 'p2' });
    const guest = new MultiplayerGame(b.transport);
    expect(guest.canResume()).toBe(false);
    expect(guest.takeOver({ questions: DECK, difficulty: 'normal', catalog: CATALOG })).toBeNull();
    guest.dispose();
  });

  it('nowy host od razu rozsyła migawkę z talią', () => {
    const original = playOnHostA();
    const b = fakeTransport({ status: 'in-room', room: roomWith('p1', 'p2'), youId: 'p2' });
    const guest = new MultiplayerGame(b.transport);
    b.emit({ type: 'state', snapshot: original.snapshot });
    b.setRoom({ status: 'in-room', room: roomWith('p2', 'p1'), youId: 'p2' });
    guest.takeOver({ questions: DECK, difficulty: 'normal', catalog: CATALOG });
    expect(b.sentStates.length).toBe(1);
    expect(readSnapshot(b.sentStates[0])?.deck?.questionCount).toBe(DECK.length);
    guest.dispose();
    original.game.dispose();
  });
});

describe('sync i rozmiar migawki', () => {
  it('sync od gracza: host rozsyła migawkę ponownie, bez zmiany stanu gry', () => {
    const { game, sent } = playOnHostA();
    const host = game.getHost();
    const phaseBefore = host?.controller.getView().game.phase;
    const sentBefore = sent.length;
    expect(host?.handleAction('p2', { kind: 'sync' })).toBe(true);
    expect(sent.length).toBe(sentBefore + 1);
    expect(host?.controller.getView().game.phase).toBe(phaseBefore);
    game.dispose();
  });

  it('gość zapamiętuje talię z migawki', () => {
    const original = playOnHostA();
    const remote = new RemoteGame(() => {});
    remote.applySnapshot(readSnapshot(original.snapshot)!, 1_000);
    expect(remote.getSnapshot()?.deck?.questionCount).toBe(DECK.length);
    original.game.dispose();
  });

  it('migawka z 2000 numerami mieści się w limicie wiadomości serwera (16 KiB)', () => {
    const view = { game: { players: [], phase: 'round1', deck: [] } } as unknown as PotatoView;
    const order = Array.from({ length: 2000 }, (_, i) => i);
    const size = JSON.stringify(buildSnapshot(view, {}, 1, { order, questionCount: 2000 })).length;
    expect(size).toBeLessThan(16 * 1024);
  });
});


describe('przejęta gra rusza dalej', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('po przejęciu i starcie sterownika gra się posuwa, bez wyjątków', () => {
    const original = playOnHostA();
    const b = fakeTransport({ status: 'in-room', room: roomWith('p1', 'p2'), youId: 'p2' });
    const guest = new MultiplayerGame(b.transport);
    b.emit({ type: 'state', snapshot: original.snapshot });
    b.setRoom({ status: 'in-room', room: roomWith('p2', 'p1'), youId: 'p2' });
    const host = guest.takeOver({ questions: DECK, difficulty: 'normal', catalog: CATALOG });
    expect(host).not.toBeNull();
    const before = JSON.stringify(host?.controller.getView().game);
    host?.controller.start();
    jest.advanceTimersByTime(120_000);
    expect(JSON.stringify(host?.controller.getView().game)).not.toBe(before);
    expect(b.sentStates.length).toBeGreaterThan(1);
    guest.dispose();
    original.game.dispose();
  });
});

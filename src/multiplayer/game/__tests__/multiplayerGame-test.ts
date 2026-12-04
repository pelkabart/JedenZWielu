import { BOT_PROFILES } from '@/game/bots/profiles';
import type { PotatoView } from '@/game/potato/controller/PotatoController';
import { createPotatoGame, reducePotato } from '@/game/potato/engine';
import type { Question } from '@/game/types';
import { resetLog } from '@/lib/log';
import type { Skin, SkinCatalog } from '@/skins/catalog';

import type { GameEvent, RoomState } from '../../RoomClient';
import type { GameAction, GameSnapshot, RoomView } from '../../protocol';
import { MultiplayerGame, type MultiplayerTransport } from '../multiplayerGame';
import { buildSnapshot } from '../snapshot';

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

/** Atrapa połączenia: test popycha zmiany pokoju i zdarzenia gry, a sprawdza wysłane akcje i migawki. */
function fakeTransport(initial: RoomState) {
  let room: RoomState = initial;
  const roomListeners = new Set<() => void>();
  const gameListeners = new Set<(event: GameEvent) => void>();
  const sentActions: GameAction[] = [];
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
    sendGameAction: (action) => sentActions.push(action),
    sendGameState: (snapshot) => sentStates.push(snapshot),
  };
  return {
    transport,
    sentActions,
    sentStates,
    setRoom(next: RoomState) {
      room = next;
      for (const listener of roomListeners) listener();
    },
    emit(event: GameEvent) {
      for (const listener of gameListeners) listener(event);
    },
  };
}

const roomView = (started: boolean): RoomView => ({
  code: 'ABCDE',
  started,
  players: HUMANS.map((h, i) => ({ id: h.id, nick: h.name, host: i === 0 })),
});

const inRoom = (started: boolean): RoomState => ({ status: 'in-room', room: roomView(started), youId: 'p2' });

/** Migawka tak jak wysyła ją host: widok po starcie gry. */
function snapshotOf(): GameSnapshot {
  const game = reducePotato(createPotatoGame({ players: [{ id: 'p1', name: 'Ala', isHuman: true }, { id: 'b1', name: 'Bot', isHuman: false, botId: 'krysia' }, { id: 'b2', name: 'Bot 2', isHuman: false, botId: 'marek' }], deck: DECK }), { type: 'start', holderId: 'p1' });
  const view: PotatoView = { game, overlay: null, deadline: null, timerMs: null, thinkingId: null, awaitingPick: null, choices: null, sprintEndsAt: null, paused: false, speaking: false };
  return buildSnapshot(view, {}, 1_000);
}

beforeEach(() => resetLog());

describe('MultiplayerGame: host', () => {
  it('start gry rozsyła pierwszą migawkę do wszystkich', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    const host = game.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 3 });
    host.controller.start();
    expect(fake.sentStates.length).toBeGreaterThan(0);
    const last = fake.sentStates[fake.sentStates.length - 1] as { view: { game: { deck: unknown[] } } };
    expect(last.view.game.deck).toEqual([]);
    game.dispose();
  });

  it('akcja gościa z serwera idzie do sterownika hosta', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    const host = game.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 3 });
    host.controller.start();
    expect(host.controller.getView().overlay?.kind).toBe('round');
    const holder = host.controller.getView().game.holderId;
    // Zamknięcie planszy może zrobić każdy człowiek przy stole.
    const guest = HUMANS.find((h) => h.id !== holder)!.id;
    fake.emit({ type: 'action', from: guest, action: { kind: 'accept' } });
    expect(host.controller.getView().overlay).toBeNull();
    game.dispose();
  });

  it('drugi beginHost nie tworzy nowej gry, zwraca istniejącą', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    const first = game.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 3 });
    expect(game.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 4 })).toBe(first);
    game.dispose();
  });
});

describe('MultiplayerGame: gość', () => {
  it('migawka od hosta trafia do widoku gościa', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    expect(game.ensureRemote().getView()).toBeNull();
    fake.emit({ type: 'state', snapshot: snapshotOf() });
    expect(game.ensureRemote().getView()).not.toBeNull();
    game.dispose();
  });

  it('zła migawka jest pomijana, widok zostaje pusty', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    fake.emit({ type: 'state', snapshot: { nie: 'migawka' } });
    expect(game.ensureRemote().getView()).toBeNull();
    game.dispose();
  });

  it('akcja gościa idzie przez transport do serwera', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    game.ensureRemote().pick('p1');
    expect(fake.sentActions).toEqual([{ kind: 'pick', targetId: 'p1' }]);
    game.dispose();
  });
});

describe('MultiplayerGame: koniec gry', () => {
  it('pokój przestaje grać: gra hosta się zatrzymuje, a widok gościa znika', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    const host = game.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 3 });
    host.controller.start();
    fake.setRoom(inRoom(false));
    expect(game.getHost()).toBeNull();
    expect(game.ensureRemote().getView()).toBeNull();
  });

  it('wyjście z pokoju zwalnia grę', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    game.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 3 });
    fake.setRoom({ status: 'idle' });
    expect(game.getHost()).toBeNull();
  });

  it('zmiany pokoju podczas trwającej gry nie zwalniają jej', () => {
    const fake = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(fake.transport);
    const host = game.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 3 });
    fake.setRoom(inRoom(true));
    expect(game.getHost()).toBe(host);
    game.dispose();
  });
});

describe('MultiplayerGame: wybrane postacie graczy', () => {
  it('beginHost przydziela gracza skórkę, którą wybrał w pokoju', () => {
    const t = fakeTransport(inRoom(true));
    const game = new MultiplayerGame(t.transport);
    const host = game.beginHost({
      humans: HUMANS,
      questions: DECK,
      catalog: CATALOG,
      skinPreferences: { p1: 'player/002', p2: 'player/001' },
      seed: 3,
    });
    expect(host.skins.p1?.id).toBe('player/002');
    expect(host.skins.p2?.id).toBe('player/001');
    game.dispose();
  });
});

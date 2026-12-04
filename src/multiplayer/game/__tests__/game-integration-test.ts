import { BOT_PROFILES } from '@/game/bots/profiles';
import { createPotatoMultiplayerGame } from '@/game/potato/multiplayer';
import { createRng } from '@/game/rng';
import type { Question } from '@/game/types';
import { resetLog } from '@/lib/log';
import type { Skin, SkinCatalog } from '@/skins/catalog';

import type { GameEvent, RoomState } from '../../RoomClient';
import type { GameAction, GameSnapshot, RoomView } from '../../protocol';
import { MultiplayerGame, type MultiplayerTransport } from '../multiplayerGame';

/**
 * Dwa telefony w jednym procesie: host i gość połączeni „zwrotnie” zamiast przez serwer.
 * Sprawdza cały przepływ gry: akcja gościa → sterownik hosta → migawka → widok gościa.
 * Serwer ma własne testy (`server/src/__tests__/game-app.test.ts`).
 */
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

const ROOM: RoomView = {
  code: 'ABCDE',
  started: true,
  players: [
    { id: 'p1', nick: 'Ala', host: true },
    { id: 'p2', nick: 'Ola', host: false },
  ],
};

/** Połączenie „zwrotne”: co jeden wyśle, drugi dostaje jako zdarzenie gry od serwera. */
function linkedPair() {
  const state: RoomState = { status: 'in-room', room: ROOM, youId: 'p1' };
  const make = () => {
    const gameListeners = new Set<(event: GameEvent) => void>();
    const transport: MultiplayerTransport = {
      getState: () => state,
      subscribe: () => () => {},
      subscribeGame: (listener) => {
        gameListeners.add(listener);
        return () => {
          gameListeners.delete(listener);
        };
      },
      sendGameAction: () => {},
      sendGameState: () => {},
    };
    return { transport, gameListeners };
  };
  const host = make();
  const guest = make();
  // Gość wysyła akcję → serwer dopisuje nadawcę i przekazuje hostowi.
  const relayAction = (from: string) => (action: GameAction) => {
    for (const listener of host.gameListeners) listener({ type: 'action', from, action });
  };
  // Host rozsyła migawkę do wszystkich (także do siebie, co gra ignoruje).
  const relayState = (snapshot: GameSnapshot) => {
    for (const listener of [...host.gameListeners, ...guest.gameListeners]) listener({ type: 'state', snapshot });
  };
  host.transport.sendGameState = relayState;
  host.transport.sendGameAction = relayAction('p1');
  guest.transport.sendGameState = relayState;
  guest.transport.sendGameAction = relayAction('p2');
  return { host: host.transport, guest: guest.transport };
}

/** Ziarno, przy którym pierwszy człowiek przy stole to `wanted` (on zaczyna pierwszą rundę). */
function seedStartingWith(wanted: string): number {
  for (let seed = 1; seed < 500; seed++) {
    const game = createPotatoMultiplayerGame({ humans: HUMANS, questions: DECK, rng: createRng(seed) });
    if (game.players.find((p) => p.isHuman)!.id === wanted) return seed;
  }
  throw new Error('brak ziarna');
}

beforeEach(() => resetLog());

describe('gra w pokoju: host i gość', () => {
  it('odpowiedź gościa dociera do sterownika hosta, a wynik wraca do gościa', () => {
    const { host, guest } = linkedPair();
    const hostGame = new MultiplayerGame(host);
    const guestGame = new MultiplayerGame(guest);
    const game = hostGame.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: seedStartingWith('p2') });
    game.controller.start();

    // Gość jest pierwszy przy ziemniaku, więc najpierw zamyka planszę rundy, a potem odpowiada.
    const remote = guestGame.ensureRemote();
    expect(remote.getView()!.game.holderId).toBe('p2');
    remote.acceptRound();
    remote.submitAnswer('zupełnie zła odpowiedź');

    expect(game.controller.getView().overlay?.kind).toBe('reveal');
    expect(remote.getView()!.overlay?.kind).toBe('reveal');
    hostGame.dispose();
    guestGame.dispose();
  });

  it('gość, który nie trzyma ziemniaka, nie zmienia gry', () => {
    const { host, guest } = linkedPair();
    const hostGame = new MultiplayerGame(host);
    const guestGame = new MultiplayerGame(guest);
    const game = hostGame.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: seedStartingWith('p1') });
    game.controller.start();
    const remote = guestGame.ensureRemote();
    expect(remote.getView()!.game.holderId).toBe('p1');
    remote.acceptRound();
    const before = game.controller.getView().game;
    // Ziemniak ma p1, więc odpowiedź p2 nie może nic zmienić.
    remote.submitAnswer('zupełnie zła odpowiedź');
    expect(game.controller.getView().game).toBe(before);
    expect(game.controller.getView().overlay).toBeNull();
    hostGame.dispose();
    guestGame.dispose();
  });

  it('gość dostaje widok z tymi samymi skórkami co host', () => {
    const { host, guest } = linkedPair();
    const hostGame = new MultiplayerGame(host);
    const guestGame = new MultiplayerGame(guest);
    const game = hostGame.beginHost({ humans: HUMANS, questions: DECK, catalog: CATALOG, seed: 11 });
    game.controller.start();
    const skinIds = guestGame.ensureRemote().getSkinIds();
    for (const [id, assigned] of Object.entries(game.skins)) {
      expect(skinIds[id]).toBe(assigned?.id ?? null);
    }
    hostGame.dispose();
    guestGame.dispose();
  });
});

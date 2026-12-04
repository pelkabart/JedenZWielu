import { realClock, type Clock } from '@/game/clock';
import { PotatoController } from '@/game/potato/controller/PotatoController';
import { createPotatoMultiplayerGame, type MultiplayerHuman } from '@/game/potato/multiplayer';
import { createRng } from '@/game/rng';
import type { Difficulty, Question } from '@/game/types';
import { createLogger } from '@/lib/log';
import type { GameAction, GameSnapshot } from '@/multiplayer/protocol';
import type { SkinCatalog } from '@/skins/catalog';

import type { GameEvent, RoomState } from '../RoomClient';

import { assignGameSkins } from './gameSkins';
import { HostGame } from './hostGame';
import { readSnapshot } from './snapshot';
import { RemoteGame } from './remoteGame';

const log = createLogger('multiplayer-gra');

/** Poziom gry w pokoju. Wybór poziomu w pokoju to osobny krok, na razie jest stały. */
export const MULTIPLAYER_DIFFICULTY: Difficulty = 'normal';

/** Część połączenia z serwerem, której potrzebuje gra. `RoomClient` ją spełnia. */
export interface MultiplayerTransport {
  getState(): RoomState;
  subscribe(listener: () => void): () => void;
  subscribeGame(listener: (event: GameEvent) => void): () => void;
  sendGameAction(action: GameAction): void;
  sendGameState(snapshot: GameSnapshot): void;
}

export interface BeginHostOptions {
  humans: readonly MultiplayerHuman[];
  questions: Question[];
  catalog: SkinCatalog;
  availableSkinIds?: ReadonlySet<string>;
  /** Wybrane postacie graczy (id gracza → id skórki). Brak wpisu = bez wyboru. */
  skinPreferences?: Readonly<Record<string, string | null | undefined>>;
  /** Ziarno losowania; w testach stałe. */
  seed?: number;
}

/**
 * Stan gry w pokoju na tym telefonie: albo prowadzę (`HostGame`), albo oglądam stół (`RemoteGame`).
 * Gra kończy się razem z pokojem: gdy pokój przestaje grać albo wychodzimy, wszystko się zwalnia.
 */
export class MultiplayerGame {
  private host: HostGame | null = null;
  private remote: RemoteGame | null = null;

  constructor(
    private readonly transport: MultiplayerTransport,
    private readonly clock: Clock = realClock,
  ) {
    transport.subscribeGame((event) => this.onGameEvent(event));
    transport.subscribe(() => this.onRoomChange());
  }

  getHost(): HostGame | null {
    return this.host;
  }

  /** Host: tworzy grę dla ludzi z pokoju. Jeśli już trwa, zwraca istniejącą. */
  beginHost({ humans, questions, catalog, availableSkinIds, skinPreferences, seed = Date.now() }: BeginHostOptions): HostGame {
    if (this.host) return this.host;
    const rng = createRng(seed);
    const game = createPotatoMultiplayerGame({ humans, questions, rng, availableSkinIds });
    const skins = assignGameSkins(game.players, catalog, skinPreferences);
    const controller = new PotatoController({ game, difficulty: MULTIPLAYER_DIFFICULTY, rng, humanEnd: 'all' });
    log.info('Nowa gra w pokoju', { seed, humans: humans.length, seats: game.players.length });
    this.host = new HostGame(controller, skins, (snapshot) => this.transport.sendGameState(snapshot), this.clock);
    return this.host;
  }

  /** Gość: odbiera migawki i wysyła akcje. Tworzy się przy pierwszym użyciu. */
  ensureRemote(): RemoteGame {
    if (!this.remote) this.remote = new RemoteGame((action) => this.transport.sendGameAction(action));
    return this.remote;
  }

  /** Zwalnia grę: zatrzymuje zegary hosta i zapomina o stole gościa. */
  dispose() {
    this.host?.dispose();
    this.host = null;
    this.remote = null;
  }

  private onGameEvent(event: GameEvent) {
    if (event.type === 'action') {
      this.host?.handleAction(event.from, event.action);
      return;
    }
    if (event.type === 'state') {
      // Host sam rozsyła migawki, więc własnej nie stosuje.
      if (this.host) return;
      const snapshot = readSnapshot(event.snapshot);
      if (!snapshot) {
        log.warn('Zła migawka stołu, pomijam');
        return;
      }
      this.ensureRemote().applySnapshot(snapshot, this.clock.now());
    }
  }

  private onRoomChange() {
    const state = this.transport.getState();
    const live = state.status === 'in-room' && state.room.started;
    if (!live) this.dispose();
  }
}

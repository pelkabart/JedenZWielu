import { realClock, type Clock } from '@/game/clock';
import { PotatoController } from '@/game/potato/controller/PotatoController';
import { createPotatoMultiplayerGame, type MultiplayerHuman } from '@/game/potato/multiplayer';
import { createRng } from '@/game/rng';
import type { Difficulty, Question } from '@/game/types';
import { createLogger } from '@/lib/log';
import type { GameAction, GameSnapshot } from '@/multiplayer/protocol';
import type { SkinCatalog } from '@/skins/catalog';

import type { GameEvent, RoomState } from '../RoomClient';

import type { PotatoState } from '@/game/potato/engine';

import { assignGameSkins, skinsFromIds } from './gameSkins';
import { HostGame } from './hostGame';
import { readSnapshot, type DeckInfo } from './snapshot';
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

export interface TakeOverOptions {
  /** Pytania z zestawu o nazwie z pokoju (ta sama kolejność, co u poprzedniego prowadzącego). */
  questions: Question[];
  difficulty: Difficulty;
  catalog: SkinCatalog;
}

export interface BeginHostOptions {
  humans: readonly MultiplayerHuman[];
  /** Poziom z pokoju (wybiera prowadzący w poczekalni). */
  difficulty?: Difficulty;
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
/** Kolejność talii jako numery w zestawie. Pytanie spoza zestawu zostaje pominięte (wtedy przejęcie się nie uda). */
function deckInfo(deck: readonly Question[], questions: readonly Question[]): DeckInfo {
  const index = new Map(questions.map((question, i) => [question, i] as const));
  const order = deck.map((question) => index.get(question) ?? -1);
  if (order.some((i) => i < 0)) log.error('Talia ma pytania spoza zestawu', { questions: questions.length });
  return { order: order.every((i) => i >= 0) ? order : [], questionCount: questions.length };
}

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
  beginHost({
    humans,
    difficulty = MULTIPLAYER_DIFFICULTY,
    questions,
    catalog,
    availableSkinIds,
    skinPreferences,
    seed = Date.now(),
  }: BeginHostOptions): HostGame {
    if (this.host) return this.host;
    const rng = createRng(seed);
    const game = createPotatoMultiplayerGame({ humans, questions, rng, availableSkinIds });
    const skins = assignGameSkins(game.players, catalog, skinPreferences);
    const controller = new PotatoController({ game, difficulty, rng, humanEnd: 'all' });
    log.info('Nowa gra w pokoju', { seed, humans: humans.length, seats: game.players.length, difficulty });
    this.host = new HostGame(
      controller,
      skins,
      (snapshot) => this.transport.sendGameState(snapshot),
      this.clock,
      deckInfo(game.deck, questions),
    );
    return this.host;
  }

  /** Czy jest skąd wznowić grę: ten telefon był gościem i ma ostatnią migawkę. */
  canResume(): boolean {
    return this.remote?.getSnapshot() != null;
  }

  /**
   * Przejęcie prowadzenia po wyjściu poprzedniego hosta: gra rusza od ostatniej migawki, na tym telefonie.
   * Bieżące pytanie zaczyna się od nowa (odpowiedź z poprzedniej tury przepada). Zwraca `null`, gdy
   * pytania nie pasują do migawki (inna liczba pytań) – wtedy gra się kończy.
   */
  takeOver({ questions, difficulty, catalog }: TakeOverOptions): HostGame | null {
    if (this.host) return this.host;
    const last = this.remote?.getSnapshot();
    if (!last || !last.deck) return null;
    if (last.deck.questionCount !== questions.length) {
      log.warn('Przejęcie: liczba pytań nie zgadza się z migawką', { expected: last.deck.questionCount, got: questions.length });
      return null;
    }
    const deck = last.deck.order.map((index) => questions[index]);
    const game: PotatoState = { ...(last.view.game as PotatoState), deck };
    const rng = createRng(Date.now());
    const controller = new PotatoController({ game, difficulty, rng, humanEnd: 'all' });
    const skins = skinsFromIds(last.skinIds, catalog);
    this.host = new HostGame(
      controller,
      skins,
      (snapshot) => this.transport.sendGameState(snapshot),
      this.clock,
      last.deck,
    );
    this.remote = null;
    this.host.publish();
    log.info('Przejęcie gry: prowadzę od migawki', { phase: game.phase, questions: deck.length });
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
    // Podczas powrotu po zerwaniu (`reconnecting`) gra musi zostać: stół i zegary czekają na gracza.
    const live =
      (state.status === 'in-room' || state.status === 'reconnecting') && state.room.started;
    if (!live) this.dispose();
  }
}

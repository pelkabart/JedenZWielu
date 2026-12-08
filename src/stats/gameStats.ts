import type { TextStorage } from '@/categories/QuestionSetStore';
import type { Difficulty } from '@/game/types';
import { createLogger } from '@/lib/log';

const log = createLogger('statystyki');

/** Najwyżej tyle ostatnich gier trzymamy na telefonie. */
export const MAX_GAME_RECORDS = 200;

export type GameMode = 'solo' | 'multiplayer';

/** Podsumowanie jednej gry. Pytań ani odpowiedzi nie zapisujemy. */
export interface GameRecord {
  gameId: string;
  playedAt: string;
  mode: GameMode;
  category: string;
  difficulty: Difficulty;
  place: number;
  players: number;
  points: number;
}

export type NewGameRecord = Omit<GameRecord, 'gameId' | 'playedAt'>;

export interface StatsSummary {
  games: number;
  wins: number;
  bestPoints: number;
  averagePlace: number | null;
}

const MODES: readonly GameMode[] = ['solo', 'multiplayer'];
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'expert'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Sprawdza jeden wpis z pliku. Zły wpis odrzucamy, reszta zostaje. */
function parseRecord(value: unknown): GameRecord | null {
  if (!isRecord(value)) return null;
  const { gameId, playedAt, mode, category, difficulty, place, players, points } = value;
  const valid =
    typeof gameId === 'string' &&
    typeof playedAt === 'string' &&
    MODES.includes(mode as GameMode) &&
    typeof category === 'string' &&
    DIFFICULTIES.includes(difficulty as Difficulty) &&
    Number.isInteger(place) && (place as number) >= 1 &&
    Number.isInteger(players) && (players as number) >= 1 &&
    Number.isInteger(points) && (points as number) >= 0;
  if (!valid) return null;
  return {
    gameId: gameId as string,
    playedAt: playedAt as string,
    mode: mode as GameMode,
    category: category as string,
    difficulty: difficulty as Difficulty,
    place: place as number,
    players: players as number,
    points: points as number,
  };
}

/** Plik JSON → lista wpisów. Uszkodzony plik to pusta lista (błąd idzie do logów). */
export function parseRecords(text: string | null): GameRecord[] {
  if (text === null) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    log.warn('Uszkodzony zapis statystyk, zaczynam od pustej listy');
    return [];
  }
  if (!Array.isArray(data)) {
    log.warn('Zapis statystyk ma zły kształt, zaczynam od pustej listy');
    return [];
  }
  const records = data.map(parseRecord).filter((record): record is GameRecord => record !== null);
  if (records.length !== data.length) log.warn('Pominięto złe wpisy statystyk', { dropped: data.length - records.length });
  return records.slice(-MAX_GAME_RECORDS);
}

/** Liczy podsumowanie ze wszystkich zapisanych gier. */
export function summarize(records: readonly GameRecord[]): StatsSummary {
  if (records.length === 0) return { games: 0, wins: 0, bestPoints: 0, averagePlace: null };
  const wins = records.filter((record) => record.place === 1).length;
  const bestPoints = Math.max(...records.map((record) => record.points));
  const averagePlace = records.reduce((sum, record) => sum + record.place, 0) / records.length;
  return { games: records.length, wins, bestPoints, averagePlace: Math.round(averagePlace * 10) / 10 };
}

/**
 * Lokalne statystyki gracza. Zapis jednorazowy dla danego `gameId`, najwyżej `MAX_GAME_RECORDS` wpisów.
 * Pliku nie czytamy w trakcie gry: `load()` idzie przy pierwszym dostępie.
 */
export class GameStatsStore {
  private records: GameRecord[] = [];
  private loading: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: TextStorage,
    private readonly now: () => Date = () => new Date(),
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  load(): Promise<void> {
    this.loading ??= this.storage
      .read()
      .then((text) => {
        this.records = parseRecords(text);
        this.emit();
      })
      .catch((e) => {
        log.warn('Nie udało się wczytać statystyk', { error: e instanceof Error ? e.message : 'unknown' });
      });
    return this.loading;
  }

  getRecords(): readonly GameRecord[] {
    return this.records;
  }

  /** `true`, gdy wpis został dodany. Ten sam `gameId` drugi raz nic nie robi. */
  async record(gameId: string, entry: NewGameRecord): Promise<boolean> {
    await this.load();
    if (this.records.some((record) => record.gameId === gameId)) return false;
    const next = [...this.records, { ...entry, gameId, playedAt: this.now().toISOString() }].slice(-MAX_GAME_RECORDS);
    this.records = next;
    this.emit();
    try {
      await this.storage.write(JSON.stringify(next));
    } catch (e) {
      log.warn('Nie udało się zapisać statystyk', { error: e instanceof Error ? e.message : 'unknown' });
    }
    log.info('Zapisano wynik gry', { mode: entry.mode, place: entry.place, players: entry.players, records: next.length });
    return true;
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

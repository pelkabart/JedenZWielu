import { MemoryStorage } from '@/categories/testing/fakes';
import { createPotatoGame, reducePotato } from '@/game/potato/engine';
import type { Question } from '@/game/types';
import { resetLog } from '@/lib/log';
import { finishedResult } from '@/stats/gameRecord';

import { GameStatsStore, MAX_GAME_RECORDS, parseRecords, summarize, type GameRecord, type NewGameRecord } from '../gameStats';

const ENTRY: NewGameRecord = { mode: 'solo', category: 'Historia', difficulty: 'normal', place: 2, players: 5, points: 17 };

const DECK: Question[] = Array.from({ length: 6 }, (_, i) => ({
  id: `q${i}`,
  category: 'Historia',
  question: `pytanie ${i}`,
  answers: [`odp${i}`],
  answerType: 'nazwa',
  difficulty: 1,
}));

beforeEach(() => resetLog());

function recordOf(gameId: string, overrides: Partial<GameRecord> = {}): GameRecord {
  return { ...ENTRY, gameId, playedAt: '2026-01-01T00:00:00.000Z', ...overrides };
}

describe('GameStatsStore: zapis', () => {
  it('ten sam wynik dwa razy nie dubluje wpisu', async () => {
    const store = new GameStatsStore(new MemoryStorage());
    expect(await store.record('g1', ENTRY)).toBe(true);
    expect(await store.record('g1', ENTRY)).toBe(false);
    expect(store.getRecords()).toHaveLength(1);
  });

  it('zapisuje wpis do pliku z czasem i identyfikatorem gry', async () => {
    const storage = new MemoryStorage();
    const store = new GameStatsStore(storage, () => new Date('2026-05-01T10:00:00.000Z'));
    await store.record('g1', ENTRY);
    const saved = JSON.parse(storage.text ?? '[]') as GameRecord[];
    expect(saved).toEqual([{ ...ENTRY, gameId: 'g1', playedAt: '2026-05-01T10:00:00.000Z' }]);
  });

  it('najwyżej MAX_GAME_RECORDS wpisów: najstarsze odpadają', async () => {
    const store = new GameStatsStore(new MemoryStorage());
    for (let i = 0; i < MAX_GAME_RECORDS + 3; i++) await store.record(`g${i}`, ENTRY);
    const records = store.getRecords();
    expect(records).toHaveLength(MAX_GAME_RECORDS);
    expect(records[0].gameId).toBe('g3');
  });

  it('błąd zapisu nie psuje listy w pamięci', async () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const store = new GameStatsStore(storage);
    await expect(store.record('g1', ENTRY)).resolves.toBe(true);
    expect(store.getRecords()).toHaveLength(1);
  });

  it('powiadamia słuchaczy po zmianie', async () => {
    const store = new GameStatsStore(new MemoryStorage());
    let calls = 0;
    store.subscribe(() => calls++);
    await store.record('g1', ENTRY);
    expect(calls).toBeGreaterThan(0);
  });
});

describe('GameStatsStore: odczyt', () => {
  it('uszkodzony zapis: start z pustą listą', async () => {
    const store = new GameStatsStore(new MemoryStorage('{to nie json'));
    await store.load();
    expect(store.getRecords()).toEqual([]);
  });

  it('zły kształt pliku (nie lista): start z pustą listą', () => {
    expect(parseRecords('{"a":1}')).toEqual([]);
  });

  it('zły wpis jest pomijany, dobre zostają', () => {
    const good = recordOf('g1');
    const bad = { gameId: 'g2', place: 0 };
    expect(parseRecords(JSON.stringify([good, bad]))).toEqual([good]);
  });

  it('brak pliku to pusta lista', async () => {
    const store = new GameStatsStore(new MemoryStorage(null));
    await store.load();
    expect(store.getRecords()).toEqual([]);
  });

  it('po wczytaniu nowy zapis dopisuje się do istniejących', async () => {
    const storage = new MemoryStorage(JSON.stringify([recordOf('old')]));
    const store = new GameStatsStore(storage);
    await store.record('new', ENTRY);
    expect(store.getRecords().map((r) => r.gameId)).toEqual(['old', 'new']);
  });
});

describe('podsumowanie', () => {
  it('bez gier: zera i brak średniego miejsca', () => {
    expect(summarize([])).toEqual({ games: 0, wins: 0, bestPoints: 0, averagePlace: null });
  });

  it('liczy wygrane, najlepszy wynik i średnie miejsce', () => {
    const records = [recordOf('a', { place: 1, points: 30 }), recordOf('b', { place: 3, points: 10 })];
    expect(summarize(records)).toEqual({ games: 2, wins: 1, bestPoints: 30, averagePlace: 2 });
  });
});

describe('wynik z migawki końcowej', () => {
  const players = [
    { id: 'p1', name: 'Ala', isHuman: true },
    { id: 'b1', name: 'Bot', isHuman: false, botId: 'krysia' },
    { id: 'b2', name: 'Bot 2', isHuman: false, botId: 'marek' },
  ];

  it('w trakcie gry wyniku nie ma', () => {
    const game = reducePotato(createPotatoGame({ players, deck: DECK }), { type: 'start', holderId: 'p1' });
    expect(finishedResult(game, 'p1')).toBeNull();
  });

  it('po końcu miejsce bierze się z rankingu, punkty gracza z gry', () => {
    const game = reducePotato(createPotatoGame({ players, deck: DECK }), { type: 'start', holderId: 'p1' });
    const finished = { ...game, phase: 'finished' as const, ranking: ['b1', 'p1', 'b2'], players: game.players.map((p) => (p.id === 'p1' ? { ...p, points: 12 } : p)) };
    expect(finishedResult(finished, 'p1')).toEqual({ place: 2, points: 12, players: 3 });
  });

  it('gracz nie przy stole: brak wyniku', () => {
    const game = reducePotato(createPotatoGame({ players, deck: DECK }), { type: 'start', holderId: 'p1' });
    const finished = { ...game, phase: 'finished' as const, ranking: ['b1', 'p1', 'b2'] };
    expect(finishedResult(finished, 'ktoś')).toBeNull();
  });
});

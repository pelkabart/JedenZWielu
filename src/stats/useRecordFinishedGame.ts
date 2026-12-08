import { useEffect, useState } from 'react';

import type { PotatoState } from '@/game/potato/engine';
import type { Difficulty } from '@/game/types';

import { finishedResult } from './gameRecord';
import type { GameMode } from './gameStats';
import { gameStatsStore } from './store';

interface Options {
  game: PotatoState;
  /** Gracz, którego wynik zapisujemy (człowiek przy tym telefonie). */
  meId: string;
  mode: GameMode;
  categoryName: string | null;
  difficulty: Difficulty;
}

/**
 * Zapisuje wynik lokalnego gracza, gdy gra się skończy. Jeden identyfikator na cały czas życia planszy,
 * więc nawet podwójne wywołanie efektu nie dubluje wpisu (sklep sam odrzuca powtórkę).
 */
export function useRecordFinishedGame({ game, meId, mode, categoryName, difficulty }: Options) {
  const [gameId] = useState(() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  useEffect(() => {
    const result = finishedResult(game, meId);
    if (!result) return;
    void gameStatsStore.record(gameId, { mode, category: categoryName ?? '', difficulty, ...result });
  }, [game, meId, mode, categoryName, difficulty, gameId]);
}

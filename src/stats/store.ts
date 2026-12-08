import { fileStorage } from '@/categories/device/fileStorage';

import { GameStatsStore } from './gameStats';

/** Statystyki tego telefonu (plik w katalogu dokumentów aplikacji). */
export const gameStatsStore = new GameStatsStore(fileStorage('game-stats.json'));

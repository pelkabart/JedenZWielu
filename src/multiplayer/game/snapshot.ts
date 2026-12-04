import type { PotatoView } from '@/game/potato/controller/PotatoController';
import type { GameSnapshot } from '@/multiplayer/protocol';

import type { SkinIds } from './gameSkins';

/** Migawka po odczytaniu u klienta. `sentAt` to zegar hosta w chwili wysłania. */
export interface ReadSnapshot {
  view: PotatoView;
  skinIds: SkinIds;
  sentAt: number;
}

/**
 * Migawka dla pozostałych: widok stołu bez talii. Talia to setki pytań, których klient nie potrzebuje,
 * a w całości przekroczyłaby limit wiadomości serwera. Bieżące pytanie i opcje ABCD już są w widoku.
 */
export function buildSnapshot(view: PotatoView, skinIds: SkinIds, sentAt: number): GameSnapshot {
  return { sentAt, skinIds, view: { ...view, game: { ...view.game, deck: [] } } };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Sprawdza kształt migawki od hosta. Serwer przekazuje ją bez zaglądania, więc tu odrzucamy to,
 * co psuje ekran (brak stołu, zła faza, brak czasu). `null` = nie używać.
 */
export function readSnapshot(raw: GameSnapshot): ReadSnapshot | null {
  const { sentAt, skinIds, view } = raw;
  if (typeof sentAt !== 'number' || !isRecord(skinIds) || !isRecord(view)) return null;
  const game = view.game;
  if (!isRecord(game) || !Array.isArray(game.players) || typeof game.phase !== 'string') return null;
  return { view: view as unknown as PotatoView, skinIds: skinIds as SkinIds, sentAt };
}

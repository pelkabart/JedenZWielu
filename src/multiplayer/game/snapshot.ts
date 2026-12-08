import type { PotatoView } from '@/game/potato/controller/PotatoController';
import type { GameSnapshot } from '@/multiplayer/protocol';

import type { SkinIds } from './gameSkins';

/**
 * Kolejność talii jako numery pytań w zestawie kategorii. Id pytań z własnych zestawów są różne na każdym
 * telefonie, więc przy przejęciu gry pytania odtwarza się po numerze, a nie po id.
 */
export interface DeckInfo {
  order: number[];
  questionCount: number;
}

/** Migawka po odczytaniu u klienta. `sentAt` to zegar hosta w chwili wysłania. */
export interface ReadSnapshot {
  view: PotatoView;
  skinIds: SkinIds;
  sentAt: number;
  /** `null` = migawka od starszego hosta bez talii (przejęcie niemożliwe). */
  deck: DeckInfo | null;
}

/** Najdłuższa talia, którą przyjmujemy (zestaw kategorii nie ma tylu pytań). */
export const MAX_DECK_LENGTH = 5000;

/**
 * Migawka dla pozostałych: widok stołu bez talii. Talia to setki pytań, których klient nie potrzebuje,
 * a w całości przekroczyłaby limit wiadomości serwera. Zamiast niej idzie kolejność numerów (`deckOrder`).
 */
export function buildSnapshot(
  view: PotatoView,
  skinIds: SkinIds,
  sentAt: number,
  deck: DeckInfo = { order: [], questionCount: 0 },
): GameSnapshot {
  return {
    sentAt,
    skinIds,
    deckOrder: deck.order,
    questionCount: deck.questionCount,
    view: { ...view, game: { ...view.game, deck: [] } },
  };
}

function readDeck(raw: Record<string, unknown>): DeckInfo | null {
  const { deckOrder, questionCount } = raw;
  if (!Array.isArray(deckOrder) || typeof questionCount !== 'number') return null;
  if (deckOrder.length > MAX_DECK_LENGTH) return null;
  const numbers = deckOrder.every((n) => Number.isInteger(n) && n >= 0 && n < questionCount);
  return numbers ? { order: deckOrder as number[], questionCount } : null;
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
  return { view: view as unknown as PotatoView, skinIds: skinIds as SkinIds, sentAt, deck: readDeck(raw) };
}

/**
 * Wiadomości WebSocket między aplikacją a serwerem.
 * KOPIA TYPÓW z `server/src/protocol.ts` (serwer jest poza `tsc` aplikacji). Zmieniaj obie naraz.
 */

/** Miejsca w pokoju – tak jak `MAX_PLAYERS` w `server/src/rooms.ts`. */
export const MAX_PLAYERS = 5;
/** Najmniej graczy do startu gry – tak jak `MIN_PLAYERS_TO_START` w `server/src/rooms.ts`. */
export const MIN_PLAYERS_TO_START = 2;

/** Poziom trudności w pokoju – tak jak `RoomDifficulty` w `server/src/protocol.ts`. */
export type RoomDifficulty = 'easy' | 'normal' | 'expert';

export interface PlayerView {
  id: string;
  nick: string;
  host: boolean;
  /** Wybrana postać (id skórki) albo `null`. Starszy serwer może jej nie wysłać: wtedy `undefined`. */
  skinId?: string | null;
  /** `false` = połączenie zerwane w grze, miejsce czeka na powrót. Starszy serwer: `undefined` (traktujemy jak połączony). */
  connected?: boolean;
}

export interface RoomView {
  code: string;
  started: boolean;
  players: PlayerView[];
  /** Kategoria wybrana przez prowadzącego (`null` = jeszcze nie). Starszy serwer może jej nie wysłać. */
  category?: string | null;
  /** Poziom z pokoju. Starszy serwer go nie wysyła: wtedy `normal`. */
  difficulty?: RoomDifficulty;
}

/** Akcja gracza w grze; host sprawdza, czy nadawca może ją wykonać. */
export type GameAction =
  | { kind: 'answer'; text: string }
  | { kind: 'pick'; targetId: string }
  | { kind: 'blindPass'; targetId: string }
  | { kind: 'accept' }
  /** Gość wrócił po zerwaniu: host wysyła świeżą migawkę z numerami pytań. */
  | { kind: 'sync' };

/** Migawka stołu od hosta. Serwer jej nie czyta. */
export type GameSnapshot = Record<string, unknown>;

export type GameEndReason = 'host-ended' | 'host-left';

export type ClientMessage =
  | { type: 'ping'; id: string | number }
  | { type: 'create'; nick: string }
  | { type: 'join'; code: string; nick: string }
  | { type: 'leave' }
  | { type: 'set-skin'; skinId: string | null }
  | { type: 'set-category'; name: string }
  | { type: 'set-difficulty'; difficulty: RoomDifficulty }
  | { type: 'resume'; code: string; token: string }
  | { type: 'start' }
  | { type: 'end' }
  | { type: 'game-action'; action: GameAction }
  | { type: 'game-state'; snapshot: GameSnapshot };

export type ServerMessage =
  | { type: 'hello'; version: string }
  | { type: 'pong'; id: string | number; serverTime: number }
  /** `token` (sekret do wznowienia) przychodzi tylko w wiadomości do jego właściciela. */
  | { type: 'room'; room: RoomView; youId: string; token?: string }
  | { type: 'left' }
  /** Tylko do hosta: akcja gracza `from`. */
  | { type: 'game-action'; from: string; action: GameAction }
  | { type: 'game-state'; snapshot: GameSnapshot }
  | { type: 'game-ended'; reason: GameEndReason }
  /** `reason` to np. `room-not-found`; nieznane powody też przepuszczamy (starszy klient, nowszy serwer). */
  | { type: 'error'; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isPlayer(value: unknown): value is PlayerView {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.nick === 'string' &&
    typeof value.host === 'boolean' &&
    (value.skinId === undefined || value.skinId === null || typeof value.skinId === 'string') &&
    (value.connected === undefined || typeof value.connected === 'boolean')
  );
}

function isRoom(value: unknown): value is RoomView {
  return (
    isRecord(value) &&
    typeof value.code === 'string' &&
    typeof value.started === 'boolean' &&
    Array.isArray(value.players) &&
    value.players.every(isPlayer)
  );
}

/** Sprawdza akcję gry (od gracza przez serwer do hosta). `null` = zły kształt. */
export function parseGameAction(value: unknown): GameAction | null {
  if (!isRecord(value)) return null;
  switch (value.kind) {
    case 'answer':
      return typeof value.text === 'string' ? { kind: 'answer', text: value.text } : null;
    case 'pick':
    case 'blindPass':
      return typeof value.targetId === 'string' ? { kind: value.kind, targetId: value.targetId } : null;
    case 'accept':
      return { kind: 'accept' };
    case 'sync':
      return { kind: 'sync' };
    default:
      return null;
  }
}

/** Sprawdza wiadomość od serwera. `null` = nie do użycia (zły JSON, nieznany typ, zły kształt). Nigdy nie rzuca. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== 'string') return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  switch (data.type) {
    case 'hello':
      return typeof data.version === 'string' ? { type: 'hello', version: data.version } : null;
    case 'pong':
      return (typeof data.id === 'string' || typeof data.id === 'number') && typeof data.serverTime === 'number'
        ? { type: 'pong', id: data.id, serverTime: data.serverTime }
        : null;
    case 'room': {
      if (!isRoom(data.room) || typeof data.youId !== 'string') return null;
      const token = typeof data.token === 'string' ? data.token : undefined;
      return { type: 'room', room: data.room, youId: data.youId, token };
    }
    case 'left':
      return { type: 'left' };
    case 'game-action': {
      const action = parseGameAction(data.action);
      return typeof data.from === 'string' && action ? { type: 'game-action', from: data.from, action } : null;
    }
    case 'game-state':
      return isRecord(data.snapshot) ? { type: 'game-state', snapshot: data.snapshot } : null;
    case 'game-ended':
      return data.reason === 'host-ended' || data.reason === 'host-left' ? { type: 'game-ended', reason: data.reason } : null;
    case 'error':
      return typeof data.reason === 'string' ? { type: 'error', reason: data.reason } : null;
    default:
      return null;
  }
}

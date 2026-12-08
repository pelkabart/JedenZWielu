/**
 * Wiadomości WebSocket między aplikacją a serwerem (JSON, jedna wiadomość = jeden obiekt z `type`).
 * KOPIA TYPÓW jest w aplikacji: `src/multiplayer/protocol.ts`. Zmieniaj obie naraz.
 */

/** Poziom trudności w pokoju (tak jak `Difficulty` w grze). */
export type RoomDifficulty = 'easy' | 'normal' | 'expert';

export interface PlayerView {
  id: string;
  nick: string;
  host: boolean;
  /** Wybrana postać (id skórki) albo `null`, gdy gracz nie wybrał. Host bierze ją przy starcie gry. */
  skinId: string | null;
  /** `false` = połączenie zerwane w trakcie gry, miejsce czeka na powrót. */
  connected: boolean;
}

export interface RoomView {
  code: string;
  /** Gra trwa: nowi nie wchodzą, a host wysyła migawki stołu. */
  started: boolean;
  players: PlayerView[];
  /** Nazwa kategorii wybranej przez prowadzącego, `null` dopóki nie wybrał. */
  category: string | null;
  /** Poziom wybrany przez prowadzącego (domyślnie `normal`). */
  difficulty: RoomDifficulty;
}

/** Akcja gracza w grze. Serwer nie ją rozumie, tylko przekazuje hostowi (który sprawdza, czyja jest tura). */
export type GameAction =
  | { kind: 'answer'; text: string }
  | { kind: 'pick'; targetId: string }
  | { kind: 'blindPass'; targetId: string }
  | { kind: 'accept' }
  /** Gość wrócił po zerwaniu: host wysyła świeżą migawkę (z numerami pytań) do wszystkich. */
  | { kind: 'sync' };

/** Migawka stołu od hosta. Serwer nie zagląda do środka, tylko rozsyła. */
export type GameSnapshot = Record<string, unknown>;

export type ErrorReason =
  | 'invalid-json'
  | 'not-an-object'
  | 'unknown-type'
  | 'missing-id'
  | 'missing-field'
  | 'nick-invalid'
  | 'nick-taken'
  | 'room-not-found'
  | 'room-full'
  | 'room-started'
  | 'room-too-small'
  | 'already-in-room'
  | 'already-started'
  | 'not-in-room'
  | 'not-started'
  | 'not-host'
  | 'too-many-rooms'
  | 'resume-failed'
  | 'internal';

export type GameEndReason = 'host-ended' | 'host-left';

export type ClientMessage =
  | { type: 'ping'; id: string | number }
  | { type: 'create'; nick: string }
  | { type: 'join'; code: string; nick: string }
  | { type: 'leave' }
  /** Postać gracza w pokoju (`null` = bez wyboru). Działa też w trakcie gry, ale host bierze ją tylko przy starcie. */
  | { type: 'set-skin'; skinId: string | null }
  /** Tylko host, tylko w poczekalni: nazwa kategorii, którą zobaczą goście. */
  | { type: 'set-category'; name: string }
  /** Tylko host, tylko w poczekalni: poziom trudności dla całego pokoju. */
  | { type: 'set-difficulty'; difficulty: RoomDifficulty }
  /** Powrót do pokoju po zerwaniu połączenia w trakcie gry (sekret dostał tylko ten gracz). */
  | { type: 'resume'; code: string; token: string }
  /** Tylko host: start gry (od teraz pokój jest zamknięty). */
  | { type: 'start' }
  /** Tylko host: koniec gry, pokój wraca do poczekalni. */
  | { type: 'end' }
  | { type: 'game-action'; action: GameAction }
  /** Tylko host: migawka stołu do rozesłania. */
  | { type: 'game-state'; snapshot: GameSnapshot };

export type ServerMessage =
  | { type: 'hello'; version: string }
  | { type: 'pong'; id: string | number; serverTime: number }
  /**
   * Stan pokoju: po create/join do pytającego oraz do wszystkich w pokoju po każdej zmianie.
   * `token` (sekret do `resume`) przychodzi tylko w wiadomości do jego właściciela.
   */
  | { type: 'room'; room: RoomView; youId: string; token?: string }
  /** Potwierdzenie `leave`: gracz nie jest już w żadnym pokoju. */
  | { type: 'left' }
  /** Do hosta: akcja gracza `from` (id ustawia serwer, nie klient). */
  | { type: 'game-action'; from: string; action: GameAction }
  /** Do wszystkich w pokoju: migawka od hosta. */
  | { type: 'game-state'; snapshot: GameSnapshot }
  /** Do pozostałych: gra się skończyła (host zakończył albo wyszedł). */
  | { type: 'game-ended'; reason: GameEndReason }
  | { type: 'error'; reason: ErrorReason };

/** Teksty z sieci są obcinane, zanim trafią dalej – walidacja i tak odrzuci za długie. */
const MAX_FIELD_LENGTH = 64;

const DIFFICULTY_VALUES: readonly RoomDifficulty[] = ['easy', 'normal', 'expert'];

const text = (value: unknown): string | null =>
  typeof value === 'string' ? value.slice(0, MAX_FIELD_LENGTH) : null;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseGameAction(value: unknown): GameAction | null {
  if (!isPlainObject(value)) return null;
  switch (value.kind) {
    case 'answer': {
      const answer = text(value.text);
      return answer === null ? null : { kind: 'answer', text: answer };
    }
    case 'pick':
    case 'blindPass': {
      const targetId = text(value.targetId);
      return targetId === null ? null : { kind: value.kind, targetId };
    }
    case 'accept':
      return { kind: 'accept' };
    case 'sync':
      return { kind: 'sync' };
    default:
      return null;
  }
}

/** Sprawdza wiadomość od klienta. Zwraca opis błędu zamiast rzucać – zła wiadomość nie może wywrócić serwera. */
export function parseClientMessage(raw: string): ClientMessage | { error: ErrorReason } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: 'invalid-json' };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { error: 'not-an-object' };
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case 'ping': {
      const id = message.id;
      if (typeof id !== 'string' && typeof id !== 'number') return { error: 'missing-id' };
      return { type: 'ping', id };
    }
    case 'create': {
      const nick = text(message.nick);
      if (nick === null) return { error: 'missing-field' };
      return { type: 'create', nick };
    }
    case 'join': {
      const nick = text(message.nick);
      const code = text(message.code);
      if (nick === null || code === null) return { error: 'missing-field' };
      return { type: 'join', code, nick };
    }
    case 'leave':
      return { type: 'leave' };
    case 'set-category': {
      const name = text(message.name);
      return name === null ? { error: 'missing-field' } : { type: 'set-category', name };
    }
    case 'set-difficulty': {
      const difficulty = DIFFICULTY_VALUES.find((value) => value === message.difficulty);
      return difficulty === undefined ? { error: 'missing-field' } : { type: 'set-difficulty', difficulty };
    }
    case 'resume': {
      const code = text(message.code);
      const token = text(message.token);
      if (code === null || token === null) return { error: 'missing-field' };
      return { type: 'resume', code, token };
    }
    case 'set-skin': {
      if (message.skinId === null) return { type: 'set-skin', skinId: null };
      const skinId = text(message.skinId);
      return skinId === null ? { error: 'missing-field' } : { type: 'set-skin', skinId };
    }
    case 'start':
      return { type: 'start' };
    case 'end':
      return { type: 'end' };
    case 'game-action': {
      const action = parseGameAction(message.action);
      if (!action) return { error: 'missing-field' };
      return { type: 'game-action', action };
    }
    case 'game-state': {
      if (!isPlainObject(message.snapshot)) return { error: 'missing-field' };
      return { type: 'game-state', snapshot: message.snapshot };
    }
    default:
      return { error: 'unknown-type' };
  }
}

import { randomBytes } from 'node:crypto';

import type { ErrorReason, RoomDifficulty, RoomView } from './protocol';

/** Tyle miejsc co w trybie jednoosobowym (człowiek + 4 boty), żeby potem podpiąć ten sam ekran gry. */
export const MAX_PLAYERS = 5;
/** Najmniej graczy, żeby wystartować grę (reszta stołu to boty). */
export const MIN_PLAYERS_TO_START = 2;
export const CODE_LENGTH = 5;
/** Bez 0/O i 1/I – kod przepisuje się z ekranu kolegi. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Kontener ma 0,5 GiB pamięci; 200 pokoi po 5 graczy to i tak dużo jak na projekt. */
export const MAX_ROOMS = 200;
export const NICK_MIN = 2;
export const NICK_MAX = 16;
/** Po tylu trafieniach w zajęte kody poddajemy się zamiast kręcić się w pętli. */
const MAX_CODE_ATTEMPTS = 50;
/** Poziom, gdy host nic nie wybrał. */
export const DEFAULT_DIFFICULTY: RoomDifficulty = 'normal';
export const DIFFICULTIES: readonly RoomDifficulty[] = ['easy', 'normal', 'expert'];

/** Przycina i skleja spacje. Zwraca `null`, gdy nick po tym ma złą długość. KOPIA: `src/multiplayer/nick.ts`. */
export function normalizeNick(raw: string): string | null {
  const nick = raw.trim().replace(/\s+/g, ' ');
  return nick.length >= NICK_MIN && nick.length <= NICK_MAX ? nick : null;
}

/** Wielkie litery, bez spacji. KOPIA: `src/multiplayer/roomCode.ts`. */
export function normalizeCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

interface Member {
  id: string;
  nick: string;
  skinId: string | null;
  /** Sekret do wznowienia po zerwaniu połączenia. Wysyłany tylko temu graczowi. */
  token: string;
  /** `false` = połączenie zerwane, miejsce czeka na powrót (tylko w trakcie gry). */
  connected: boolean;
}

interface Room {
  code: string;
  /** Nazwa kategorii od prowadzącego (do wyświetlenia gościom). */
  category: string | null;
  difficulty: RoomDifficulty;
  /** Kolejność dołączenia; pierwszy jest hostem, więc po jego wyjściu koronę dostaje najdłużej obecny. */
  members: Member[];
  /** Gra trwa: pokój jest zamknięty dla nowych graczy, a host rozsyła migawki. */
  started: boolean;
}

export type Joined = { ok: true; code: string; playerId: string; token: string } | { ok: false; reason: ErrorReason };
export type Result = { ok: true; code: string } | { ok: false; reason: ErrorReason };

export interface LeaveResult {
  code: string;
  removed: boolean;
  /** Wyszedł host w trakcie gry: prowadzenie przechodzi na następnego, gra trwa. */
  hostChanged: boolean;
}

export interface RoomRegistryOptions {
  /** Liczba z [0, 1); w testach podstawiamy przewidywalną. */
  random?: () => number;
  maxRooms?: number;
  /** Sekret gracza; w testach przewidywalny. */
  token?: () => string;
}

/** Pokoje w pamięci procesu. Bez socketów i logów – `app.ts` łączy to z połączeniami. */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  /** playerId → kod pokoju. */
  private readonly playerRoom = new Map<string, string>();
  private nextPlayerId = 1;
  private readonly random: () => number;
  private readonly maxRooms: number;
  private readonly token: () => string;

  constructor({ random = Math.random, maxRooms = MAX_ROOMS, token = () => randomBytes(16).toString('hex') }: RoomRegistryOptions = {}) {
    this.random = random;
    this.maxRooms = maxRooms;
    this.token = token;
  }

  create(rawNick: string): Joined {
    const nick = normalizeNick(rawNick);
    if (!nick) return { ok: false, reason: 'nick-invalid' };
    if (this.rooms.size >= this.maxRooms) return { ok: false, reason: 'too-many-rooms' };
    const code = this.freeCode();
    if (!code) return { ok: false, reason: 'internal' };
    const id = this.newPlayerId();
    const token = this.token();
    this.rooms.set(code, {
      code,
      category: null,
      difficulty: DEFAULT_DIFFICULTY,
      members: [{ id, nick, skinId: null, token, connected: true }],
      started: false,
    });
    this.playerRoom.set(id, code);
    return { ok: true, code, playerId: id, token };
  }

  join(rawCode: string, rawNick: string): Joined {
    const nick = normalizeNick(rawNick);
    if (!nick) return { ok: false, reason: 'nick-invalid' };
    const room = this.rooms.get(normalizeCode(rawCode));
    if (!room) return { ok: false, reason: 'room-not-found' };
    if (room.started) return { ok: false, reason: 'room-started' };
    if (room.members.length >= MAX_PLAYERS) return { ok: false, reason: 'room-full' };
    const lower = nick.toLocaleLowerCase('pl');
    if (room.members.some((m) => m.nick.toLocaleLowerCase('pl') === lower)) return { ok: false, reason: 'nick-taken' };
    const id = this.newPlayerId();
    const token = this.token();
    room.members.push({ id, nick, skinId: null, token, connected: true });
    this.playerRoom.set(id, room.code);
    return { ok: true, code: room.code, playerId: id, token };
  }

  /**
   * Zerwane połączenie: w trakcie gry miejsce zostaje do powrotu (`reattach`). Poza grą nic nie zostaje.
   * Zwraca kod pokoju, gdy miejsce zostaje, albo `null`.
   */
  detach(playerId: string): string | null {
    const room = this.roomOf(playerId);
    const member = room?.members.find((m) => m.id === playerId);
    if (!room || !member || !room.started) return null;
    member.connected = false;
    return room.code;
  }

  /** Powrót gracza po zerwaniu: sprawdza kod pokoju i sekret. */
  reattach(rawCode: string, token: string): { ok: true; code: string; playerId: string } | { ok: false; reason: ErrorReason } {
    const room = this.rooms.get(normalizeCode(rawCode));
    const member = room?.members.find((m) => m.token === token);
    if (!room || !member) return { ok: false, reason: 'resume-failed' };
    member.connected = true;
    this.playerRoom.set(member.id, room.code);
    return { ok: true, code: room.code, playerId: member.id };
  }

  /** Usuwa gracza. W trakcie gry, gdy wyjdzie host, prowadzenie przechodzi na następnego (gra trwa). */
  leave(playerId: string): LeaveResult | null {
    const code = this.playerRoom.get(playerId);
    if (!code) return null;
    this.playerRoom.delete(playerId);
    const room = this.rooms.get(code);
    if (!room) return { code, removed: true, hostChanged: false };
    const wasHost = room.members[0]?.id === playerId;
    room.members = room.members.filter((m) => m.id !== playerId);
    if (room.members.length === 0) {
      this.rooms.delete(code);
      return { code, removed: true, hostChanged: false };
    }
    return { code, removed: false, hostChanged: wasHost && room.started };
  }

  /** Host rusza grę. Wymaga, by nadawca był hostem, pokój nie grał i miał co najmniej dwóch graczy. */
  start(playerId: string): Result {
    const room = this.roomOf(playerId);
    if (!room) return { ok: false, reason: 'not-in-room' };
    if (room.members[0].id !== playerId) return { ok: false, reason: 'not-host' };
    if (room.started) return { ok: false, reason: 'already-started' };
    if (room.members.length < MIN_PLAYERS_TO_START) return { ok: false, reason: 'room-too-small' };
    room.started = true;
    return { ok: true, code: room.code };
  }

  /** Host zapisuje nazwę kategorii. Tylko w poczekalni. */
  setCategory(playerId: string, name: string): Result {
    return this.setLobbySetting(playerId, (room) => {
      room.category = name;
    });
  }

  /** Host zapisuje poziom trudności. Tylko w poczekalni. */
  setDifficulty(playerId: string, difficulty: RoomDifficulty): Result {
    return this.setLobbySetting(playerId, (room) => {
      room.difficulty = difficulty;
    });
  }

  /** Wspólna reguła ustawień pokoju: tylko host i tylko w poczekalni. */
  private setLobbySetting(playerId: string, apply: (room: Room) => void): Result {
    const room = this.roomOf(playerId);
    if (!room) return { ok: false, reason: 'not-in-room' };
    if (room.members[0].id !== playerId) return { ok: false, reason: 'not-host' };
    if (room.started) return { ok: false, reason: 'already-started' };
    apply(room);
    return { ok: true, code: room.code };
  }

  /** Zapamiętuje postać gracza. Działa w poczekalni i w grze (host bierze ją przy następnym starcie). */
  setSkin(playerId: string, skinId: string | null): Result {
    const room = this.roomOf(playerId);
    if (!room) return { ok: false, reason: 'not-in-room' };
    const member = room.members.find((m) => m.id === playerId);
    if (member) member.skinId = skinId;
    return { ok: true, code: room.code };
  }

  /** Host kończy grę; pokój wraca do poczekalni. Kategoria i poziom zostają. */
  end(playerId: string): Result {
    const room = this.roomOf(playerId);
    if (!room) return { ok: false, reason: 'not-in-room' };
    if (room.members[0].id !== playerId) return { ok: false, reason: 'not-host' };
    if (!room.started) return { ok: false, reason: 'not-started' };
    room.started = false;
    return { ok: true, code: room.code };
  }

  /** Czy gracz jest w pokoju, który właśnie gra. Akcje gry wymagają tego. */
  inStartedGame(playerId: string): { ok: true; code: string } | { ok: false; reason: ErrorReason } {
    const room = this.roomOf(playerId);
    if (!room) return { ok: false, reason: 'not-in-room' };
    if (!room.started) return { ok: false, reason: 'not-started' };
    return { ok: true, code: room.code };
  }

  /** Id hosta pokoju (pierwszy członek) albo `null`. */
  hostOf(code: string): string | null {
    return this.rooms.get(code)?.members[0]?.id ?? null;
  }

  view(code: string): RoomView | null {
    const room = this.rooms.get(code);
    if (!room) return null;
    return {
      code,
      started: room.started,
      players: room.members.map((m, i) => ({ id: m.id, nick: m.nick, host: i === 0, skinId: m.skinId, connected: m.connected })),
      category: room.category,
      difficulty: room.difficulty,
    };
  }

  /** Sekret gracza: idzie tylko w jego własnej wiadomości `room`. */
  tokenOf(playerId: string): string | null {
    const room = this.roomOf(playerId);
    return room?.members.find((m) => m.id === playerId)?.token ?? null;
  }

  /** Id graczy w pokoju (do rozesłania stanu). */
  playerIds(code: string): string[] {
    return this.rooms.get(code)?.members.map((m) => m.id) ?? [];
  }

  roomCount(): number {
    return this.rooms.size;
  }

  private roomOf(playerId: string): Room | null {
    const code = this.playerRoom.get(playerId);
    return code ? this.rooms.get(code) ?? null : null;
  }

  private newPlayerId(): string {
    return `p${this.nextPlayerId++}`;
  }

  private freeCode(): string | null {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) {
        const index = Math.min(CODE_ALPHABET.length - 1, Math.floor(this.random() * CODE_ALPHABET.length));
        code += CODE_ALPHABET[index];
      }
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }
}

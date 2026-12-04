import { getLogEntries, resetLog } from '@/lib/log';

import { type GameEvent, RoomClient } from '../RoomClient';
import { parseServerMessage } from '../protocol';
import { fakeSocketFactory, type FakeSocket } from '../testing/fakeSocket';

const URL = 'https://jzw.example.azurecontainerapps.io/';
const ROOM = { code: 'ABCDE', started: false, players: [{ id: 'p1', nick: 'Ala', host: true }] };

function setup() {
  const factory = fakeSocketFactory();
  const client = new RoomClient({ serverUrl: URL, createSocket: factory.createSocket, timeoutMs: 1000 });
  const events: GameEvent[] = [];
  client.subscribeGame((event) => events.push(event));
  const socket = () => factory.sockets[factory.sockets.length - 1] as FakeSocket;
  return { client, events, socket };
}

/** Wchodzi do pokoju jako host (create + hello + room), tak jak po prawdziwym połączeniu. */
function inRoom(room = ROOM, youId = 'p1') {
  const s = setup();
  s.client.create('Ala');
  s.socket().open();
  s.socket().receive({ type: 'hello', version: 'test' });
  s.socket().receive({ type: 'room', room, youId });
  return s;
}

beforeEach(() => {
  resetLog();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

describe('RoomClient: wiadomości gry', () => {
  it('start, koniec, akcja i migawka lecą do serwera w formacie protokołu', () => {
    const { client, socket } = inRoom({ ...ROOM, players: [...ROOM.players, { id: 'p2', nick: 'Ola', host: false }] });
    client.startGame();
    expect(socket().lastSent()).toEqual({ type: 'start' });
    client.sendGameAction({ kind: 'answer', text: 'Warszawa' });
    expect(socket().lastSent()).toEqual({ type: 'game-action', action: { kind: 'answer', text: 'Warszawa' } });
    client.sendGameState({ sentAt: 1, skinIds: {}, view: {} });
    expect(socket().lastSent()).toEqual({ type: 'game-state', snapshot: { sentAt: 1, skinIds: {}, view: {} } });
    client.endGame();
    expect(socket().lastSent()).toEqual({ type: 'end' });
  });

  it('poza pokojem wiadomość gry nie leci i zostaje ślad w logach', () => {
    const s = setup();
    s.client.startGame();
    expect(s.client.getState().status).toBe('idle');
    expect(s.events).toEqual([]);
    expect(getLogEntries().some((e) => e.message === 'Wiadomość poza pokojem')).toBe(true);
  });

  it('zdarzenia gry z serwera trafiają do słuchaczy', () => {
    const { events, socket } = inRoom({ ...ROOM, started: true });
    socket().receive({ type: 'game-action', from: 'p2', action: { kind: 'pick', targetId: 'p1' } });
    socket().receive({ type: 'game-state', snapshot: { sentAt: 5, skinIds: {}, view: {} } });
    socket().receive({ type: 'game-ended', reason: 'host-left' });
    expect(events).toEqual([
      { type: 'action', from: 'p2', action: { kind: 'pick', targetId: 'p1' } },
      { type: 'state', snapshot: { sentAt: 5, skinIds: {}, view: {} } },
      { type: 'ended', reason: 'host-left' },
    ]);
  });

  it('pokój z trwającą grą jest widoczny w stanie (started)', () => {
    const { client } = inRoom({ ...ROOM, started: true });
    expect(client.getState()).toMatchObject({ status: 'in-room', room: { started: true } });
  });

  it('po wyjściu z pokoju zdarzenia gry już nie docierają', () => {
    const { client, events, socket } = inRoom({ ...ROOM, started: true });
    client.leave();
    socket().receive({ type: 'game-state', snapshot: { sentAt: 5, skinIds: {}, view: {} } });
    expect(events).toEqual([]);
  });
});

describe('parseServerMessage: wiadomości gry', () => {
  it('przyjmuje poprawne wiadomości gry', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'game-action', from: 'p2', action: { kind: 'accept' } }))).toEqual({
      type: 'game-action',
      from: 'p2',
      action: { kind: 'accept' },
    });
    expect(parseServerMessage(JSON.stringify({ type: 'game-state', snapshot: { sentAt: 1 } }))).toEqual({ type: 'game-state', snapshot: { sentAt: 1 } });
    expect(parseServerMessage(JSON.stringify({ type: 'game-ended', reason: 'host-ended' }))).toEqual({ type: 'game-ended', reason: 'host-ended' });
  });

  it.each([
    ['akcja bez nadawcy', { type: 'game-action', action: { kind: 'accept' } }],
    ['akcja nieznanego rodzaju', { type: 'game-action', from: 'p2', action: { kind: 'hack' } }],
    ['migawka jako lista', { type: 'game-state', snapshot: [] }],
    ['koniec z nieznanym powodem', { type: 'game-ended', reason: 'boom' }],
    ['pokój bez pola started', { type: 'room', room: { code: 'ABCDE', players: [] }, youId: 'p1' }],
  ])('odrzuca: %s', (_, message) => {
    expect(parseServerMessage(JSON.stringify(message))).toBeNull();
  });
});

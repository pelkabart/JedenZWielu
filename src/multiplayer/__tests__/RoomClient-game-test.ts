import { getLogEntries, resetLog } from '@/lib/log';

import { type GameEvent, messageForGameEnd, RoomClient } from '../RoomClient';
import { parseServerMessage, type RoomView } from '../protocol';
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

describe('RoomClient: postać i koniec gry', () => {
  it('setSkin wysyła set-skin w pokoju, a poza pokojem nic nie wysyła', () => {
    const { client, socket } = inRoom();
    client.setSkin('player/001');
    expect(socket().lastSent()).toEqual({ type: 'set-skin', skinId: 'player/001' });

    const outside = setup();
    outside.client.setSkin('player/001');
    expect(getLogEntries().some((e) => e.message === 'Wiadomość poza pokojem' && e.data?.type === 'set-skin')).toBe(true);
  });

  it('postać z pokoju trafia do stanu, a brak pola (starszy serwer) nie psuje odbioru', () => {
    const withSkin = inRoom({ ...ROOM, players: [{ id: 'p1', nick: 'Ala', host: true, skinId: 'player/002' }] } as RoomView);
    expect(withSkin.client.getState()).toMatchObject({ status: 'in-room', room: { players: [{ skinId: 'player/002' }] } });
    const old = inRoom();
    expect(old.client.getState().status).toBe('in-room');
  });

  it('game-ended ustawia endedBy, a następny stan pokoju go kasuje', () => {
    const { client, socket } = inRoom();
    socket().receive({ type: 'game-ended', reason: 'host-left' });
    expect(client.getState()).toMatchObject({ status: 'in-room', endedBy: 'host-left' });
    socket().receive({ type: 'room', room: ROOM, youId: 'p1' });
    expect(client.getState()).not.toHaveProperty('endedBy');
  });

  it('game-ended przed pokojem nie tworzy stanu w pokoju', () => {
    const s = setup();
    s.client.create('Ala');
    s.socket().open();
    s.socket().receive({ type: 'game-ended', reason: 'host-ended' });
    expect(s.client.getState().status).toBe('connecting');
  });

  it('messageForGameEnd: osobny tekst dla wyjścia i dla zakończenia', () => {
    expect(messageForGameEnd('host-left')).toBe('Prowadzący wyszedł z pokoju, więc gra się skończyła.');
    expect(messageForGameEnd('host-ended')).toBe('Prowadzący zakończył grę.');
  });
});

describe('RoomClient: kategoria w pokoju', () => {
  it('setCategory wysyła set-category w pokoju, a poza pokojem nic nie wysyła', () => {
    const { client, socket } = inRoom();
    client.setCategory('Historia');
    expect(socket().lastSent()).toEqual({ type: 'set-category', name: 'Historia' });

    const outside = setup();
    outside.client.setCategory('Historia');
    expect(getLogEntries().some((e) => e.message === 'Wiadomość poza pokojem' && e.data?.type === 'set-category')).toBe(true);
  });

  it('kategoria z pokoju trafia do stanu gościa', () => {
    const { client } = inRoom({ ...ROOM, category: 'Geografia' } as RoomView);
    expect(client.getState()).toMatchObject({ status: 'in-room', room: { category: 'Geografia' } });
  });

  it('room bez category ze starego serwera przechodzi', () => {
    const { client } = inRoom();
    expect(client.getState()).toMatchObject({ status: 'in-room' });
  });
});

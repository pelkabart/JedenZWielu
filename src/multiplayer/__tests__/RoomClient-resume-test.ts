import { resetLog } from '@/lib/log';

import { RESUME_ATTEMPTS, RoomClient, type RoomState } from '../RoomClient';
import type { RoomView } from '../protocol';
import { fakeSocketFactory, type FakeSocket } from '../testing/fakeSocket';

const URL = 'https://jzw.example.azurecontainerapps.io/';
const STARTED: RoomView = {
  code: 'ABCDE',
  started: true,
  players: [
    { id: 'p1', nick: 'Ala', host: true, skinId: null, connected: true },
    { id: 'p2', nick: 'Ola', host: false, skinId: null, connected: true },
  ],
  category: 'Historia',
  difficulty: 'normal',
};

function setup() {
  const factory = fakeSocketFactory();
  const client = new RoomClient({ serverUrl: URL, createSocket: factory.createSocket, timeoutMs: 5000, resumeDelayMs: 10 });
  const socket = () => factory.sockets[factory.sockets.length - 1] as FakeSocket;
  return { client, factory, socket };
}

/** Wchodzi do rozpoczętej gry jako gość z tokenem od serwera. */
function playingAsGuest() {
  const s = setup();
  s.client.join('ABCDE', 'Ola');
  s.socket().open();
  s.socket().receive({ type: 'hello', version: 'test' });
  s.socket().receive({ type: 'room', room: STARTED, youId: 'p2', token: 'sekret-ola' });
  return s;
}

/** Zrywa połączenie i obsługuje kolejne próby, które zawsze kończą się przerwą (serwer nieosiągalny). */
function dropAndFail(s: ReturnType<typeof setup>, attempts: number) {
  s.socket().drop();
  for (let i = 0; i < attempts; i++) {
    jest.advanceTimersByTime(10 * (i + 1));
    s.socket().open();
    s.socket().drop();
  }
}

beforeEach(() => {
  resetLog();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('zerwanie w trakcie gry', () => {
  it('pokój zostaje na ekranie i wchodzi stan „łączę ponownie”', () => {
    const s = playingAsGuest();
    s.socket().drop();
    const state = s.client.getState() as Extract<RoomState, { status: 'reconnecting' }>;
    expect(state.status).toBe('reconnecting');
    expect(state.room).toEqual(STARTED);
    expect(state.attempt).toBe(1);
  });

  it('po chwili otwiera nowe połączenie i wysyła resume z sekretem', () => {
    const s = playingAsGuest();
    s.socket().drop();
    jest.advanceTimersByTime(10);
    expect(s.factory.sockets.length).toBe(2);
    s.socket().open();
    s.socket().receive({ type: 'hello', version: 'test' });
    expect(s.socket().lastSent()).toEqual({ type: 'resume', code: 'ABCDE', token: 'sekret-ola' });
  });

  it('powrót przywraca stan w pokoju i prosi hosta o migawkę', () => {
    const s = playingAsGuest();
    s.socket().drop();
    jest.advanceTimersByTime(10);
    s.socket().open();
    s.socket().receive({ type: 'hello', version: 'test' });
    s.socket().receive({ type: 'room', room: STARTED, youId: 'p2', token: 'sekret-ola' });
    expect(s.client.getState()).toMatchObject({ status: 'in-room', youId: 'p2' });
    expect(s.socket().lastSent()).toEqual({ type: 'game-action', action: { kind: 'sync' } });
  });

  it('zły sekret: od razu błąd resume-failed, bez kolejnych prób', () => {
    const s = playingAsGuest();
    s.socket().drop();
    jest.advanceTimersByTime(10);
    s.socket().open();
    s.socket().receive({ type: 'hello', version: 'test' });
    s.socket().receive({ type: 'error', reason: 'resume-failed' });
    expect(s.client.getState()).toMatchObject({ status: 'error', reason: 'resume-failed' });
    jest.advanceTimersByTime(60_000);
    expect(s.factory.sockets.length).toBe(2);
  });

  it(`po ${RESUME_ATTEMPTS} nieudanych próbach pokazuje błąd`, () => {
    const s = playingAsGuest();
    dropAndFail(s, RESUME_ATTEMPTS);
    expect(s.client.getState()).toMatchObject({ status: 'error' });
  });

  it('wyjście w trakcie prób zamyka plan powrotu (nowe połączenie nie powstaje)', () => {
    const s = playingAsGuest();
    s.socket().drop();
    s.client.leave();
    jest.advanceTimersByTime(60_000);
    expect(s.factory.sockets.length).toBe(1);
    expect(s.client.getState()).toEqual({ status: 'idle' });
  });

  it('poza grą zerwanie nie wywołuje powrotu', () => {
    const s = setup();
    s.client.join('ABCDE', 'Ola');
    s.socket().open();
    s.socket().receive({ type: 'hello', version: 'test' });
    s.socket().receive({ type: 'room', room: { ...STARTED, started: false }, youId: 'p2', token: 'sekret-ola' });
    s.socket().drop();
    expect(s.client.getState()).toMatchObject({ status: 'error', reason: 'dropped' });
    jest.advanceTimersByTime(60_000);
    expect(s.factory.sockets.length).toBe(1);
  });

  it('stary serwer bez tokenu: brak powrotu, zwykły błąd', () => {
    const s = setup();
    s.client.join('ABCDE', 'Ola');
    s.socket().open();
    s.socket().receive({ type: 'hello', version: 'test' });
    s.socket().receive({ type: 'room', room: STARTED, youId: 'p2' });
    s.socket().drop();
    expect(s.client.getState()).toMatchObject({ status: 'error', reason: 'dropped' });
  });
});

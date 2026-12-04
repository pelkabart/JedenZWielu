import { WebSocket } from 'ws';

import { createApp, type App, type ServerMessage } from '../app';

const FIXED_NOW = Date.UTC(2026, 11, 4, 12, 0, 0);
type RoomMessage = Extract<ServerMessage, { type: 'room' }>;

let app: App;
let base: string;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  app = createApp({ version: '1.2.3', now: () => FIXED_NOW });
  const port = await app.listen(0, '127.0.0.1');
  base = `127.0.0.1:${port}`;
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await app.close();
});

/** Otwiera połączenie i zbiera wiadomości w kolejności; `next()` czeka na następną. */
async function connect() {
  const ws = new WebSocket(`ws://${base}/ws`);
  sockets.push(ws);
  const inbox: ServerMessage[] = [];
  const waiters: ((m: ServerMessage) => void)[] = [];
  ws.on('message', (raw) => {
    const message = JSON.parse(raw.toString()) as ServerMessage;
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else inbox.push(message);
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const next = () =>
    new Promise<ServerMessage>((resolve) => {
      const queued = inbox.shift();
      if (queued) resolve(queued);
      else waiters.push(resolve);
    });
  const send = (message: object) => ws.send(JSON.stringify(message));
  return { ws, next, send };
}

/** Dwóch graczy w pokoju: host (Ala) i gość (Ola). Zwraca ich id i kod. */
async function duo() {
  const host = await connect();
  await host.next(); // hello
  host.send({ type: 'create', nick: 'Ala' });
  const created = (await host.next()) as RoomMessage;
  const guest = await connect();
  await guest.next(); // hello
  guest.send({ type: 'join', code: created.room.code, nick: 'Ola' });
  const joined = (await guest.next()) as RoomMessage;
  await host.next(); // lista dla hosta po dołączeniu
  return { host, guest, code: created.room.code, hostId: created.youId, guestId: joined.youId };
}

describe('gra w pokoju: uprawnienia i start', () => {
  it('gość nie startuje gry: not-host', async () => {
    const { guest } = await duo();
    guest.send({ type: 'start' });
    expect(await guest.next()).toEqual({ type: 'error', reason: 'not-host' });
  });

  it('host startuje grę i wszyscy dostają pokój z started=true', async () => {
    const { host, guest, code } = await duo();
    host.send({ type: 'start' });
    const onHost = (await host.next()) as RoomMessage;
    const onGuest = (await guest.next()) as RoomMessage;
    expect(onHost.room).toMatchObject({ code, started: true });
    expect(onGuest.room.started).toBe(true);
  });

  it('start z jednym graczem: room-too-small', async () => {
    const host = await connect();
    await host.next();
    host.send({ type: 'create', nick: 'Ala' });
    await host.next();
    host.send({ type: 'start' });
    expect(await host.next()).toEqual({ type: 'error', reason: 'room-too-small' });
  });

  it('dołączenie w trakcie gry: room-started', async () => {
    const { host, code } = await duo();
    host.send({ type: 'start' });
    await host.next();
    const late = await connect();
    await late.next();
    late.send({ type: 'join', code, nick: 'Kasia' });
    expect(await late.next()).toEqual({ type: 'error', reason: 'room-started' });
  });
});

describe('gra w pokoju: akcje i migawki', () => {
  it('akcja przed startem i migawka przed startem: not-started', async () => {
    const { host, guest } = await duo();
    guest.send({ type: 'game-action', action: { kind: 'accept' } });
    expect(await guest.next()).toEqual({ type: 'error', reason: 'not-started' });
    host.send({ type: 'game-state', snapshot: { sentAt: 1 } });
    expect(await host.next()).toEqual({ type: 'error', reason: 'not-started' });
  });

  it('akcja gościa trafia do hosta z nadawcą dopisanym przez serwer', async () => {
    const { host, guest, guestId } = await duo();
    host.send({ type: 'start' });
    await host.next();
    await guest.next();
    // Gość próbuje podszyć się pod kogoś innego: serwer i tak wpisze jego id z połączenia.
    guest.send({ type: 'game-action', action: { kind: 'pick', targetId: 'p1' }, from: 'p1' });
    expect(await host.next()).toEqual({ type: 'game-action', from: guestId, action: { kind: 'pick', targetId: 'p1' } });
  });

  it('migawka od hosta idzie do wszystkich w pokoju', async () => {
    const { host, guest } = await duo();
    host.send({ type: 'start' });
    await host.next();
    await guest.next();
    host.send({ type: 'game-state', snapshot: { sentAt: 7, skinIds: {}, view: {} } });
    const expected = { type: 'game-state', snapshot: { sentAt: 7, skinIds: {}, view: {} } };
    expect(await host.next()).toEqual(expected);
    expect(await guest.next()).toEqual(expected);
  });

  it('migawkę wysyła tylko host: gość dostaje not-host', async () => {
    const { host, guest } = await duo();
    host.send({ type: 'start' });
    await host.next();
    await guest.next();
    guest.send({ type: 'game-state', snapshot: { sentAt: 7 } });
    expect(await guest.next()).toEqual({ type: 'error', reason: 'not-host' });
  });

  it('źle zbudowana akcja: missing-field, bez przekazania do hosta', async () => {
    const { host, guest } = await duo();
    host.send({ type: 'start' });
    await host.next();
    await guest.next();
    guest.send({ type: 'game-action', action: { kind: 'hack' } });
    expect(await guest.next()).toEqual({ type: 'error', reason: 'missing-field' });
  });

  it('koniec gry przez hosta: pokój w poczekalni i game-ended u gościa', async () => {
    const { host, guest } = await duo();
    host.send({ type: 'start' });
    await host.next();
    await guest.next();
    host.send({ type: 'end' });
    expect(((await host.next()) as RoomMessage).room.started).toBe(false);
    expect(await host.next()).toEqual({ type: 'game-ended', reason: 'host-ended' });
    expect(((await guest.next()) as RoomMessage).room.started).toBe(false);
    expect(await guest.next()).toEqual({ type: 'game-ended', reason: 'host-ended' });
  });

  it('host wychodzi w grze: pozostali dostają game-ended host-left', async () => {
    const { host, guest } = await duo();
    host.send({ type: 'start' });
    await host.next();
    await guest.next();
    host.send({ type: 'leave' });
    expect(await host.next()).toEqual({ type: 'left' });
    expect(((await guest.next()) as RoomMessage).room.started).toBe(false);
    expect(await guest.next()).toEqual({ type: 'game-ended', reason: 'host-left' });
  });
});

describe('gra w pokoju: postać gracza', () => {
  it('set-skin z liczbą zamiast tekstu: missing-field', async () => {
    const { guest } = await duo();
    guest.send({ type: 'set-skin', skinId: 5 });
    expect(await guest.next()).toEqual({ type: 'error', reason: 'missing-field' });
  });

  it('set-skin: skórka trafia do listy pokoju u wszystkich', async () => {
    const { host, guest, hostId } = await duo();
    host.send({ type: 'set-skin', skinId: 'player/002' });
    const onHost = (await host.next()) as RoomMessage;
    const onGuest = (await guest.next()) as RoomMessage;
    expect(onHost.room.players.find((p) => p.id === hostId)?.skinId).toBe('player/002');
    expect(onGuest.room.players.find((p) => p.id === hostId)?.skinId).toBe('player/002');
  });

  it('set-skin z null zdejmuje wybór', async () => {
    const { host, hostId } = await duo();
    host.send({ type: 'set-skin', skinId: 'player/002' });
    await host.next();
    host.send({ type: 'set-skin', skinId: null });
    const room = (await host.next()) as RoomMessage;
    expect(room.room.players.find((p) => p.id === hostId)?.skinId).toBeNull();
  });
});

describe('kategoria w pokoju: przez gniazda', () => {
  it('set-category od gościa: not-host', async () => {
    const { guest } = await duo();
    guest.send({ type: 'set-category', name: 'Historia' });
    expect(await guest.next()).toEqual({ type: 'error', reason: 'not-host' });
  });

  it('set-category bez nazwy: missing-field', async () => {
    const { host } = await duo();
    host.send({ type: 'set-category' });
    expect(await host.next()).toEqual({ type: 'error', reason: 'missing-field' });
  });

  it('nazwa od hosta trafia do wszystkich w pokoju', async () => {
    const { host, guest } = await duo();
    host.send({ type: 'set-category', name: 'Historia' });
    expect(((await host.next()) as RoomMessage).room.category).toBe('Historia');
    expect(((await guest.next()) as RoomMessage).room.category).toBe('Historia');
  });
});


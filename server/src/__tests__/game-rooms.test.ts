import { MIN_PLAYERS_TO_START, RoomRegistry } from '../rooms';

/** Pokój z dwoma graczami: host i gość. */
function twoPlayers() {
  const registry = new RoomRegistry();
  const host = registry.create('Ala');
  if (!host.ok) throw new Error('create failed');
  const guest = registry.join(host.code, 'Ola');
  if (!guest.ok) throw new Error('join failed');
  return { registry, host, guest, code: host.code };
}

describe('start gry', () => {
  it('startuje tylko host, gdy w pokoju są co najmniej dwie osoby', () => {
    const { registry, host, guest, code } = twoPlayers();
    expect(registry.start(guest.playerId)).toEqual({ ok: false, reason: 'not-host' });
    expect(registry.start(host.playerId)).toEqual({ ok: true, code });
    expect(registry.view(code)?.started).toBe(true);
  });

  it('za mało graczy: room-too-small', () => {
    const registry = new RoomRegistry();
    const host = registry.create('Ala');
    if (!host.ok) throw new Error('create failed');
    expect(MIN_PLAYERS_TO_START).toBe(2);
    expect(registry.start(host.playerId)).toEqual({ ok: false, reason: 'room-too-small' });
  });

  it('drugi start w trakcie gry: already-started', () => {
    const { registry, host } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.start(host.playerId)).toEqual({ ok: false, reason: 'already-started' });
  });

  it('gracz spoza pokoju: not-in-room', () => {
    expect(new RoomRegistry().start('p99')).toEqual({ ok: false, reason: 'not-in-room' });
  });
});

describe('dołączanie w trakcie gry', () => {
  it('nowy gracz dostaje room-started, zamiast wejść w środek gry', () => {
    const { registry, host, code } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.join(code, 'Kasia')).toEqual({ ok: false, reason: 'room-started' });
  });

  it('po zakończeniu gry pokój znów przyjmuje graczy', () => {
    const { registry, host, code } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.end(host.playerId)).toEqual({ ok: true, code });
    expect(registry.join(code, 'Kasia').ok).toBe(true);
  });
});

describe('koniec gry', () => {
  it('tylko host kończy grę, i tylko gdy trwa', () => {
    const { registry, host, guest } = twoPlayers();
    expect(registry.end(host.playerId)).toEqual({ ok: false, reason: 'not-started' });
    registry.start(host.playerId);
    expect(registry.end(guest.playerId)).toEqual({ ok: false, reason: 'not-host' });
    expect(registry.end(host.playerId).ok).toBe(true);
  });

  it('akcje gry są dozwolone tylko dla członków trwającej gry', () => {
    const { registry, host, guest, code } = twoPlayers();
    expect(registry.inStartedGame(host.playerId)).toEqual({ ok: false, reason: 'not-started' });
    registry.start(host.playerId);
    expect(registry.inStartedGame(guest.playerId)).toEqual({ ok: true, code });
    expect(registry.inStartedGame('p99')).toEqual({ ok: false, reason: 'not-in-room' });
  });
});

describe('wyjście w trakcie gry', () => {
  it('host wychodzi w grze: gra się kończy, a korona przechodzi na następnego', () => {
    const { registry, host, guest, code } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.leave(host.playerId)).toEqual({ code, removed: false, gameEnded: true });
    expect(registry.hostOf(code)).toBe(guest.playerId);
    expect(registry.view(code)?.started).toBe(false);
  });

  it('gość wychodzi w grze: gra trwa dalej (jego tura rozwiąże czas)', () => {
    const { registry, host, guest, code } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.leave(guest.playerId)).toEqual({ code, removed: false, gameEnded: false });
    expect(registry.view(code)?.started).toBe(true);
  });

  it('host wychodzi z poczekalni: nie ma czego kończyć', () => {
    const { registry, host, code } = twoPlayers();
    expect(registry.leave(host.playerId)).toEqual({ code, removed: false, gameEnded: false });
  });
});

describe('kategoria w pokoju', () => {
  it('tylko host ustawia kategorię, i tylko w poczekalni', () => {
    const { registry, host, guest, code } = twoPlayers();
    expect(registry.setCategory(guest.playerId, 'Historia')).toEqual({ ok: false, reason: 'not-host' });
    expect(registry.setCategory(host.playerId, 'Historia')).toEqual({ ok: true, code });
    expect(registry.view(code)?.category).toBe('Historia');
    registry.start(host.playerId);
    expect(registry.setCategory(host.playerId, 'Geografia')).toEqual({ ok: false, reason: 'already-started' });
    expect(registry.view(code)?.category).toBe('Historia');
  });

  it('nowy pokój nie ma kategorii, dopóki host nie wybierze', () => {
    const { registry, code } = twoPlayers();
    expect(registry.view(code)?.category).toBeNull();
  });
});


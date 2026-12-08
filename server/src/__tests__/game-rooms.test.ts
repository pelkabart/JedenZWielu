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
  it('host wychodzi w grze: gra trwa, a prowadzenie przechodzi na następnego', () => {
    const { registry, host, guest, code } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.leave(host.playerId)).toEqual({ code, removed: false, hostChanged: true });
    expect(registry.hostOf(code)).toBe(guest.playerId);
    expect(registry.view(code)?.started).toBe(true);
  });

  it('gość wychodzi w grze: gra trwa dalej (jego tura rozwiąże czas)', () => {
    const { registry, host, guest, code } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.leave(guest.playerId)).toEqual({ code, removed: false, hostChanged: false });
    expect(registry.view(code)?.started).toBe(true);
  });

  it('host wychodzi z poczekalni: prowadzenie nie zmienia się w trakcie gry, bo jej nie ma', () => {
    const { registry, host, code } = twoPlayers();
    expect(registry.leave(host.playerId)).toEqual({ code, removed: false, hostChanged: false });
  });
});

describe('zerwanie i powrót', () => {
  it('zerwanie w grze zostawia miejsce: gracz jest oznaczony jako rozłączony', () => {
    const { registry, host, guest, code } = twoPlayers();
    registry.start(host.playerId);
    expect(registry.detach(guest.playerId)).toBe(code);
    expect(registry.view(code)?.players.find((p) => p.id === guest.playerId)?.connected).toBe(false);
  });

  it('poza grą zerwanie nie zostawia miejsca', () => {
    const { registry, guest } = twoPlayers();
    expect(registry.detach(guest.playerId)).toBeNull();
  });

  it('powrót z własnym tokenem przywraca miejsce', () => {
    const { registry, host, guest, code } = twoPlayers();
    registry.start(host.playerId);
    registry.detach(guest.playerId);
    expect(registry.reattach(code, guest.token)).toEqual({ ok: true, code, playerId: guest.playerId });
    expect(registry.view(code)?.players.find((p) => p.id === guest.playerId)?.connected).toBe(true);
  });

  it('powrót z cudzym albo złym tokenem: resume-failed', () => {
    const { registry, host, guest, code } = twoPlayers();
    registry.start(host.playerId);
    registry.detach(guest.playerId);
    expect(registry.reattach(code, host.token)).toEqual({ ok: true, code, playerId: host.playerId });
    expect(registry.reattach(code, 'zly-token')).toEqual({ ok: false, reason: 'resume-failed' });
    expect(registry.reattach('ZZZZZ', guest.token)).toEqual({ ok: false, reason: 'resume-failed' });
  });

  it('host wraca przed przejęciem: zostaje hostem', () => {
    const { registry, host, code } = twoPlayers();
    registry.start(host.playerId);
    registry.detach(host.playerId);
    registry.reattach(code, host.token);
    expect(registry.hostOf(code)).toBe(host.playerId);
  });
});

describe('ustawienia pokoju: poziom i koniec gry', () => {
  it('poziom w pokoju: tylko host, tylko w poczekalni', () => {
    const { registry, host, guest, code } = twoPlayers();
    expect(registry.view(code)?.difficulty).toBe('normal');
    expect(registry.setDifficulty(guest.playerId, 'expert')).toEqual({ ok: false, reason: 'not-host' });
    expect(registry.setDifficulty(host.playerId, 'expert')).toEqual({ ok: true, code });
    expect(registry.view(code)?.difficulty).toBe('expert');
    registry.start(host.playerId);
    expect(registry.setDifficulty(host.playerId, 'easy')).toEqual({ ok: false, reason: 'already-started' });
  });

  it('kategoria i poziom przetrwają koniec gry', () => {
    const { registry, host, code } = twoPlayers();
    registry.setCategory(host.playerId, 'Historia');
    registry.setDifficulty(host.playerId, 'easy');
    registry.start(host.playerId);
    registry.end(host.playerId);
    expect(registry.view(code)).toMatchObject({ started: false, category: 'Historia', difficulty: 'easy' });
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


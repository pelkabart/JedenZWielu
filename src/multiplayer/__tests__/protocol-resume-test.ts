import { parseGameAction, parseServerMessage } from '../protocol';

describe('protokół: pola powrotu i poziomu', () => {
  it('room niesie token tylko wtedy, gdy serwer go wysłał', () => {
    const room = { code: 'ABCDE', started: false, players: [] };
    expect(parseServerMessage(JSON.stringify({ type: 'room', room, youId: 'p1', token: 'abc' }))).toMatchObject({ token: 'abc' });
    const withoutToken = parseServerMessage(JSON.stringify({ type: 'room', room, youId: 'p1' }));
    expect(withoutToken).toMatchObject({ type: 'room' });
    expect(withoutToken && 'token' in withoutToken && withoutToken.token).toBeFalsy();
  });

  it('gracz z polem connected przechodzi, a zły typ pola odrzuca cały pokój', () => {
    const ok = { code: 'ABCDE', started: true, players: [{ id: 'p1', nick: 'Ala', host: true, connected: false }] };
    expect(parseServerMessage(JSON.stringify({ type: 'room', room: ok, youId: 'p1' }))).not.toBeNull();
    const bad = { ...ok, players: [{ id: 'p1', nick: 'Ala', host: true, connected: 'tak' }] };
    expect(parseServerMessage(JSON.stringify({ type: 'room', room: bad, youId: 'p1' }))).toBeNull();
  });

  it('akcja sync jest poprawną akcją gry', () => {
    expect(parseGameAction({ kind: 'sync' })).toEqual({ kind: 'sync' });
  });
});

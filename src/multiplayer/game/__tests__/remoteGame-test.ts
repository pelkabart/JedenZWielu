import { BOT_PROFILES } from '@/game/bots/profiles';
import type { PotatoView } from '@/game/potato/controller/PotatoController';
import { createPotatoGame, reducePotato } from '@/game/potato/engine';
import type { Question } from '@/game/types';
import type { SkinCatalog, Skin } from '@/skins/catalog';

import { skinIdsOf, skinsFromIds, assignGameSkins } from '../gameSkins';
import { RemoteGame } from '../remoteGame';
import { buildSnapshot, readSnapshot } from '../snapshot';

/** Limit wiadomości na serwerze (`MAX_MESSAGE_BYTES` w `server/src/app.ts`). */
const SERVER_MESSAGE_LIMIT = 16 * 1024;

const question = (i: number, length = 40): Question => ({
  id: `q${i}`,
  category: 'Historia',
  question: `pytanie ${i} `.padEnd(length, 'x'),
  answers: [`odpowiedź ${i}`],
  answerType: 'nazwa',
  difficulty: 1,
});

const PLAYERS = [
  { id: 'h1', name: 'Ala', isHuman: true },
  { id: 'h2', name: 'Ola', isHuman: true },
  { id: 'b1', name: 'Bot', isHuman: false, botId: 'krysia' },
];

/** Widok po starcie gry: rundy 1 z pytaniem i licznikiem. */
function viewWithTimer(deck: Question[], deadline: number): PotatoView {
  const game = reducePotato(createPotatoGame({ players: PLAYERS, deck }), { type: 'start', holderId: 'h1' });
  return { game, overlay: null, deadline, timerMs: 10_000, thinkingId: null, awaitingPick: null, choices: null, sprintEndsAt: null, paused: false, speaking: false };
}

const SHORT_DECK = Array.from({ length: 6 }, (_, i) => question(i));

describe('RemoteGame: widok z migawki', () => {
  it('przed pierwszą migawką widoku nie ma', () => {
    expect(new RemoteGame(() => {}).getView()).toBeNull();
  });

  it('przesuwa czas licznika o różnicę zegarów hosta i telefonu', () => {
    const remote = new RemoteGame(() => {});
    const view = viewWithTimer(SHORT_DECK, 5_000);
    const snapshot = readSnapshot(buildSnapshot(view, {}, 1_000))!;
    // Host wysłał o 1000, telefon odebrał o 1400: jego zegar jest 400 ms za hostem.
    remote.applySnapshot(snapshot, 1_400);
    expect(remote.getView()!.deadline).toBe(5_400);
    expect(remote.getView()!.timerMs).toBe(10_000);
  });

  it('każda nowa migawka zastępuje poprzednią i powiadamia słuchaczy', () => {
    const remote = new RemoteGame(() => {});
    const listener = jest.fn();
    remote.subscribe(listener);
    remote.applySnapshot(readSnapshot(buildSnapshot(viewWithTimer(SHORT_DECK, 5_000), {}, 1_000))!, 1_000);
    remote.applySnapshot(readSnapshot(buildSnapshot(viewWithTimer(SHORT_DECK, 7_000), {}, 2_000))!, 2_000);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(remote.getView()!.deadline).toBe(7_000);
  });
});

describe('RemoteGame: akcje wysyłane do hosta', () => {
  it('odpowiedź pusta nie leci; niepusta leci jako answer', () => {
    const sent: unknown[] = [];
    const remote = new RemoteGame((a) => sent.push(a));
    remote.submitAnswer('   ');
    remote.submitAnswer('Warszawa');
    expect(sent).toEqual([{ kind: 'answer', text: 'Warszawa' }]);
  });

  it('wskazanie, odbicie i zamknięcie planszy mają swoje typy akcji', () => {
    const sent: unknown[] = [];
    const remote = new RemoteGame((a) => sent.push(a));
    remote.pick('h2');
    remote.blindPass('b1');
    remote.acceptRound();
    expect(sent).toEqual([
      { kind: 'pick', targetId: 'h2' },
      { kind: 'blindPass', targetId: 'b1' },
      { kind: 'accept' },
    ]);
  });

  it('pauza nie działa u gościa (nie wstrzymuje gry innym)', () => {
    const sent: unknown[] = [];
    const remote = new RemoteGame((a) => sent.push(a));
    remote.pause();
    remote.unpause();
    expect(sent).toEqual([]);
  });
});

describe('migawka stołu', () => {
  it('nie niesie talii pytań i mieści się w limicie wiadomości serwera', () => {
    // Najgorszy przypadek: pełna talia z długimi pytaniami (751 pytań w grze).
    const deck = Array.from({ length: 751 }, (_, i) => question(i, 200));
    const view = viewWithTimer(deck, 5_000);
    const json = JSON.stringify(buildSnapshot(view, {}, 1_000));
    expect(json.length).toBeLessThan(SERVER_MESSAGE_LIMIT);
    expect(JSON.parse(json).view.game.deck).toEqual([]);
  });

  it('wysłanie widoku nie zmienia oryginału (talia zostaje u hosta)', () => {
    const view = viewWithTimer(SHORT_DECK, 5_000);
    buildSnapshot(view, {}, 1_000);
    expect(view.game.deck).toHaveLength(SHORT_DECK.length);
  });

  it('readSnapshot odrzuca migawkę bez stołu, czasu albo skórek', () => {
    const good = buildSnapshot(viewWithTimer(SHORT_DECK, 5_000), {}, 1_000);
    expect(readSnapshot(good)).not.toBeNull();
    expect(readSnapshot({ ...good, sentAt: 'dziś' })).toBeNull();
    expect(readSnapshot({ ...good, skinIds: [] })).toBeNull();
    expect(readSnapshot({ ...good, view: { game: { players: 'nie lista', phase: 'round1' } } })).toBeNull();
    expect(readSnapshot({ ...good, view: { game: { players: [], phase: 7 } } })).toBeNull();
  });
});

describe('skórki na stole', () => {
  const frames = { normal: 1, smile: 1, 'closed-eyes': 1 } as const;
  const skin = (id: string, pool: Skin['pool']): Skin => ({ id, pool, frames });
  const catalog: SkinCatalog = {
    male: BOT_PROFILES.map((profile) => skin(profile.skinId, 'male')),
    female: [],
    player: [skin('player/001', 'player'), skin('player/002', 'player')],
    host: null,
  };

  it('boty mają skórkę z profilu, ludzie po kolei z puli graczy', () => {
    const seats = [
      { id: 'h1', isHuman: true },
      { id: 'b1', isHuman: false, botId: 'krysia' },
      { id: 'h2', isHuman: true },
    ];
    const assignment = assignGameSkins(seats, catalog);
    expect(assignment.h1?.id).toBe('player/001');
    expect(assignment.h2?.id).toBe('player/002');
    const krysia = BOT_PROFILES.find((p) => p.id === 'krysia')!;
    expect(assignment.b1?.id).toBe(krysia.skinId);
  });

  it('identyfikatory skórek wracają u gościa do tych samych obiektów z katalogu', () => {
    const assignment = assignGameSkins([{ id: 'h1', isHuman: true }, { id: 'h2', isHuman: true }], catalog);
    const restored = skinsFromIds(skinIdsOf(assignment), catalog);
    expect(restored.h1).toBe(catalog.player[0]);
    expect(restored.h2).toBe(catalog.player[1]);
  });

  it('nieznany identyfikator daje rysunek zastępczy, nie błąd', () => {
    expect(skinsFromIds({ h1: 'nie/ma/takiej', h2: null }, catalog)).toEqual({ h1: null, h2: null });
  });
});

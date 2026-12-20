import { BOT_PROFILES } from '@/game/bots/profiles';
import type { PotatoView } from '@/game/potato/controller/PotatoController';
import { createPotatoGame, reducePotato } from '@/game/potato/engine';
import type { Question } from '@/game/types';
import { RemoteGame } from '@/multiplayer/game/remoteGame';
import { buildSnapshot, readSnapshot } from '@/multiplayer/game/snapshot';
import { PotatoNarrator } from '@/narration/PotatoNarrator';
import { FakeVoice } from '@/narration/testing/FakeVoice';

import { guestNarrationSource } from '../useGuestNarrator';

// Natywny silnik głosu nie działa w Jest; tu testujemy tylko źródło widoku dla lektora.
jest.mock('@/narration/sherpaVoice', () => ({ prepareVoice: jest.fn(), createSherpaVoice: jest.fn() }));

const bot = BOT_PROFILES[0].id;
const PLAYERS = [
  { id: 'me', name: 'Ala', isHuman: true },
  { id: 'h1', name: 'Bot', isHuman: false, botId: bot },
  { id: 'h2', name: 'Bot 2', isHuman: false, botId: BOT_PROFILES[1].id },
];
const DECK: Question[] = Array.from({ length: 4 }, (_, i) => ({
  id: `q${i}`,
  category: 'Historia',
  question: `Pytanie numer ${i}`,
  answers: [`odp${i}`],
  answerType: 'nazwa',
  difficulty: 1,
}));

/** Widok po starcie rundy, tak jak wysyła go host w migawce. */
function snapshotView(): PotatoView {
  const game = reducePotato(createPotatoGame({ players: PLAYERS, deck: DECK }), { type: 'start', holderId: 'h1' });
  return { game, overlay: null, deadline: null, timerMs: null, thinkingId: null, awaitingPick: null, choices: null, sprintEndsAt: null, paused: false, speaking: false };
}

describe('lektor gościa', () => {
  it('czyta kwestię z migawki, bez sterownika', () => {
    const remote = new RemoteGame(() => {});
    remote.applySnapshot(readSnapshot(buildSnapshot(snapshotView(), {}, 1_000))!, 1_000);
    const voice = new FakeVoice();
    const narrator = new PotatoNarrator(guestNarrationSource(remote), voice);
    expect(voice.texts.join(' ')).toContain('Pytanie numer 0');
    narrator.dispose();
  });

  it('kolejna migawka z nowym pytaniem zaczyna nową kwestię', () => {
    const remote = new RemoteGame(() => {});
    remote.applySnapshot(readSnapshot(buildSnapshot(snapshotView(), {}, 1_000))!, 1_000);
    const voice = new FakeVoice();
    const narrator = new PotatoNarrator(guestNarrationSource(remote), voice);
    const next = snapshotView();
    const later = { ...next, game: { ...next.game, cursor: next.game.cursor + 1, question: DECK[1] } };
    remote.applySnapshot(readSnapshot(buildSnapshot(later, {}, 2_000))!, 2_000);
    expect(voice.texts.join(' ')).toContain('Pytanie numer 1');
    narrator.dispose();
  });
});

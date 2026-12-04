import { createRng } from '../../rng';
import { fakeClock } from '../../testing/fakeClock';
import type { Question } from '../../types';
import { DEFAULT_POTATO_PACING, PotatoController, type HumanEnd } from '../controller/PotatoController';
import { createPotatoGame, reducePotato } from '../engine';

/** Sześć pytań z różnymi odpowiedziami, żeby poziom „normal” miał opcje ABCD. */
const DECK: Question[] = Array.from({ length: 6 }, (_, i) => ({
  id: `q${i}`,
  category: 'Historia',
  question: `pytanie ${i}`,
  answers: [`odp${i}`],
  answerType: 'nazwa',
  difficulty: 1,
}));

const PLAYERS = [
  { id: 'h1', name: 'Ala', isHuman: true },
  { id: 'h2', name: 'Ola', isHuman: true },
  { id: 'b1', name: 'Bot', isHuman: false, botId: 'krysia' },
];

/** Pierwszy człowiek ma ostatnią szansę: błędna odpowiedź wyrzuca go od razu. */
function setup(humanEnd: HumanEnd) {
  const timers = fakeClock();
  const base = createPotatoGame({ players: PLAYERS, deck: DECK });
  const lastChance = {
    ...base,
    players: base.players.map((p) => (p.id === 'h1' ? { ...p, lives: 1 } : p)),
  };
  const game = reducePotato(lastChance, { type: 'start', holderId: 'h1' });
  const controller = new PotatoController({
    game,
    difficulty: 'normal',
    rng: createRng(5),
    clock: timers.clock,
    pacing: DEFAULT_POTATO_PACING,
    humanEnd,
  });
  return { controller, timers };
}

describe('PotatoController: koniec gry przy odpadnięciu człowieka', () => {
  it('any (solo): pierwszy odpadły człowiek kończy grę', () => {
    const { controller, timers } = setup('any');
    controller.start();
    controller.submitAnswer('zupełnie zła odpowiedź');
    timers.advance(DEFAULT_POTATO_PACING.revealMs);
    expect(controller.getView().game.phase).toBe('finished');
    controller.stop();
  });

  it('all (multiplayer): gra toczy się, dopóki żyje drugi człowiek', () => {
    const { controller, timers } = setup('all');
    controller.start();
    controller.submitAnswer('zupełnie zła odpowiedź');
    timers.advance(DEFAULT_POTATO_PACING.revealMs);
    const { game } = controller.getView();
    expect(game.phase).not.toBe('finished');
    expect(game.players.find((p) => p.id === 'h1')!.eliminated).toBe(true);
    expect(game.players.find((p) => p.id === 'h2')!.eliminated).toBe(false);
    controller.stop();
  });
});

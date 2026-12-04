import { createRng } from '../../rng';
import type { Question } from '../../types';
import { createPotatoMultiplayerGame, MULTIPLAYER_SEATS } from '../multiplayer';

const QUESTIONS: Question[] = Array.from({ length: 12 }, (_, i) => ({
  id: `q${i}`,
  category: 'Historia',
  question: `pytanie ${i}`,
  answers: [`odp${i}`],
  answerType: 'nazwa',
  difficulty: 1,
}));

const humans = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Gracz ${i + 1}` }));

describe('createPotatoMultiplayerGame', () => {
  it.each([1, 2, 3, 4, 5])('%i ludzi: zawsze %i miejsc, reszta to boty', (count) => {
    const game = createPotatoMultiplayerGame({ humans: humans(count), questions: QUESTIONS, rng: createRng(1) });
    expect(game.players).toHaveLength(MULTIPLAYER_SEATS);
    expect(game.players.filter((p) => p.isHuman)).toHaveLength(count);
    expect(game.players.filter((p) => !p.isHuman && p.botId)).toHaveLength(MULTIPLAYER_SEATS - count);
  });

  it('ludzie zachowują id i nick z pokoju', () => {
    const game = createPotatoMultiplayerGame({ humans: humans(2), questions: QUESTIONS, rng: createRng(2) });
    const people = game.players.filter((p) => p.isHuman).map((p) => [p.id, p.name]);
    expect(people).toEqual(expect.arrayContaining([['p1', 'Gracz 1'], ['p2', 'Gracz 2']]));
  });

  it('miejsca przy stole numerowane 0..4 bez dziur', () => {
    const game = createPotatoMultiplayerGame({ humans: humans(3), questions: QUESTIONS, rng: createRng(3) });
    expect(game.players.map((p) => p.seat)).toEqual([0, 1, 2, 3, 4]);
  });

  it('ten sam seed daje ten sam stół', () => {
    const a = createPotatoMultiplayerGame({ humans: humans(2), questions: QUESTIONS, rng: createRng(9) });
    const b = createPotatoMultiplayerGame({ humans: humans(2), questions: QUESTIONS, rng: createRng(9) });
    expect(a.players.map((p) => p.id)).toEqual(b.players.map((p) => p.id));
  });

  it('ludzie nie zawsze siedzą na tym samym miejscu (zależy od losowania)', () => {
    const seats = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const game = createPotatoMultiplayerGame({ humans: humans(1), questions: QUESTIONS, rng: createRng(seed) });
      seats.add(game.players.find((p) => p.isHuman)!.seat);
    }
    expect(seats.size).toBeGreaterThan(1);
  });

  it('brak ludzi albo więcej niż miejsc: błąd', () => {
    expect(() => createPotatoMultiplayerGame({ humans: [], questions: QUESTIONS, rng: createRng(1) })).toThrow();
    expect(() => createPotatoMultiplayerGame({ humans: humans(MULTIPLAYER_SEATS + 1), questions: QUESTIONS, rng: createRng(1) })).toThrow();
  });
});

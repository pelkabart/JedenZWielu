import { pickOpponents } from '../bots/profiles';
import { randomInt, shuffle, type Rng } from '../rng';
import { SOLO_PLAYER_COUNT } from '../rules';
import type { PlayerSetup, Question } from '../types';
import { createPotatoGame, type PotatoState } from './engine';

/** Stół ma zawsze tyle miejsc co w solo; wolne miejsca dostają boty. */
export const MULTIPLAYER_SEATS = SOLO_PLAYER_COUNT;

export interface MultiplayerHuman {
  /** Id gracza w pokoju (`p1`, `p2`…). */
  id: string;
  /** Nick z pokoju. */
  name: string;
}

export interface PotatoMultiplayerSetup {
  humans: readonly MultiplayerHuman[];
  questions: Question[];
  rng: Rng;
  /** Istniejące skórki botów: bot bez skórki nie wchodzi do gry. */
  availableSkinIds?: ReadonlySet<string>;
}

/**
 * Gra w pokoju: wszyscy ludzie z pokoju i boty na resztę miejsc. Ludzie siadają na losowych miejscach,
 * tak jak człowiek w solo. Liczba ludzi musi mieścić się w stole.
 */
export function createPotatoMultiplayerGame({ humans, questions, rng, availableSkinIds }: PotatoMultiplayerSetup): PotatoState {
  if (humans.length < 1 || humans.length > MULTIPLAYER_SEATS) {
    throw new Error(`Ludzi przy stole: ${humans.length}, a miejsc ${MULTIPLAYER_SEATS}`);
  }
  const bots: PlayerSetup[] = pickOpponents(rng, MULTIPLAYER_SEATS - humans.length, availableSkinIds).map((profile) => ({
    id: profile.id,
    name: profile.name,
    isHuman: false,
    botId: profile.id,
  }));
  const players: PlayerSetup[] = [...bots];
  for (const human of humans) {
    players.splice(randomInt(rng, 0, players.length), 0, { id: human.id, name: human.name, isHuman: true });
  }
  return createPotatoGame({ players, deck: shuffle(rng, questions) });
}

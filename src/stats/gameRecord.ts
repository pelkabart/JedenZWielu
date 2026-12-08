import type { PotatoState } from '@/game/potato/engine';

/** Wynik lokalnego gracza z zakończonej gry. `null`, gdy gra jeszcze się nie skończyła albo gracza nie ma przy stole. */
export interface FinishedResult {
  place: number;
  points: number;
  players: number;
}

/**
 * Wynik tylko z migawki końcowej (`finished`). Miejsce bierze się z `ranking` tej samej migawki,
 * więc gość liczy je tak samo jak host.
 */
export function finishedResult(game: PotatoState, meId: string): FinishedResult | null {
  if (game.phase !== 'finished' || !game.ranking) return null;
  const me = game.players.find((player) => player.id === meId);
  const index = game.ranking.indexOf(meId);
  if (!me || index < 0) return null;
  return { place: index + 1, points: me.points, players: game.players.length };
}

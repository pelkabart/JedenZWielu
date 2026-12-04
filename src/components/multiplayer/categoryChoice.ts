import type { QuestionSet } from '@/categories/types';
import { DEFAULT_SET_ID } from '@/categories/types';

/**
 * Kategoria, która naprawdę pójdzie do gry. Wybrana zwykle jest na liście; jeśli ktoś ją usunął, wraca domyślna.
 * Lista pusta (jeszcze się nie wczytała) też daje domyślną.
 */
export function resolveSetId(sets: readonly QuestionSet[], chosen: string): string {
  if (sets.length === 0) return DEFAULT_SET_ID;
  if (sets.some((set) => set.id === chosen)) return chosen;
  return sets.some((set) => set.id === DEFAULT_SET_ID) ? DEFAULT_SET_ID : sets[0].id;
}

/** Następna kategoria z listy (po ostatniej wraca do pierwszej). Przy pustej liście zostaje bez zmian. */
export function nextSetId(sets: readonly QuestionSet[], current: string): string {
  if (sets.length === 0) return current;
  const index = sets.findIndex((set) => set.id === current);
  return sets[(index + 1) % sets.length].id;
}

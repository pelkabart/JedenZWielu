import type { QuestionSet } from '@/categories/types';
import { DEFAULT_SET_ID } from '@/categories/types';

import { difficultyOf, nextDifficulty, nextSetId, resolveSetId } from '../categoryChoice';

const set = (id: string, builtIn = false): QuestionSet =>
  ({ id, name: id, builtIn, questions: [] }) as unknown as QuestionSet;
const SETS = [set(DEFAULT_SET_ID, true), set('own-1'), set('own-2')];

describe('resolveSetId', () => {
  it('wybrana kategoria z listy zostaje', () => {
    expect(resolveSetId(SETS, 'own-2')).toBe('own-2');
  });

  it('usunięta kategoria wraca do domyślnej', () => {
    expect(resolveSetId(SETS, 'usunieta')).toBe(DEFAULT_SET_ID);
  });

  it('bez domyślnej na liście bierze pierwszą dostępną', () => {
    expect(resolveSetId([set('own-1'), set('own-2')], 'usunieta')).toBe('own-1');
  });

  it('pusta lista (jeszcze się nie wczytała) daje domyślną', () => {
    expect(resolveSetId([], 'own-1')).toBe(DEFAULT_SET_ID);
  });
});

describe('nextSetId', () => {
  it('przechodzi do następnej kategorii', () => {
    expect(nextSetId(SETS, DEFAULT_SET_ID)).toBe('own-1');
  });

  it('po ostatniej wraca do pierwszej', () => {
    expect(nextSetId(SETS, 'own-2')).toBe(DEFAULT_SET_ID);
  });

  it('pusta lista nie zmienia wyboru', () => {
    expect(nextSetId([], 'own-1')).toBe('own-1');
  });

  it('nieznany bieżący wybór zaczyna od pierwszej kategorii', () => {
    expect(nextSetId(SETS, 'usunieta')).toBe(DEFAULT_SET_ID);
  });
});

describe('poziom w pokoju', () => {
  it('brak albo nieznany poziom (starszy serwer) to „normalny”', () => {
    expect(difficultyOf(undefined)).toBe('normal');
    expect(difficultyOf('normal')).toBe('normal');
    expect(difficultyOf('expert')).toBe('expert');
  });

  it('przełączanie idzie po kolei i wraca do łatwego', () => {
    expect(nextDifficulty('easy')).toBe('normal');
    expect(nextDifficulty('normal')).toBe('expert');
    expect(nextDifficulty('expert')).toBe('easy');
    expect(nextDifficulty(undefined)).toBe('expert');
  });
});


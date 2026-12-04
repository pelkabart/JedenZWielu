import type { Skin, SkinCatalog } from '@/skins/catalog';

import { assignGameSkins, type SkinnedSeat } from '../gameSkins';

const frames = { normal: 1, smile: 1, 'closed-eyes': 1 } as const;
const skin = (id: string, pool: Skin['pool']): Skin => ({ id, pool, frames });
const CATALOG: SkinCatalog = {
  male: [skin('male/001', 'male')],
  female: [],
  player: [skin('player/001', 'player'), skin('player/002', 'player'), skin('player/003', 'player')],
  host: null,
};

const humans = (...ids: string[]): SkinnedSeat[] => ids.map((id) => ({ id, isHuman: true }));

describe('assignGameSkins: wybór gracza', () => {
  it('gracz dostaje skórkę, którą sam wybrał', () => {
    const skins = assignGameSkins(humans('p1', 'p2'), CATALOG, { p1: 'player/003', p2: null });
    expect(skins.p1?.id).toBe('player/003');
    expect(skins.p2?.id).toBe('player/001');
  });

  it('dwóch graczy z tą samą skórką: pierwszy dostaje ją, drugi kolejną wolną', () => {
    const skins = assignGameSkins(humans('p1', 'p2'), CATALOG, { p1: 'player/002', p2: 'player/002' });
    expect(skins.p1?.id).toBe('player/002');
    expect(skins.p2?.id).not.toBe('player/002');
    expect(skins.p2?.id).toBe('player/001');
  });

  it('nieznane id skórki wraca do puli', () => {
    const skins = assignGameSkins(humans('p1'), CATALOG, { p1: 'player/999' });
    expect(skins.p1?.id).toBe('player/001');
  });

  it('gracz bez wybranej skórki dostaje wolną z puli', () => {
    const skins = assignGameSkins(humans('p1', 'p2'), CATALOG, { p1: 'player/002' });
    expect(skins.p2?.id).toBe('player/001');
  });

  it('bez wyborów wszyscy dostają skórki po kolei (jak wcześniej)', () => {
    const skins = assignGameSkins(humans('p1', 'p2', 'p3'), CATALOG);
    expect([skins.p1?.id, skins.p2?.id, skins.p3?.id]).toEqual(['player/001', 'player/002', 'player/003']);
  });

  it('więcej graczy niż skórek: pula zapętla się, nikt nie zostaje bez postaci', () => {
    const skins = assignGameSkins(humans('p1', 'p2', 'p3', 'p4'), CATALOG);
    expect(skins.p4?.id).toBe('player/001');
  });

  it('boty dostają swoje stałe skórki, ludzie nie zabierają im miejsca', () => {
    const seats: SkinnedSeat[] = [{ id: 'b1', isHuman: false, botId: 'krysia' }, { id: 'p1', isHuman: true }];
    const skins = assignGameSkins(seats, CATALOG, { p1: 'player/002' });
    expect(skins.p1?.id).toBe('player/002');
    expect('b1' in skins).toBe(true);
  });

  it('pusta pula graczy: nikt nie dostaje skórki od hosta', () => {
    const skins = assignGameSkins(humans('p1'), { ...CATALOG, player: [] }, { p1: 'player/001' });
    expect(skins.p1).toBeNull();
  });
});

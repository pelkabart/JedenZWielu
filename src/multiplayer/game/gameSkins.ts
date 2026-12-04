import { assignSkins, type SkinAssignment } from '@/skins/assignSkins';
import type { Skin, SkinCatalog } from '@/skins/catalog';

export interface SkinnedSeat {
  id: string;
  isHuman: boolean;
  botId?: string;
}

/** Id skórki na miejsce (`null` = rysunek zastępczy). To wysyła host, bo tylko on zna przydział. */
export type SkinIds = Record<string, string | null>;

/**
 * Skórki stołu multiplayer: boty mają stałe skórki z profilu, a ludzie dostają po kolei skórki z puli graczy,
 * żeby każdy miał inną postać. W solo człowiek ma jedną, więc tu nie ma czego ujednolicać.
 */
export function assignGameSkins(seats: readonly SkinnedSeat[], catalog: SkinCatalog): SkinAssignment {
  const assignment = assignSkins(seats, catalog, null);
  const pool = catalog.player;
  if (pool.length === 0) return assignment;
  let humanIndex = 0;
  for (const seat of seats) {
    if (!seat.isHuman) continue;
    assignment[seat.id] = pool[humanIndex % pool.length];
    humanIndex++;
  }
  return assignment;
}

export function skinIdsOf(assignment: SkinAssignment): SkinIds {
  const ids: SkinIds = {};
  for (const [id, skin] of Object.entries(assignment)) ids[id] = skin?.id ?? null;
  return ids;
}

/** Odtwarza przydział u klienta z jego katalogu. Nieznany identyfikator daje `null` (rysunek zastępczy), jak w solo. */
export function skinsFromIds(ids: SkinIds, catalog: SkinCatalog): SkinAssignment {
  const all: Skin[] = [...catalog.male, ...catalog.female, ...catalog.player];
  const byId = new Map(all.map((skin) => [skin.id, skin] as const));
  const assignment: SkinAssignment = {};
  for (const [id, skinId] of Object.entries(ids)) assignment[id] = skinId === null ? null : (byId.get(skinId) ?? null);
  return assignment;
}

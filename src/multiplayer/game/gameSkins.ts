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
 * Skórki stołu multiplayer: boty mają stałe skórki z profilu. Ludzie dostają skórkę, którą sami wybrali,
 * jeśli jest w puli i nikt przed nimi jej nie wziął. Reszta dostaje po kolei wolne skórki z puli,
 * a gdy pula się wyczerpie, wraca do kolejności (jak w solo, gdzie człowiek nie ma z kim się zderzyć).
 * `preferences`: id gracza → id wybranej skórki (`null` albo brak = bez wyboru).
 */
export function assignGameSkins(
  seats: readonly SkinnedSeat[],
  catalog: SkinCatalog,
  preferences: Readonly<Record<string, string | null | undefined>> = {},
): SkinAssignment {
  const assignment = assignSkins(seats, catalog, null);
  const pool = catalog.player;
  if (pool.length === 0) return assignment;
  const humans = seats.filter((seat) => seat.isHuman);
  const taken = new Set<string>();

  // Najpierw wybory graczy, każdy tylko raz.
  const unpicked: string[] = [];
  for (const human of humans) {
    const wanted = preferences[human.id];
    const skin = wanted ? pool.find((s) => s.id === wanted && !taken.has(s.id)) : undefined;
    if (skin) {
      assignment[human.id] = skin;
      taken.add(skin.id);
    } else {
      unpicked.push(human.id);
    }
  }

  // Reszta po kolei z wolnych skórek.
  const free = pool.filter((s) => !taken.has(s.id));
  unpicked.forEach((id, index) => {
    assignment[id] = free.length > 0 ? free[index % free.length] : pool[index % pool.length];
  });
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

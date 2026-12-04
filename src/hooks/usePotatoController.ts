import { useState, useSyncExternalStore } from 'react';

import { frameKey, HOST_LOAD_ID, LoadingGate } from '@/components/potato/loadingGate';
import { BOT_PROFILES } from '@/game/bots/profiles';
import { createRng } from '@/game/rng';
import { PotatoController } from '@/game/potato/controller/PotatoController';
import { createPotatoSoloGame } from '@/game/potato/solo';
import type { Difficulty, Question } from '@/game/types';
import { createLogger } from '@/lib/log';
import { assignSkins, availableBotSkins } from '@/skins/assignSkins';
import { skinSelectionStore } from '@/skins/selection';
import { EXPRESSIONS } from '@/skins/catalog';
import { skinCatalog } from '@/skins/skinAssets';

import { useNarratedGame } from './useNarratedGame';

const log = createLogger('gra-solo');

/**
 * Gra solo w nowych zasadach (rundy 1–4) na pytaniach wybranej kategorii.
 * Gra rusza dopiero po ekranie ładowania (skórki i lektor). Zegary zatrzymują się przy odmontowaniu ekranu.
 */
export function usePotatoController(difficulty: Difficulty, questions: Question[]) {
  const [{ controller, skins, gate }] = useState(() => {
    const seed = Date.now();
    const rng = createRng(seed);
    const availableSkinIds = availableBotSkins(skinCatalog);
    const game = createPotatoSoloGame({ humanName: 'Ty', questions, rng, availableSkinIds });
    // Ziarno pozwala odtworzyć dokładnie tę samą grę, jeśli na telefonie wyjdzie błąd.
    log.info('Nowa gra w rundach', {
      seed,
      difficulty,
      questions: questions.length,
      players: game.players.map((p) => p.id),
      botsWithSkin: BOT_PROFILES.filter((p) => availableSkinIds.has(p.skinId)).length,
    });
    const skins = assignSkins(game.players, skinCatalog, skinSelectionStore.getSelected()?.id ?? null);
    // Ekran ładowania czeka na wszystkie klatki postaci przy stole i prowadzącego.
    const owners = [...game.players.filter((p) => skins[p.id]).map((p) => p.id), ...(skinCatalog.host ? [HOST_LOAD_ID] : [])];
    const gate = new LoadingGate(owners.flatMap((id) => EXPRESSIONS.map((frame) => frameKey(id, frame))));
    return { controller: new PotatoController({ game, difficulty, rng }), skins, gate };
  });

  const { silenceHost } = useNarratedGame(controller, gate);
  const view = useSyncExternalStore(controller.subscribe, controller.getView);
  const loading = useSyncExternalStore(gate.subscribe, gate.getState);
  return { controller, view, skins, silenceHost, loading, onFrameLoad: gate.imageLoaded };
}

import { useEffect, useRef } from 'react';

import type { LoadingGate } from '@/components/potato/loadingGate';
import type { PotatoController } from '@/game/potato/controller/PotatoController';
import { createLogger } from '@/lib/log';
import { PotatoNarrator } from '@/narration/PotatoNarrator';
import { createSherpaVoice, prepareVoice } from '@/narration/sherpaVoice';

const log = createLogger('lektor');

/**
 * Lektor czyta grę na telefonie, który ją prowadzi. Sterownik rusza dopiero, gdy bramka ładowania
 * zgłosi gotowość (skórki i głos). Zegary zatrzymują się przy odmontowaniu.
 * Zwraca `silenceHost`, którym ekran wycisza lektora, gdy gracz zaczyna mówić.
 */
export function useNarratedGame(controller: PotatoController, gate: LoadingGate) {
  const narratorRef = useRef<PotatoNarrator | null>(null);

  useEffect(() => {
    let narrator: PotatoNarrator | null = null;
    try {
      narrator = new PotatoNarrator(controller, createSherpaVoice());
    } catch (error) {
      // Bez głosu da się grać, tylko cicho.
      log.error('Nie udało się uruchomić lektora', { error: error instanceof Error ? error.message : String(error) });
    }
    narratorRef.current = narrator;
    void prepareVoice()
      .catch(() => false)
      .then(() => gate.voiceReady());
    // Sterownik rusza dopiero po ekranie ładowania (bramka zgłasza gotowość raz).
    const startWhenReady = () => {
      if (gate.getState().ready) controller.start();
    };
    const unsubscribe = gate.subscribe(startWhenReady);
    gate.start();
    startWhenReady();
    return () => {
      unsubscribe();
      gate.stop();
      narratorRef.current = null;
      controller.stop();
      narrator?.dispose();
    };
  }, [controller, gate]);

  return { silenceHost: () => narratorRef.current?.silence() };
}

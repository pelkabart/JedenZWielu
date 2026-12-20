import { useEffect, useRef } from 'react';

import type { PotatoView } from '@/game/potato/controller/PotatoController';
import { createLogger } from '@/lib/log';
import type { RemoteGame } from '@/multiplayer/game/remoteGame';
import { PotatoNarrator, type PotatoSource } from '@/narration/PotatoNarrator';
import { createSherpaVoice, prepareVoice } from '@/narration/sherpaVoice';

const log = createLogger('lektor');

/** Lektor gościa czyta widok z `RemoteGame` (migawki), bez sterownika i bez wstrzymywania gry. */
export function guestNarrationSource(remote: RemoteGame): PotatoSource {
  return {
    subscribe: remote.subscribe,
    getView: () => remote.getView() as PotatoView,
    setSpeaking: () => {},
  };
}

/**
 * Gość też słyszy prowadzącego: lektor czyta widok z ostatniej migawki na jego telefonie.
 * Sterownika tu nie ma, więc lektor nie wstrzymuje gry (to robi host). Głos ładuje się najpierw,
 * potem lektor zaczyna od bieżącej kwestii.
 */
export function useGuestNarrator(remote: RemoteGame): { silenceHost: () => void } {
  const narratorRef = useRef<PotatoNarrator | null>(null);

  useEffect(() => {
    let cancelled = false;
    let narrator: PotatoNarrator | null = null;
    void prepareVoice()
      .catch(() => false)
      .then(() => {
        if (cancelled) return;
        try {
          narrator = new PotatoNarrator(guestNarrationSource(remote), createSherpaVoice());
          narratorRef.current = narrator;
        } catch (error) {
          // Bez głosu gość dalej gra, tylko cicho.
          log.error('Nie udało się uruchomić lektora u gościa', { error: error instanceof Error ? error.message : String(error) });
        }
      });
    return () => {
      cancelled = true;
      narratorRef.current = null;
      narrator?.dispose();
    };
  }, [remote]);

  return { silenceHost: () => narratorRef.current?.silence() };
}

import { useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { questionSetStore } from '@/categories/questionSets';
import { frameKey, HOST_LOAD_ID, LoadingGate, type LoadingState } from '@/components/potato/loadingGate';
import { PotatoBoard } from '@/components/potato/PotatoBoard';
import { colors } from '@/constants/theme';
import { useNarratedGame } from '@/hooks/useNarratedGame';
import { createLogger } from '@/lib/log';
import { MULTIPLAYER_DIFFICULTY } from '@/multiplayer/game/multiplayerGame';
import { skinsFromIds } from '@/multiplayer/game/gameSkins';
import { multiplayerGame, roomClient } from '@/multiplayer/roomStore';
import type { RoomView } from '@/multiplayer/protocol';
import { availableBotSkins, type SkinAssignment } from '@/skins/assignSkins';
import { EXPRESSIONS } from '@/skins/catalog';
import { skinCatalog } from '@/skins/skinAssets';

const log = createLogger('multiplayer-gra');
const READY: LoadingState = { progress: 1, ready: true };
const NOOP = () => {};

const leaveRoom = () => roomClient.leave();

/**
 * Prowadzący: na jego telefonie działa gra (boty, tury, lektor). Ekran ładowania czeka na skórki i głos
 * tak jak w solo. Wyjście albo koniec gry odsyła wszystkich do poczekalni.
 */
function HostBoard({ room, youId, setId }: { room: RoomView; youId: string; setId: string }) {
  const [{ host, gate }] = useState(() => {
    const questions = questionSetStore.questionsForSet(setId);
    log.info('Start gry w pokoju', { setId, questions: questions.length, players: room.players.length });
    const host = multiplayerGame.beginHost({
      humans: room.players.map((p) => ({ id: p.id, name: p.nick })),
      questions,
      catalog: skinCatalog,
      availableSkinIds: availableBotSkins(skinCatalog),
      skinPreferences: Object.fromEntries(room.players.map((p) => [p.id, p.skinId ?? null])),
    });
    const owners = Object.entries(host.skins)
      .filter(([, skin]) => skin)
      .map(([id]) => id);
    const withHost = skinCatalog.host ? [...owners, HOST_LOAD_ID] : owners;
    return { host, gate: new LoadingGate(withHost.flatMap((id) => EXPRESSIONS.map((frame) => frameKey(id, frame)))) };
  });

  const { silenceHost } = useNarratedGame(host.controller, gate);
  const view = useSyncExternalStore(host.controller.subscribe, host.controller.getView);
  const loading = useSyncExternalStore(gate.subscribe, gate.getState);

  return (
    <PotatoBoard
      source={{
        controls: host.controller,
        view,
        skins: host.skins,
        meId: youId,
        isHost: true,
        silenceHost,
        loading,
        onFrameLoad: gate.imageLoaded,
      }}
      difficulty={MULTIPLAYER_DIFFICULTY}
      multiplayer
      onPlayAgain={() => roomClient.endGame()}
      onExit={leaveRoom}
    />
  );
}

/** Gość: sam nic nie liczy, tylko pokazuje migawki hosta i wysyła swoje akcje. */
function GuestBoard({ youId }: { youId: string }) {
  const remote = multiplayerGame.ensureRemote();
  const view = useSyncExternalStore(remote.subscribe, remote.getView);
  if (view === null) {
    return (
      <View style={styles.waiting}>
        <Text style={styles.waitingText}>Czekamy, aż prowadzący zacznie grę…</Text>
      </View>
    );
  }
  const skins: SkinAssignment = skinsFromIds(remote.getSkinIds(), skinCatalog);
  return (
    <PotatoBoard
      source={{ controls: remote, view, skins, meId: youId, isHost: false, silenceHost: NOOP, loading: READY, onFrameLoad: NOOP }}
      difficulty={MULTIPLAYER_DIFFICULTY}
      multiplayer
      onExit={leaveRoom}
    />
  );
}

/** Gra w pokoju, w miejscu poczekalni (lobby zostaje na ekranie, więc nie zrywa połączenia przy nawigacji). */
export function MultiplayerBoard({ room, youId, setId }: { room: RoomView; youId: string; setId: string }) {
  const isHost = room.players.find((p) => p.host)?.id === youId;
  return isHost ? <HostBoard room={room} youId={youId} setId={setId} /> : <GuestBoard youId={youId} />;
}

const styles = StyleSheet.create({
  waiting: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  waitingText: {
    color: colors.sky,
    fontSize: 16,
    fontWeight: '800',
  },
});

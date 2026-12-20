import { useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { questionSetStore } from '@/categories/questionSets';
import type { HostGame } from '@/multiplayer/game/hostGame';
import { frameKey, HOST_LOAD_ID, LoadingGate, type LoadingState } from '@/components/potato/loadingGate';
import { PotatoBoard } from '@/components/potato/PotatoBoard';
import { colors } from '@/constants/theme';
import { useGuestNarrator } from '@/hooks/useGuestNarrator';
import { useNarratedGame } from '@/hooks/useNarratedGame';
import type { PotatoView } from '@/game/potato/controller/PotatoController';
import type { RemoteGame } from '@/multiplayer/game/remoteGame';
import { createLogger } from '@/lib/log';
import { skinsFromIds } from '@/multiplayer/game/gameSkins';
import { multiplayerGame, roomClient } from '@/multiplayer/roomStore';
import type { RoomView } from '@/multiplayer/protocol';
import { difficultyOf } from '@/components/multiplayer/categoryChoice';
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
type BoardProps = { room: RoomView; youId: string; setId: string; reconnecting: boolean };

/**
 * Prowadzący. Nowy host po wyjściu poprzedniego wznawia grę z ostatniej migawki (przejęcie), a zwykły start
 * tworzy nową. Gdy pytań nie da się odtworzyć, gra się kończy.
 */
function prepareHost(room: RoomView, setId: string): HostGame | null {
  const difficulty = difficultyOf(room.difficulty);
  const existing = multiplayerGame.getHost();
  if (existing) return existing;
  if (multiplayerGame.canResume()) {
    const set = questionSetStore.getSets().find((candidate) => candidate.name === room.category);
    const questions = set ? questionSetStore.questionsForSet(set.id) : [];
    log.info('Przejęcie prowadzenia', { players: room.players.length, difficulty });
    return multiplayerGame.takeOver({ questions, difficulty, catalog: skinCatalog });
  }
  const questions = questionSetStore.questionsForSet(setId);
  log.info('Start gry w pokoju', { setId, questions: questions.length, players: room.players.length, difficulty });
  return multiplayerGame.beginHost({
    humans: room.players.map((p) => ({ id: p.id, name: p.nick })),
    difficulty,
    questions,
    catalog: skinCatalog,
    availableSkinIds: availableBotSkins(skinCatalog),
    skinPreferences: Object.fromEntries(room.players.map((p) => [p.id, p.skinId ?? null])),
  });
}

/** Przejęcia nie da się zrobić (inne pytania niż u poprzedniego prowadzącego): kończymy grę. */
function CannotResume() {
  useEffect(() => {
    log.warn('Nie da się wznowić gry, kończę ją');
    roomClient.endGame();
  }, []);
  return (
    <View style={styles.waiting}>
      <Text style={styles.waitingText}>Nie udało się wznowić gry. Wracamy do poczekalni…</Text>
    </View>
  );
}

function HostBoard({ room, youId, setId, reconnecting }: BoardProps) {
  const [prepared] = useState(() => {
    const host = prepareHost(room, setId);
    if (!host) return null;
    const owners = Object.entries(host.skins)
      .filter(([, skin]) => skin)
      .map(([id]) => id);
    const withHost = skinCatalog.host ? [...owners, HOST_LOAD_ID] : owners;
    return { host, gate: new LoadingGate(withHost.flatMap((id) => EXPRESSIONS.map((frame) => frameKey(id, frame)))) };
  });
  if (!prepared) return <CannotResume />;
  return <HostPlay room={room} youId={youId} reconnecting={reconnecting} host={prepared.host} gate={prepared.gate} />;
}

function HostPlay({
  room,
  youId,
  reconnecting,
  host,
  gate,
}: Omit<BoardProps, 'setId'> & { host: HostGame; gate: LoadingGate }) {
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
      difficulty={difficultyOf(room.difficulty)}
      multiplayer
      categoryName={room.category}
      reconnecting={reconnecting}
      onPlayAgain={() => roomClient.endGame()}
      onExit={leaveRoom}
    />
  );
}

/** Gość: sam nic nie liczy, tylko pokazuje migawki hosta i wysyła swoje akcje. */
function GuestBoard({ youId, room, reconnecting }: Omit<BoardProps, 'setId'>) {
  const remote = multiplayerGame.ensureRemote();
  const view = useSyncExternalStore(remote.subscribe, remote.getView);
  if (view === null) {
    return (
      <View style={styles.waiting}>
        <Text style={styles.waitingText}>Czekamy, aż prowadzący zacznie grę…</Text>
      </View>
    );
  }
  return <GuestPlay remote={remote} view={view} youId={youId} room={room} reconnecting={reconnecting} />;
}

/** Osobny komponent, bo lektor gościa potrzebuje już pierwszej migawki. */
function GuestPlay({
  remote,
  view,
  youId,
  room,
  reconnecting,
}: Omit<BoardProps, 'setId'> & { remote: RemoteGame; view: PotatoView }) {
  const { silenceHost } = useGuestNarrator(remote);
  const skins: SkinAssignment = skinsFromIds(remote.getSkinIds(), skinCatalog);
  return (
    <PotatoBoard
      source={{ controls: remote, view, skins, meId: youId, isHost: false, silenceHost, loading: READY, onFrameLoad: NOOP }}
      difficulty={difficultyOf(room.difficulty)}
      multiplayer
      categoryName={room.category}
      reconnecting={reconnecting}
      onExit={leaveRoom}
    />
  );
}

/** Gra w pokoju, w miejscu poczekalni (lobby zostaje na ekranie, więc nie zrywa połączenia przy nawigacji). */
export function MultiplayerBoard(props: BoardProps) {
  const isHost = props.room.players.find((p) => p.host)?.id === props.youId;
  return isHost ? <HostBoard {...props} /> : <GuestBoard {...props} />;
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

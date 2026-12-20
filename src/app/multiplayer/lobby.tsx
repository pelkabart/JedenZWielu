import { router, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useQuestionSets } from '@/hooks/useQuestionSets';
import { useSelectedSkin } from '@/hooks/useSelectedSkin';
import { BackButton } from '@/components/home/BackButton';
import { CartoonBackground } from '@/components/home/CartoonBackground';
import { MenuButton } from '@/components/home/MenuButton';
import { MultiplayerBoard } from '@/components/multiplayer/MultiplayerBoard';
import { difficultyOf, nextDifficulty, nextSetId, resolveSetId } from '@/components/multiplayer/categoryChoice';
import type { Difficulty } from '@/game/types';
import { PlayerSlots } from '@/components/multiplayer/PlayerSlots';
import { colors } from '@/constants/theme';
import { DEFAULT_SET_ID } from '@/categories/types';
import { MAX_PLAYERS, MIN_PLAYERS_TO_START } from '@/multiplayer/protocol';
import { messageForGameEnd } from '@/multiplayer/RoomClient';
import { roomClient } from '@/multiplayer/roomStore';
import { prepareVoice } from '@/narration/sherpaVoice';

const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: 'Łatwy',
  normal: 'Normalny',
  expert: 'Ekspert',
};

export default function LobbyScreen() {
  const navigation = useNavigation();
  // Ostatni stan inny niż „idle”. Po wyjściu ekran zostaje taki, jaki był, aż zniknie: przerysowanie
  // ekranu w trakcie odpinania wywracało Fabric (`addViewAt: View already has a parent`, zob. 7.76).
  const [state, setState] = useState(roomClient.getState);
  const insets = useSafeAreaInsets();

  // Głos ładuje się już w poczekalni, u każdego gracza: wtedy lektor na wszystkich telefonach
  // zaczyna razem z hostem, a nie dopiero po wczytaniu modelu przy pierwszej migawce.
  useEffect(() => {
    void prepareVoice();
  }, []);

  useEffect(() => {
    let removing = false;
    const sync = () => {
      if (removing) return;
      const next = roomClient.getState();
      // Ekran bez połączenia („Wyjdź”, otwarcie bezpośrednio) wraca do wyboru.
      if (next.status === 'idle') {
        removing = true;
        router.replace('/multiplayer');
      } else {
        setState(next);
      }
    };
    sync();
    const unsubscribe = roomClient.subscribe(sync);
    // Każde wyjście z poczekalni (strzałka, systemowe „wstecz”) zwalnia miejsce w pokoju. Ekran już znika,
    // więc ani nie przerysowujemy go, ani nie nawigujemy drugi raz.
    const unlisten = navigation.addListener('beforeRemove', () => {
      removing = true;
      roomClient.leave();
    });
    return () => {
      unsubscribe();
      unlisten();
    };
  }, [navigation]);

  // Kategoria i postać: prowadzący wybiera kategorię, a każdy gracz wysyła swoją postać do pokoju.
  const sets = useQuestionSets();
  const [chosenSetId, setChosenSetId] = useState(DEFAULT_SET_ID);
  const setId = resolveSetId(sets, chosenSetId);
  const skinId = useSelectedSkin()?.id ?? null;
  const inRoom = state.status === 'in-room';
  const isHost = state.status === 'in-room' && state.room.players.find((p) => p.host)?.id === state.youId;
  useEffect(() => {
    if (inRoom) roomClient.setSkin(skinId);
  }, [inRoom, skinId]);
  // Goście widzą kategorię z pokoju; prowadzący wysyła ją po każdej zmianie w poczekalni.
  const setName = sets.find((set) => set.id === setId)?.name;
  useEffect(() => {
    if (isHost && setName) roomClient.setCategory(setName);
  }, [isHost, setName]);

  // Gra w toku zajmuje cały ekran; nie zmieniamy trasy, bo odmontowanie poczekalni zamknęłoby połączenie.
  // Podczas powrotu po zerwaniu plansza zostaje, a nad nią pokazujemy informację.
  if ((state.status === 'in-room' || state.status === 'reconnecting') && state.room.started) {
    return (
      <MultiplayerBoard
        room={state.room}
        youId={state.youId}
        setId={setId}
        reconnecting={state.status === 'reconnecting'}
      />
    );
  }

  const difficulty = state.status === 'in-room' ? difficultyOf(state.room.difficulty) : 'normal';
  const enoughPlayers = state.status === 'in-room' && state.room.players.length >= MIN_PLAYERS_TO_START;

  return (
    <View style={styles.container}>
      <CartoonBackground />
      <BackButton to="/multiplayer" />

      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 24 }]}>
        {state.status === 'connecting' && (
          <>
            <ActivityIndicator size="large" color={colors.starYellow} />
            <Text style={styles.info}>{state.action === 'create' ? 'Tworzę pokój…' : 'Dołączam…'}</Text>
          </>
        )}

        {state.status === 'error' && (
          <>
            <Text style={styles.title}>Ups!</Text>
            <Text style={styles.error}>{state.message}</Text>
            <MenuButton
              label="Wróć"
              color={colors.solo}
              baseColor={colors.soloBase}
              width={220}
              onPress={() => router.replace('/multiplayer')}
            />
          </>
        )}

        {state.status === 'in-room' && (
          <>
            <View style={styles.header}>
              <Text style={styles.codeLabel}>Kod pokoju</Text>
              <Text style={styles.code} accessibilityLabel={`Kod pokoju ${state.room.code.split('').join(' ')}`}>
                {state.room.code}
              </Text>
              <Text style={styles.info}>
                Podaj ten kod znajomym · {state.room.players.length}/{MAX_PLAYERS} graczy
              </Text>
            </View>
            <PlayerSlots players={state.room.players} youId={state.youId} maxPlayers={MAX_PLAYERS} />
            {state.endedBy && !isHost && <Text style={styles.info}>{messageForGameEnd(state.endedBy)}</Text>}
            {isHost ? (
              <>
                <MenuButton
                  label={`Kategoria: ${setName ?? '…'}`}
                  color={colors.categories}
                  baseColor={colors.categoriesBase}
                  width={260}
                  disabled={sets.length === 0}
                  onPress={() => setChosenSetId(nextSetId(sets, setId))}
                />
                <MenuButton
                  label={`Poziom: ${DIFFICULTY_LABEL[difficulty]}`}
                  color={colors.categories}
                  baseColor={colors.categoriesBase}
                  width={260}
                  onPress={() => roomClient.setDifficulty(nextDifficulty(difficulty))}
                />
                <MenuButton
                  label="Zagraj"
                  color={colors.solo}
                  baseColor={colors.soloBase}
                  width={220}
                  disabled={!enoughPlayers}
                  onPress={() => roomClient.startGame()}
                />
                {!enoughPlayers && <Text style={styles.info}>Czekamy na drugiego gracza, żeby zacząć.</Text>}
              </>
            ) : (
              <>
                <Text style={styles.info}>Kategoria: {state.room.category ?? 'prowadzący jeszcze nie wybrał'}</Text>
                <Text style={styles.info}>Poziom: {DIFFICULTY_LABEL[difficulty]}</Text>
                <Text style={styles.info}>Czekamy, aż prowadzący zacznie grę.</Text>
              </>
            )}
            <MenuButton label="Wyjdź" color={colors.extras} baseColor={colors.extrasBase} width={200} onPress={() => roomClient.leave()} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.navy,
  },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 80,
  },
  header: {
    alignItems: 'center',
  },
  title: {
    color: colors.white,
    fontSize: 36,
    fontWeight: '900',
    textShadowColor: colors.outline,
    textShadowOffset: { width: 0, height: 4 },
    textShadowRadius: 1,
  },
  codeLabel: {
    color: colors.starYellow,
    fontSize: 15,
    fontWeight: '900',
  },
  code: {
    color: colors.white,
    fontSize: 48,
    fontWeight: '900',
    letterSpacing: 10,
    textShadowColor: colors.outline,
    textShadowOffset: { width: 0, height: 4 },
    textShadowRadius: 1,
  },
  info: {
    color: colors.sky,
    fontSize: 15,
    fontWeight: '700',
  },
  error: {
    color: colors.danger,
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
    maxWidth: 480,
  },
});

import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { AppState, BackHandler, Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CartoonBackground } from '@/components/home/CartoonBackground';
import { MenuButton } from '@/components/home/MenuButton';
import { LoadingScreen } from '@/components/potato/LoadingScreen';
import { frameKey, HOST_LOAD_ID, type LoadingState } from '@/components/potato/loadingGate';
import { blindModeOn, bonusFor, lampCount, SEAT_COLORS, shieldBurstText, shieldLostBy, shownLives, shownQuestion, spotlightId } from '@/components/potato/gameDisplay';
import { MultiplierBadge, MultiplierBurst, ShieldBurst } from '@/components/potato/MultiplierBadge';
import { PickCountdown } from '@/components/potato/PickCountdown';
import { Scoreboard } from '@/components/potato/Scoreboard';
import { AnswerPanel } from '@/components/solo/AnswerPanel';
import { answerLayout, KEYBOARD_GAP } from '@/components/solo/answerLayout';
import { Host } from '@/components/solo/Host';
import { Podium, type PodiumBubble } from '@/components/solo/Podium';
import { QuestionCard } from '@/components/solo/QuestionCard';
import { TimerBar } from '@/components/solo/TimerBar';
import { colors } from '@/constants/theme';
import type { PotatoController, PotatoOverlay, PotatoView } from '@/game/potato/controller/PotatoController';
import { activePlayers, endedEarly, POTATO, type PotatoPlayer } from '@/game/potato/engine';
import { PHASE_RULE, PHASE_TITLE } from '@/game/potato/texts';
import { DIFFICULTY_PRESETS } from '@/game/rules';
import type { Difficulty, PlayerState } from '@/game/types';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useRecordFinishedGame } from '@/stats/useRecordFinishedGame';
import { setGameMusicDucked, startGameMusic, stopGameMusic } from '@/audio/gameMusic';
import type { SkinAssignment } from '@/skins/assignSkins';

/** Przesunięcie pulpitów w pionie — układają się w łuk. */
const ARC = [16, 6, 0, 6, 16];
const PODIUM_GAP = 22;
/** Szerokość pulpitu wg miejsca: skrajne największe, środkowy najmniejszy (efekt perspektywy). */
const SEAT_SCALE = [1, 0.92, 0.84, 0.92, 1];

/** Co plansza wywołuje w grze. Solo daje sterownik, multiplayer gość wysyła akcje do hosta. */
export type PotatoControls = Pick<PotatoController, 'pick' | 'blindPass' | 'submitAnswer' | 'acceptRound' | 'pause' | 'unpause'>;

/** Wszystko, czego plansza potrzebuje od źródła gry (solo, host albo gość). */
export interface BoardSource {
  controls: PotatoControls;
  view: PotatoView;
  skins: SkinAssignment;
  /** Id gracza, za którego gramy na tym telefonie (`HUMAN_ID` w solo, id z pokoju w multiplayer). */
  meId: string;
  /** Prowadzi grę (w multiplayer: host). Od tego zależy opis wyjścia. */
  isHost: boolean;
  silenceHost: () => void;
  loading: LoadingState;
  onFrameLoad: (key: string) => void;
}

type Props = {
  source: BoardSource;
  difficulty: Difficulty;
  /** Gra w pokoju: nie ma wspólnej pauzy, a pytania i tury dzielą się między graczami. */
  multiplayer: boolean;
  /** Nazwa kategorii z pokoju (tylko multiplayer; solo ma ją w ekranie wyboru). */
  categoryName?: string | null;
  /** Połączenie zrywa się i wraca: plansza zostaje, a nad nią informacja. */
  reconnecting?: boolean;
  onPlayAgain?: () => void;
  onExit: () => void;
};

/** Pulpit pokazuje szanse (przechodzą z rundy 2 do sprintu) i punkty. */
function toPodium(p: PotatoPlayer, overlay: PotatoOverlay | null): PlayerState {
  return {
    id: p.id,
    name: p.name,
    isHuman: p.isHuman,
    botId: p.botId,
    seat: p.seat,
    lives: shownLives(p, overlay),
    score: p.points,
    eliminated: p.eliminated,
  };
}

function bubbleFor(view: PotatoView, id: string): PodiumBubble | null {
  const { overlay } = view;
  if (overlay?.kind === 'reveal' && overlay.playerId === id) {
    return { kind: 'answer', text: overlay.text, correct: overlay.correct };
  }
  return view.thinkingId === id ? { kind: 'thinking' } : null;
}

function hostLine(view: PotatoView, meId: string): string {
  const { overlay, awaitingPick, thinkingId, game } = view;
  if (overlay?.kind === 'finished') return endedEarly(game) ? 'Odpadasz. Koniec gry.' : 'Mamy zwycięzcę!';
  if (overlay?.kind === 'round') return PHASE_RULE[overlay.phase];
  if (overlay?.kind === 'reveal') {
    const player = game.players.find((p) => p.id === overlay.playerId);
    if (!overlay.correct) return `Niestety. Poprawna odpowiedź: ${overlay.correctAnswer}`;
    if (player?.id === meId) return 'Brawo, dobrze!';
    return `Dobrze, ${player?.name ?? ''}!`;
  }
  if (awaitingPick) {
    if (awaitingPick.chooserId === meId) return 'Komu przekazujesz pytanie?';
    const chooser = game.players.find((p) => p.id === awaitingPick.chooserId);
    return `Komu przekaże pytanie ${chooser?.name ?? 'gracz'}?`;
  }
  if (thinkingId) return 'Czekamy na odpowiedź…';
  return 'Gramy dalej.';
}

/** Plansza gry: stół, pytanie, odpowiedzi i nakładki. Nie wie, skąd przychodzą zdarzenia (solo, host czy gość). */
export function PotatoBoard({ source, difficulty, multiplayer, categoryName, reconnecting, onPlayAgain, onExit }: Props) {
  const { controls, view, skins, silenceHost, loading, onFrameLoad, meId, isHost } = source;
  useRecordFinishedGame({ game: view.game, meId, mode: multiplayer ? 'multiplayer' : 'solo', categoryName: categoryName ?? null, difficulty });
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  // Numer pytania, przy którym włączono odbicie w ciemno.
  const [blindArmedAt, setBlindArmedAt] = useState<number | null>(null);
  const [appActive, setAppActive] = useState(true);

  const { game, overlay, awaitingPick } = view;
  const phase = game.phase;
  const me = game.players.find((p) => p.id === meId)!;
  const isChooser = awaitingPick !== null && awaitingPick.chooserId === me.id;
  const humanTurn = overlay === null && awaitingPick === null && game.holderId === me.id && game.question !== null;
  const blindAvailable = humanTurn && phase === 'round1' && !me.blindPassUsed;
  const blindOn = blindModeOn(blindArmedAt, game.cursor, blindAvailable);
  const finished = overlay?.kind === 'finished';
  const shieldLoserId = shieldLostBy(overlay);
  const shieldLoser = game.players.find((p) => p.id === shieldLoserId) ?? null;

  const [exitAsked, setExitAsked] = useState(false);
  // Solo: karta pauzy. Multiplayer: karta „opuścić grę?” (pauzy tam nie ma).
  const exitCardOpen = multiplayer ? exitAsked : view.paused;

  /** X: w solo wstrzymuje grę i pyta, czy na pewno wyjść (po zakończeniu gry i w czasie ładowania wychodzi od razu). */
  const askExit = () => {
    if (finished || !loading.ready) {
      onExit();
      return;
    }
    if (!multiplayer) controls.pause();
    setExitAsked(true);
  };

  const stayInGame = () => {
    setExitAsked(false);
    if (!multiplayer) controls.unpause();
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (exitCardOpen) stayInGame();
      else askExit();
      return true;
    });
    return () => subscription.remove();
  });

  useEffect(() => {
    if (!humanTurn || view.paused) Keyboard.dismiss();
  }, [humanTurn, view.paused]);

  // Aplikacja w tle albo wygaszony ekran: gra staje, a po powrocie gracz widzi ekran pauzy.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
      if (state !== 'active') controls.pause();
    });
    return () => subscription.remove();
  }, [controls]);

  // Muzyka gry: gra razem z rozgrywką, pauzuje się z grą i w tle, a przy wyjściu się zatrzymuje.
  useEffect(() => {
    if (view.paused || !appActive) stopGameMusic();
    else startGameMusic();
  }, [view.paused, appActive]);

  useEffect(() => () => stopGameMusic(), []);

  // Lektor mówi: muzyka cichnie, żeby nie zagłuszać pytań.
  useEffect(() => {
    setGameMusicDucked(view.speaking);
  }, [view.speaking]);

  // Rozmiary liczone z ekranu, jak w grze z poprzednich zasad: prowadzący ma szerokość środkowego pulpitu.
  const usableWidth = width - insets.left - insets.right - 24;
  const usableHeight = height - insets.top - insets.bottom - 16;
  const scaleSum = SEAT_SCALE.reduce((sum, scale) => sum + scale, 0);
  const centerScale = SEAT_SCALE[Math.floor(SEAT_SCALE.length / 2)];
  const podiumUnit = Math.max(
    64,
    Math.min(
      (usableWidth - 24 - PODIUM_GAP * (SEAT_SCALE.length - 1)) / (scaleSum + 2 * centerScale),
      (usableHeight - 230) / 1.45,
      160,
    ),
  );
  const hostWidth = podiumUnit * centerScale;

  // Wskazanie należy tylko do gracza, który właśnie wygrał pytanie; reszta widzi tylko, kogo czekamy.
  const targets = awaitingPick
    ? isChooser
      ? activePlayers(game)
          .filter((p) => awaitingPick.allowSelf || p.id !== awaitingPick.chooserId)
          .map((p) => p.id)
      : []
    : blindOn
      ? activePlayers(game)
          .filter((p) => p.id !== me.id)
          .map((p) => p.id)
      : [];

  const onPickPlayer = (id: string) => {
    if (awaitingPick) {
      if (isChooser) controls.pick(id);
      return;
    }
    if (blindOn) {
      setBlindArmedAt(null);
      controls.blindPass(id);
    }
  };

  const answering = answerLayout({ windowHeight: height, keyboardHeight, safeTop: insets.top });
  const choices = game.question && view.choices?.questionId === game.question.id ? view.choices.options : null;
  const difficultyLabel = DIFFICULTY_PRESETS[difficulty].label;
  const chooserName = game.players.find((p) => p.id === awaitingPick?.chooserId)?.name ?? '';

  return (
    <View style={styles.container}>
      <CartoonBackground />

      <View style={[styles.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
        {!(humanTurn && answering.keyboardOpen) && (
          <View style={styles.topBar}>
            <Pressable
              onPress={askExit}
              accessibilityRole="button"
              accessibilityLabel="Przerwij grę"
              hitSlop={10}
              style={({ pressed }) => [styles.exit, pressed && styles.exitPressed]}
            >
              <Ionicons name="close" size={22} color={colors.outline} />
            </Pressable>
            {!multiplayer && (
              <Pressable
                onPress={() => controls.pause()}
                disabled={finished}
                accessibilityRole="button"
                accessibilityLabel="Pauza"
                hitSlop={10}
                style={({ pressed }) => [styles.exit, pressed && styles.exitPressed]}
              >
                <Ionicons name="pause" size={20} color={colors.outline} />
              </Pressable>
            )}
            <Text style={styles.phase}>{PHASE_TITLE[phase]}</Text>
            <Text style={styles.meta}>
              {[categoryName, difficultyLabel].filter(Boolean).join(' · ')}
            </Text>
            {reconnecting && <Text style={styles.meta}>Łączę ponownie…</Text>}
            {phase === 'round2' && overlay?.kind !== 'round' && <MultiplierBadge multiplier={game.multiplier} />}
          </View>
        )}

        {phase === 'sprint' && view.sprintEndsAt !== null && !(humanTurn && answering.keyboardOpen) && (
          <TimerBar deadline={view.sprintEndsAt} totalMs={POTATO.sprintMs} paused={view.paused} />
        )}

        <View style={styles.stage}>
          <View style={[styles.hostSlot, { width: hostWidth }]}>
            <Host
              line={hostLine(view, me.id)}
              width={hostWidth}
              smiling={(overlay?.kind === 'finished' && !endedEarly(game)) || awaitingPick !== null || (overlay?.kind === 'reveal' && overlay.correct)}
              onFrameLoad={(frame) => onFrameLoad(frameKey(HOST_LOAD_ID, frame))}
            />
          </View>

          <View style={styles.main}>
            {humanTurn && game.question ? (
              <View
                style={
                  answering.keyboardOpen
                    ? [styles.aboveKeyboard, { top: insets.top + KEYBOARD_GAP, bottom: answering.bottom, left: insets.left + 12, right: insets.right + 12 }]
                    : undefined
                }
              >
                <AnswerPanel
                  key={`${game.question.id}-${game.cursor}`}
                  question={game.question}
                  deadline={view.deadline}
                  totalMs={view.timerMs}
                  paused={view.paused}
                  compact={answering.compact}
                  choices={choices}
                  onSubmit={(text) => controls.submitAnswer(text)}
                  onListening={(listening) => {
                    if (listening) silenceHost();
                  }}
                />
              </View>
            ) : (
              <QuestionCard
                question={shownQuestion(overlay, game.question, awaitingPick !== null)}
                deadline={view.deadline}
                totalMs={view.timerMs}
                paused={view.paused}
              />
            )}

            <View style={[styles.podiums, { paddingHorizontal: hostWidth + 12, paddingTop: 36 + usableHeight * 0.07 }]}>
              {game.players.map((player) => (
                <View key={player.id} style={{ transform: [{ translateY: ARC[player.seat] ?? 0 }] }}>
                  <Podium
                    player={toPodium(player, overlay)}
                    skin={skins[player.id] ?? null}
                    color={SEAT_COLORS[player.seat % SEAT_COLORS.length]}
                    width={podiumUnit * (SEAT_SCALE[player.seat] ?? 1)}
                    highlighted={spotlightId(overlay, game.holderId) === player.id}
                    selectable={targets.includes(player.id)}
                    showScore={phase === 'sprint' || phase === 'duel' || phase === 'finished'}
                    bubble={bubbleFor(view, player.id)}
                    lamps={lampCount(phase)}
                    shield={player.shield}
                    bonus={bonusFor(game, overlay, player.id)}
                    onFrameLoad={(frame) => onFrameLoad(frameKey(player.id, frame))}
                    onPress={() => onPickPlayer(player.id)}
                  />
                </View>
              ))}
            </View>

            <View style={styles.actions}>
              {awaitingPick ? (
                <>
                  <PickCountdown deadline={view.deadline} totalMs={view.timerMs} paused={view.paused} />
                  {isChooser ? (
                    <>
                      <Text style={styles.hint}>{awaitingPick.allowSelf ? 'Wskaż rywala albo weź pytanie. Po czasie odpowie losowy rywal.' : 'Dotknij gracza, którego wybierasz'}</Text>
                      {awaitingPick.allowSelf && (
                        <MenuButton label="Biorę na siebie" color={colors.solo} baseColor={colors.soloBase} width={200} onPress={() => controls.pick(me.id)} />
                      )}
                    </>
                  ) : (
                    <Text style={styles.hint}>{`Czeka na wybór: ${chooserName}`}</Text>
                  )}
                </>
              ) : blindOn ? (
                <>
                  <Text style={styles.hint}>Dotknij, komu odbijasz pytanie</Text>
                  <MenuButton label="Anuluj" color={colors.multi} baseColor={colors.multiBase} width={160} onPress={() => setBlindArmedAt(null)} />
                </>
              ) : blindAvailable ? (
                <MenuButton label="Odbicie w ciemno" color={colors.multi} baseColor={colors.multiBase} width={220} onPress={() => setBlindArmedAt(game.cursor)} />
              ) : null}
            </View>
          </View>
        </View>
      </View>

      {phase === 'round2' && <MultiplierBurst multiplier={game.multiplier} suppress={shieldLoser !== null} />}
      {(phase === 'round2' || phase === 'sprint') && <ShieldBurst text={shieldLoser ? shieldBurstText(shieldLoser) : null} eventKey={shieldLoser ? game.cursor : null} />}

      {overlay?.kind === 'round' && (
        // Tło przepuszcza dotknięcia, żeby na planszy działały też pauza i wyjście.
        <View style={styles.backdrop} pointerEvents="box-none">
          <View style={styles.card}>
            <Text style={styles.title}>{PHASE_TITLE[overlay.phase]}</Text>
            <Text style={styles.rule}>{PHASE_RULE[overlay.phase]}</Text>
            <MenuButton
              label={view.speaking ? 'Pomiń' : 'Gramy!'}
              color={colors.solo}
              baseColor={colors.soloBase}
              width={170}
              onPress={() => controls.acceptRound()}
            />
          </View>
        </View>
      )}

      {exitCardOpen && (
        // Tło zasłania pytanie: inaczej pauza dawałaby nieograniczony czas na odpowiedź.
        <View style={[styles.backdrop, styles.pauseBackdrop]}>
          <View style={styles.card}>
            <Text style={styles.title}>{multiplayer ? 'Opuścić grę?' : exitAsked ? 'Przerwać grę?' : 'Pauza'}</Text>
            <Text style={styles.rule}>
              {multiplayer
                ? isHost
                  ? 'Gra zakończy się dla wszystkich.'
                  : 'Wyjdziesz z pokoju, a reszta gra dalej.'
                : exitAsked
                  ? 'Postęp tej rozgrywki zostanie utracony.'
                  : 'Czas stoi. Wyjście z gry kasuje postęp.'}
            </Text>
            <View style={styles.actions}>
              <MenuButton label="Graj dalej" color={colors.solo} baseColor={colors.soloBase} width={170} onPress={stayInGame} />
              <MenuButton label="Wyjdź" color={colors.multi} baseColor={colors.multiBase} width={170} onPress={onExit} />
            </View>
          </View>
        </View>
      )}

      {finished && (
        <Scoreboard
          game={game}
          skins={skins}
          onPlayAgain={onPlayAgain}
          onMenu={onExit}
          waitingNote={multiplayer && !isHost ? 'Czekamy, aż prowadzący zagra ponownie albo wróci do poczekalni.' : undefined}
        />
      )}

      {/* Zasłania grę, aż wczytają się postacie i lektor; gra pod spodem już się rysuje, ale stoi. */}
      {!loading.ready && <LoadingScreen progress={loading.progress} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.navy,
  },
  content: {
    flex: 1,
    gap: 8,
  },
  topBar: {
    zIndex: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  exit: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: colors.outline,
    backgroundColor: colors.starYellow,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `0 3px 0 ${colors.outline}`,
  },
  exitPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${colors.outline}`,
  },
  phase: {
    color: colors.white,
    fontSize: 20,
    fontWeight: '900',
    textShadowColor: colors.outline,
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 1,
  },
  meta: {
    marginLeft: 'auto',
    color: colors.sky,
    fontSize: 13,
    fontWeight: '800',
  },
  aboveKeyboard: {
    position: 'absolute',
    justifyContent: 'flex-end',
  },
  stage: {
    flex: 1,
  },
  hostSlot: {
    position: 'absolute',
    left: 0,
    bottom: 0,
  },
  main: {
    flex: 1,
    justifyContent: 'space-between',
  },
  podiums: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: PODIUM_GAP,
  },
  actions: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  hint: {
    flexShrink: 1,
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
  pauseBackdrop: {
    backgroundColor: colors.navyDeep,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5, 11, 36, 0.6)',
  },
  card: {
    maxWidth: 460,
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 28,
    paddingVertical: 18,
    borderRadius: 22,
    borderWidth: 4,
    borderColor: colors.outline,
    backgroundColor: colors.white,
  },
  title: {
    color: colors.outline,
    fontSize: 22,
    fontWeight: '900',
  },
  rule: {
    color: colors.outline,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
});

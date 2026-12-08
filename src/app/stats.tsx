import { useEffect, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/home/BackButton';
import { CartoonBackground } from '@/components/home/CartoonBackground';
import { colors } from '@/constants/theme';
import { summarize, type GameRecord } from '@/stats/gameStats';
import { gameStatsStore } from '@/stats/store';

const MODE_LABEL: Record<GameRecord['mode'], string> = { solo: 'Solo', multiplayer: 'Pokój' };
const DIFFICULTY_LABEL: Record<GameRecord['difficulty'], string> = { easy: 'Łatwy', normal: 'Normalny', expert: 'Ekspert' };
const RECENT_LIMIT = 20;

export default function StatsScreen() {
  const insets = useSafeAreaInsets();
  const records = useSyncExternalStore(gameStatsStore.subscribe, gameStatsStore.getRecords);
  useEffect(() => {
    void gameStatsStore.load();
  }, []);

  const summary = summarize(records);
  const recent = [...records].reverse().slice(0, RECENT_LIMIT);

  return (
    <View style={styles.container}>
      <CartoonBackground />
      <BackButton to="/settings" />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, paddingHorizontal: insets.left + 88 }]}
      >
        <Text style={styles.title}>Statystyki</Text>
        {summary.games === 0 ? (
          <Text style={styles.info}>Nie ma jeszcze zapisanych gier. Zagraj, a wynik pojawi się tutaj.</Text>
        ) : (
          <>
            <Text style={styles.info}>
              Gier: {summary.games} · wygranych: {summary.wins} · najlepszy wynik: {summary.bestPoints} pkt
              {summary.averagePlace !== null ? ` · średnie miejsce: ${summary.averagePlace}` : ''}
            </Text>
            {recent.map((record) => (
              <View key={record.gameId} style={styles.row}>
                <Text style={styles.rowText}>
                  {MODE_LABEL[record.mode]} · {record.category || 'bez kategorii'} · {DIFFICULTY_LABEL[record.difficulty]}
                </Text>
                <Text style={styles.rowText}>
                  miejsce {record.place} z {record.players} · {record.points} pkt
                </Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.navy },
  content: { gap: 10 },
  title: { color: colors.white, fontSize: 36, fontWeight: '900', marginBottom: 8 },
  info: { color: colors.sky, fontSize: 15, fontWeight: '700' },
  row: { backgroundColor: colors.navyLight ?? colors.navy, borderRadius: 12, padding: 10, gap: 2 },
  rowText: { color: colors.white, fontSize: 14, fontWeight: '700' },
});

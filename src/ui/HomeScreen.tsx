import { StyleSheet, Text, View } from 'react-native';

import type { SavedRecord } from '../domain/types.ts';
import { samples } from '../engine/index.ts';
import { CONDITION_LABELS, ITEM_LABELS } from './labels.ts';
import AccuracyTest from './AccuracyTest';
import { Button, COLORS, Screen, text, Title } from './theme';

type Props = { records: SavedRecord[]; onRecord: () => void; onSample: (wavPath: string) => void };

export default function HomeScreen({ records, onRecord, onSample }: Props) {
  return (
    <Screen testID="home-screen">
      <Title>Voice inspection</Title>
      <Text style={text.muted}>Say what you see in one sentence.</Text>
      <Button testID="home-record" title="Record" label="Start recording" big onPress={onRecord} />

      <Text accessibilityRole="header" style={text.label}>
        Try a sample
      </Text>
      {samples.map((sample) => (
        <Button
          key={sample.id}
          testID={`home-sample-${sample.id}`}
          title={sample.label}
          outline
          onPress={() => onSample(sample.wavPath)}
        />
      ))}

      <Text accessibilityRole="header" style={text.label}>
        Saved
      </Text>
      {records.length === 0 && (
        <Text testID="home-no-records" style={text.muted}>
          Nothing saved yet.
        </Text>
      )}
      {records.map((r) => (
        <View key={r.id} testID={`home-record-${r.id}`} accessible style={styles.record}>
          <Text style={[text.body, styles.strong]}>
            {ITEM_LABELS[r.item]} · {CONDITION_LABELS[r.condition]}
          </Text>
          <Text style={text.muted}>{r.location}</Text>
          {r.problem !== null && <Text style={text.muted}>{r.problem}</Text>}
          {r.dueDate !== null && <Text style={text.muted}>Due {r.dueDate}</Text>}
        </View>
      ))}
      <AccuracyTest />
    </Screen>
  );
}

const styles = StyleSheet.create({
  record: { backgroundColor: COLORS.card, borderRadius: 14, padding: 16, gap: 4 },
  strong: { fontWeight: '900' },
});

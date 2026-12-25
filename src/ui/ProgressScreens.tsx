// One state per screen: recording, the two model steps, and a failure.
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button, COLORS, Screen, text, Title } from './theme';

export function RecordingScreen({ started, onStop, onCancel }: { started: boolean; onStop: () => void; onCancel: () => void }) {
  return (
    <Screen testID="recording-screen">
      <View style={styles.center}>
        <View style={styles.dot} />
        <Title>{started ? 'Listening' : 'Starting the microphone'}</Title>
        <Text testID="recording-state" style={text.muted} accessibilityLiveRegion="polite">
          {started ? 'Say one sentence, then tap Stop.' : 'One moment.'}
        </Text>
      </View>
      <Button testID="recording-stop" title="Stop" label="Stop recording" big disabled={!started} onPress={onStop} />
      <Button testID="recording-cancel" title="Cancel" outline onPress={onCancel} />
    </Screen>
  );
}

export function WorkingScreen({ step, onCancel }: { step: 'transcribing' | 'extracting'; onCancel: () => void }) {
  return (
    <Screen testID={`${step}-screen`}>
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.action} />
        <Title>{step === 'transcribing' ? 'Writing down what you said' : 'Filling in the record'}</Title>
        <Text style={text.muted}>On this phone, without a network.</Text>
      </View>
      <Button testID={`${step}-cancel`} title="Cancel" outline onPress={onCancel} />
    </Screen>
  );
}

type FailedProps = { message: string; hasDraft: boolean; onRetry: () => void; onDiscard: () => void };

export function FailedScreen({ message, hasDraft, onRetry, onDiscard }: FailedProps) {
  return (
    <Screen testID="failed-screen">
      <View style={styles.center}>
        <Title>Something went wrong</Title>
        <Text testID="failed-reason" style={[text.body, styles.bad]} accessibilityLiveRegion="assertive">
          {message}
        </Text>
      </View>
      <Button testID="failed-retry" title="Try again" onPress={onRetry} />
      {hasDraft && <Button testID="failed-discard" title="Discard" outline onPress={onDiscard} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  dot: { width: 48, height: 48, borderRadius: 24, backgroundColor: COLORS.bad },
  bad: { color: COLORS.bad, fontWeight: '800', textAlign: 'center' },
});

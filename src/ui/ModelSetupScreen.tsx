import { StyleSheet, Text, View } from 'react-native';

import type { ModelState } from '../engine/index.ts';
import { Button, COLORS, Screen, text, Title } from './theme';

// TODO: the real total of both model files, from the engine. Not measured yet.
const DOWNLOAD_SIZE = 'SIZE NOT SET';

export default function ModelSetupScreen({ state, download }: { state: ModelState; download: () => void }) {
  return (
    <Screen testID="setup-screen">
      <Title>Set up the phone</Title>
      <Text style={text.body}>
        Two models do the listening and the writing on this phone. Download: {DOWNLOAD_SIZE}.
      </Text>
      <Text testID="setup-offline-note" style={[text.body, styles.strong]}>
        After this, no network is needed.
      </Text>

      {state.status === 'missing' && <Button testID="setup-download" title="Download models" onPress={download} />}

      {state.status === 'downloading' && (
        <View
          testID="setup-progress"
          accessibilityRole="progressbar"
          accessibilityLabel="Downloading models"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(state.progress * 100) }}
          style={styles.progress}
        >
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.round(state.progress * 100)}%` }]} />
          </View>
          <Text testID="setup-progress-text" style={text.body} accessibilityLiveRegion="polite">
            Downloading… {Math.round(state.progress * 100)}%
          </Text>
        </View>
      )}

      {state.status === 'failed' && (
        <>
          <Text testID="setup-error" style={[text.body, styles.bad]} accessibilityLiveRegion="assertive">
            The download stopped: {state.message}
          </Text>
          <Button testID="setup-retry" title="Try again" onPress={download} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: '900', color: COLORS.action },
  bad: { color: COLORS.bad, fontWeight: '800' },
  progress: { gap: 10 },
  track: { height: 24, borderRadius: 12, borderWidth: 2, borderColor: COLORS.action, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: COLORS.action },
});

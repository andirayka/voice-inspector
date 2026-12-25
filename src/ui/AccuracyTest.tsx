import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { hasRecordings, measure } from '../engine/index.ts';
import { Button, text } from './theme';

/** Shown only when scripts/measure-accuracy.ts has put test recordings on the phone. */
export default function AccuracyTest() {
  const [available, setAvailable] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  useEffect(() => {
    hasRecordings().then(setAvailable, () => {});
  }, []);

  if (!available) return null;
  if (progress !== null) {
    return (
      <Text testID="accuracy-progress" style={text.body} accessibilityLiveRegion="polite">
        {progress}
      </Text>
    );
  }
  return (
    <Button
      testID="accuracy-start"
      title="Run the accuracy test"
      outline
      onPress={() => {
        setProgress('Starting');
        measure(setProgress).catch((error: unknown) => setProgress(`Accuracy test failed: ${String(error)}`));
      }}
    />
  );
}

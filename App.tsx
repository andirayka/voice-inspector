import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { BackHandler, KeyboardAvoidingView, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useModels } from './src/engine/index.ts';
import HomeScreen from './src/ui/HomeScreen';
import ModelSetupScreen from './src/ui/ModelSetupScreen';
import { FailedScreen, RecordingScreen, WorkingScreen } from './src/ui/ProgressScreens';
import ReviewScreen from './src/ui/ReviewScreen';
import { COLORS } from './src/ui/theme';
import { useFlow } from './src/ui/useFlow.ts';

export default function App() {
  const models = useModels();
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <KeyboardAvoidingView behavior="padding" style={styles.screen}>
          {models.state.status === 'ready' ? <Inspection /> : <ModelSetupScreen {...models} />}
        </KeyboardAvoidingView>
      </SafeAreaView>
      <StatusBar style="light" />
    </SafeAreaProvider>
  );
}

function Inspection() {
  const flow = useFlow();
  const { phase } = flow;

  // Back cancels recording and the model steps. Elsewhere it leaves the app; a draft stays saved.
  useEffect(() => {
    const busy = phase.name === 'recording' || phase.name === 'transcribing' || phase.name === 'extracting';
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) flow.cancel();
      return busy;
    });
    return () => subscription.remove();
  }, [phase.name]);

  switch (phase.name) {
    case 'loading':
      return null;
    case 'home':
      return <HomeScreen records={phase.records} onRecord={flow.record} onSample={flow.useSample} />;
    case 'recording':
      return <RecordingScreen started={phase.started} onStop={flow.stop} onCancel={flow.cancel} />;
    case 'transcribing':
    case 'extracting':
      return <WorkingScreen step={phase.name} onCancel={flow.cancel} />;
    case 'review':
      return (
        <ReviewScreen
          review={phase.review}
          busy={phase.busy}
          onAnswer={flow.answer}
          onConfirm={flow.confirm}
          onDiscard={flow.discard}
        />
      );
    case 'failed':
      return <FailedScreen message={phase.message} hasDraft={phase.hasDraft} onRetry={flow.retry} onDiscard={flow.discard} />;
  }
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: COLORS.paper } });

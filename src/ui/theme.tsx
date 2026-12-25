// Hi-vis on black: it reads from a phone held near a laptop camera and does not glare.
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

export const COLORS = {
  ink: '#ffffff',
  muted: '#c8c8c8',
  paper: '#0a0a0a',
  card: '#1c1c1c',
  line: '#5a5a5a',
  action: '#ffd400',
  question: '#ff8a00',
  bad: '#ff5c5c',
  good: '#4ade80',
};

export function Button(props: {
  title: string;
  onPress: () => void;
  testID: string;
  outline?: boolean;
  disabled?: boolean;
  big?: boolean;
  label?: string;
  selected?: boolean;
}) {
  const { outline, disabled, big, selected } = props;
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.label ?? props.title}
      accessibilityState={{ disabled: !!disabled, selected }}
      disabled={disabled}
      onPress={props.onPress}
      style={[
        styles.button,
        big && styles.big,
        outline ? styles.outline : styles.filled,
        selected && styles.filled,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonText, big && styles.bigText, outline && !selected && styles.outlineText]}>
        {props.title}
      </Text>
    </Pressable>
  );
}

export function Screen({ testID, children }: { testID: string; children: ReactNode }) {
  return (
    <ScrollView testID={testID} contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.title}>
      {children}
    </Text>
  );
}

export const text = StyleSheet.create({
  body: { fontSize: 22, color: COLORS.ink },
  muted: { fontSize: 20, color: COLORS.muted },
  label: { fontSize: 18, fontWeight: '800', color: COLORS.muted, textTransform: 'uppercase', letterSpacing: 1 },
});

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: 20, gap: 18, backgroundColor: COLORS.paper },
  title: { fontSize: 34, fontWeight: '900', color: COLORS.ink },
  button: {
    minHeight: 56,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: COLORS.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  big: { minHeight: 200, borderRadius: 100, borderWidth: 6 },
  filled: { backgroundColor: COLORS.action },
  outline: { backgroundColor: 'transparent' },
  disabled: { opacity: 0.35 },
  buttonText: { fontSize: 22, fontWeight: '900', color: COLORS.paper, textAlign: 'center' },
  bigText: { fontSize: 36 },
  outlineText: { color: COLORS.action },
});

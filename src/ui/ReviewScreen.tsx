// The inspector checks what the phone heard. A field with a question is answered here;
// nothing is saved until the inspector confirms with no questions left.
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { CONDITIONS, ITEMS } from '../domain/types.ts';
import type { FieldName, Question, Review } from '../domain/types.ts';
import { localDate } from './useFlow.ts';
import { CONDITION_LABELS, FIELD_LABELS, ITEM_LABELS, why } from './labels.ts';
import { Button, COLORS, Screen, text } from './theme';

type Props = {
  review: Review;
  busy: boolean;
  onAnswer: (field: FieldName, value: string) => void;
  onConfirm: () => void;
  onDiscard: () => void;
};

const FIELDS: FieldName[] = ['item', 'condition', 'location', 'problem', 'due'];

function shown(review: Review, field: FieldName) {
  if (field === 'item') return review.item && ITEM_LABELS[review.item];
  if (field === 'condition') return review.condition && CONDITION_LABELS[review.condition];
  if (field === 'due') return review.dueDate;
  return review[field];
}

export default function ReviewScreen({ review, busy, onAnswer, onConfirm, onDiscard }: Props) {
  const open = review.questions.length;
  return (
    <Screen testID="review-screen">
      <View testID="review-transcript" accessible accessibilityLabel={`You said: ${review.transcript}`} style={styles.quote}>
        <Text style={styles.quoteText}>“{review.transcript}”</Text>
      </View>

      {FIELDS.map((field) => {
        const question = review.questions.find((q) => q.field === field);
        return question ? (
          <QuestionCard key={field} question={question} onAnswer={(value) => onAnswer(field, value)} />
        ) : (
          <View key={field} testID={`review-field-${field}`} accessible style={styles.field}>
            <Text style={text.label}>{FIELD_LABELS[field]}</Text>
            <Text style={text.body}>{shown(review, field) ?? '—'}</Text>
          </View>
        );
      })}

      <Text testID="review-open-count" style={text.muted} accessibilityLiveRegion="polite">
        {open === 0 ? 'Nothing left to answer.' : `${open} ${open === 1 ? 'question' : 'questions'} left.`}
      </Text>
      <Button testID="review-confirm" title="Confirm and save" disabled={open > 0 || busy} onPress={onConfirm} />
      <Button testID="review-discard" title="Discard" outline disabled={busy} onPress={onDiscard} />
    </Screen>
  );
}

function QuestionCard({ question, onAnswer }: { question: Question; onAnswer: (value: string) => void }) {
  const { field } = question;
  const reason = why(question);
  return (
    <View testID={`review-question-${field}`} style={styles.question}>
      <Text style={[text.label, styles.questionLabel]}>{FIELD_LABELS[field]} · needs you</Text>
      <Text testID={`review-question-${field}-reason`} style={text.body}>
        {reason}
      </Text>
      {field === 'item' && <Choices field={field} options={ITEMS.map((v) => [v, ITEM_LABELS[v]])} onAnswer={onAnswer} />}
      {field === 'condition' && (
        <Choices field={field} options={CONDITIONS.map((v) => [v, CONDITION_LABELS[v]])} onAnswer={onAnswer} />
      )}
      {field === 'due' && (
        <Choices
          field={field}
          options={[
            [localDate(), 'Today'],
            [localDate(1), 'Tomorrow'],
            [localDate(7), 'In a week'],
          ]}
          onAnswer={onAnswer}
        />
      )}
      {(field === 'location' || field === 'problem' || field === 'due') && (
        <TypedAnswer field={field} reason={reason} onAnswer={onAnswer} />
      )}
    </View>
  );
}

type ChoicesProps = { field: FieldName; options: [string, string][]; onAnswer: (value: string) => void };

function Choices({ field, options, onAnswer }: ChoicesProps) {
  return (
    <View style={styles.choices}>
      {options.map(([value, label], i) => (
        <Button
          key={value}
          // Dates change every day, so the due choices are named by position.
          testID={`answer-${field}-${field === 'due' ? ['today', 'tomorrow', 'week'][i] : value}`}
          title={label}
          outline
          onPress={() => onAnswer(value)}
        />
      ))}
    </View>
  );
}

function TypedAnswer({ field, reason, onAnswer }: { field: FieldName; reason: string; onAnswer: (value: string) => void }) {
  const [value, setValue] = useState('');
  const isDate = field === 'due';
  const valid = value.trim().length > 0;
  return (
    <View style={styles.typed}>
      <TextInput
        testID={`answer-${field}-input`}
        accessibilityLabel={`${FIELD_LABELS[field]}. ${reason}`}
        value={value}
        onChangeText={setValue}
        placeholder={isDate ? 'Friday, or 2027-01-08' : `Type the ${FIELD_LABELS[field].toLowerCase()}`}
        placeholderTextColor={COLORS.muted}
        style={styles.input}
      />
      <Button testID={`answer-${field}-save`} title="Use this" disabled={!valid} onPress={() => onAnswer(value.trim())} />
    </View>
  );
}

const styles = StyleSheet.create({
  quote: { borderLeftWidth: 6, borderLeftColor: COLORS.action, paddingLeft: 16, paddingVertical: 6 },
  quoteText: { fontSize: 26, fontStyle: 'italic', color: COLORS.ink, lineHeight: 34 },
  field: { backgroundColor: COLORS.card, borderRadius: 14, padding: 16, gap: 4 },
  question: { borderWidth: 4, borderColor: COLORS.question, borderRadius: 14, padding: 16, gap: 12 },
  questionLabel: { color: COLORS.question },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  typed: { gap: 10 },
  input: {
    minHeight: 56,
    fontSize: 22,
    color: COLORS.ink,
    borderWidth: 2,
    borderColor: COLORS.line,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
});

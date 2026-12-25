import type { Condition, FieldName, Item, Question } from '../domain/types.ts';

export const ITEM_LABELS: Record<Item, string> = {
  fire_door: 'Fire door',
  extinguisher: 'Extinguisher',
  exit_sign: 'Exit sign',
  emergency_light: 'Emergency light',
  handrail: 'Handrail',
  other: 'Other',
};

export const CONDITION_LABELS: Record<Condition, string> = { ok: 'OK', damaged: 'Damaged', missing: 'Missing' };

export const FIELD_LABELS: Record<FieldName, string> = {
  item: 'Item',
  condition: 'Condition',
  location: 'Location',
  problem: 'Problem',
  due: 'Due date',
};

/** Why the phone needs the inspector, in the words the inspector would use. */
export function why(question: Question) {
  const field = FIELD_LABELS[question.field].toLowerCase();
  switch (question.reason) {
    case 'missing':
      if (question.field === 'due') return 'You named a day or a time, but the phone filled in no due date.';
      return `You did not say the ${field}.`;
    case 'not_spoken':
      return `The phone suggested "${question.rejected}", but you did not say that.`;
    case 'unclear':
      return `You said "${question.spoken}". That could mean more than one ${field}.`;
  }
}

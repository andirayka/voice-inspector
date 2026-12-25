import type { Extraction, FieldName, Review } from '../domain/types.ts';
import type { EvalCase } from './cases.ts';
import { resolveDueDate, toWords } from '../domain/dueDate.ts';

const FIELDS: FieldName[] = ['item', 'condition', 'location', 'problem', 'due'];

/** Articles and a leading "on"/"in"/"at" do not change the meaning of spoken text. */
const IGNORED = ['the', 'a', 'an'];
const LEADING = ['on', 'in', 'at', 'by'];

function meaning(text: string): string {
  const words = toWords(text).filter((word) => !IGNORED.includes(word));
  if (LEADING.includes(words[0])) words.shift();
  return words.join(' ');
}

/** "closer is loose" equals "the closer is loose"; "floor 1" does not equal "floor 12". */
export function sameText(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  return meaning(a) === meaning(b);
}

/** "loose" and "the closer is loose" describe the same problem, one with less detail. */
function sameProblem(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const [x, y] = [` ${meaning(a)} `, ` ${meaning(b)} `];
  return x.trim() !== '' && y.trim() !== '' && (x.includes(y) || y.includes(x));
}

export type CaseScore = {
  id: string;
  /** Whether the model's own extraction was right, field by field. */
  correct: Record<FieldName, boolean>;
  /** Fields the review would save with a wrong value and no question. The dangerous number. */
  wrongAndUnasked: FieldName[];
  /** Whether the review asked exactly the expected questions (field and reason). */
  questionsMatch: boolean;
};

export type Summary = {
  cases: number;
  /** Share of cases where the model got each field right, 0 to 1. */
  fieldAccuracy: Record<FieldName, number>;
  wrongAndUnasked: number;
  questionsMatched: number;
};

function sameDue(a: string | null, b: string | null, today: string): boolean {
  if (sameText(a, b)) return true;
  const date = a === null ? null : resolveDueDate(a, today);
  return date !== null && date === (b === null ? null : resolveDueDate(b, today));
}

export function scoreCase(testCase: EvalCase, actual: Extraction, review: Review, today: string): CaseScore {
  const { expected } = testCase;
  const correct: Record<FieldName, boolean> = {
    item: actual.item === expected.item,
    condition: actual.condition === expected.condition,
    location: sameText(actual.location, expected.location),
    problem: sameProblem(actual.problem, expected.problem),
    due: sameDue(actual.due, expected.due, today),
  };

  // What the review would save, compared with what it should save.
  const expectedDate = expected.due === null ? null : resolveDueDate(expected.due, today);
  const savedRight: Record<FieldName, boolean> = {
    item: review.item === expected.item,
    condition: review.condition === expected.condition,
    location: sameText(review.location, expected.location),
    problem: sameProblem(review.problem, expected.problem),
    due: review.dueDate === expectedDate,
  };
  const asked = (field: FieldName) => review.questions.some((q) => q.field === field);
  const wrongAndUnasked = FIELDS.filter((field) => !savedRight[field] && !asked(field));

  const key = (q: { field: FieldName; reason: string }) => `${q.field}:${q.reason}`;
  const got = review.questions.map(key).sort().join(',');
  const want = testCase.expectedQuestions.map(key).sort().join(',');

  return { id: testCase.id, correct, wrongAndUnasked, questionsMatch: got === want };
}

export function summarise(scores: CaseScore[]): Summary {
  const share = (field: FieldName) =>
    scores.length === 0 ? 0 : scores.filter((s) => s.correct[field]).length / scores.length;
  return {
    cases: scores.length,
    fieldAccuracy: {
      item: share('item'),
      condition: share('condition'),
      location: share('location'),
      problem: share('problem'),
      due: share('due'),
    },
    wrongAndUnasked: scores.reduce((sum, s) => sum + s.wrongAndUnasked.length, 0),
    questionsMatched: scores.filter((s) => s.questionsMatch).length,
  };
}

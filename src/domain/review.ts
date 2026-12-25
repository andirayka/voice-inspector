import type { Condition, Extraction, FieldName, Item, Question, Review } from './types.ts';
import { CONDITIONS, ITEMS } from './types.ts';
import { isTodayOrLater, isValidDate, resolveDueDate, toWords } from './dueDate.ts';

/**
 * The model only proposes. This file decides what may be saved:
 * every value must be supported by the spoken words, and anything
 * missing or unclear becomes a question for the inspector.
 */

const FIELD_ORDER: FieldName[] = ['item', 'condition', 'location', 'problem', 'due'];

/** Words that let a listed item be reported. "other" needs none of them to be spoken. */
const ITEM_WORDS: Record<Exclude<Item, 'other'>, string[]> = {
  fire_door: ['fire door', 'fire doors', 'door', 'doors'],
  extinguisher: ['extinguisher', 'extinguishers'],
  exit_sign: ['exit sign', 'exit signs'],
  emergency_light: ['emergency light', 'emergency lights', 'emergency lighting'],
  handrail: ['handrail', 'handrails', 'hand rail', 'railing', 'banister'],
};

/**
 * Words that support a condition, and what they mean after "not", "no", "isn't" and so on.
 * "no damage" means ok, "isn't missing" says nothing about damage, and "not ok"
 * says something is wrong without saying what, so it leads to a question.
 */
const CONDITION_WORDS: { condition: Condition; whenNegated: Condition | 'unclear' | null; words: string[] }[] = [
  {
    condition: 'damaged',
    whenNegated: 'ok',
    words: ['damaged', 'damage', 'broken', 'cracked', 'loose', 'bent', 'leaking', 'stuck', 'faulty',
      'flickering', 'expired', 'torn', 'blocked', 'wrong', 'problem', 'problems', 'issue', 'issues'],
  },
  { condition: 'missing', whenNegated: null, words: ['missing', 'gone', 'removed'] },
  { condition: 'ok', whenNegated: 'unclear', words: ['ok', 'okay', 'fine', 'good', 'intact'] },
  { condition: 'ok', whenNegated: 'damaged', words: ['working', 'works', 'work', 'functional'] },
];

const NEGATIONS = ['not', 'no', 'never', 'nothing', 'without', 'isnt', 'arent', 'wasnt', 'dont', 'doesnt'];
/** Words that may stand between a negation and what it negates: "no visible damage". */
const NEGATION_FILLERS = ['is', 'are', 'was', 'been', 'visible', 'obvious', 'any', 'really', 'signs', 'sign', 'of'];

/** Words the speaker uses to take back what they just said: "floor 2, sorry, floor 3". */
const CORRECTIONS = ['sorry', 'i mean', 'no wait', 'correction', 'actually'];

/** Articles are ignored when matching, so "closer is loose" supports "the closer is loose". */
const IGNORED = ['the', 'a', 'an'];

function matchWords(text: string): string[] {
  return toWords(text).filter((word) => !IGNORED.includes(word));
}

/** Every position where `phrase` appears in `words` as whole words. "floor 1" is not in "floor 12". */
function positions(words: string[], phrase: string[]): number[] {
  const found: number[] = [];
  if (phrase.length === 0) return found;
  for (let i = 0; i + phrase.length <= words.length; i++) {
    if (phrase.every((word, j) => words[i + j] === word)) found.push(i);
  }
  return found;
}

function isNegated(words: string[], at: number): boolean {
  for (let i = at - 1; i >= 0 && i >= at - 3; i--) {
    if (NEGATIONS.includes(words[i])) return true;
    if (!NEGATION_FILLERS.includes(words[i])) return false;
  }
  return false;
}

function itemsIn(words: string[]): Exclude<Item, 'other'>[] {
  return (Object.keys(ITEM_WORDS) as Exclude<Item, 'other'>[]).filter((candidate) =>
    ITEM_WORDS[candidate].some((phrase) => positions(words, matchWords(phrase)).length > 0),
  );
}

function checkItem(words: string[], item: Item | null): Question | null {
  if (item === null) return null; // finish() asks for it
  const spoken = itemsIn(words);
  if (item === 'other') {
    // "other" contradicts a listed item that was spoken.
    return spoken.length === 0 ? null : { field: 'item', reason: 'unclear', spoken: spoken.join(' or ') };
  }
  if (!spoken.includes(item)) return { field: 'item', reason: 'not_spoken', rejected: item };
  if (spoken.length > 1) return { field: 'item', reason: 'unclear', spoken: spoken.join(' or ') };
  return null;
}

/** What the condition words in the sentence mean, and the words themselves. */
function conditionsIn(words: string[]) {
  const supported = new Set<Condition>();
  const heard: string[] = [];
  let somethingWrong = false; // "not ok": a problem without a category
  for (const group of CONDITION_WORDS) {
    for (const phrase of group.words) {
      for (const at of positions(words, matchWords(phrase))) {
        const negated = isNegated(words, at);
        const meaning = negated ? group.whenNegated : group.condition;
        heard.push(negated ? `not ${phrase}` : phrase);
        if (meaning === 'unclear') somethingWrong = true;
        else if (meaning !== null) supported.add(meaning);
      }
    }
  }
  for (const phrase of Object.values(ITEM_WORDS).flat()) {
    if (positions(words, ['no', ...matchWords(phrase)]).length > 0) {
      supported.add('missing');
      heard.push(`no ${phrase}`);
    }
  }
  return { supported, somethingWrong, spoken: [...new Set(heard)].join(', ') };
}

function checkCondition(words: string[], condition: Condition | null): Question | null {
  if (condition === null) return null; // finish() asks for it
  const { supported, somethingWrong, spoken } = conditionsIn(words);
  if (supported.has(condition)) {
    return supported.size > 1 ? { field: 'condition', reason: 'unclear', spoken } : null;
  }
  if (somethingWrong && condition !== 'ok') return { field: 'condition', reason: 'unclear', spoken };
  return { field: 'condition', reason: 'not_spoken', rejected: condition };
}

/**
 * A small model often leaves out an item or condition that was plainly said. When the sentence
 * names exactly one, code fills it in. "Door" alone could be any door, so it is not enough here.
 */
function namedItem(words: string[]): Item | null {
  const spoken = itemsIn(words);
  const isPlainDoor = spoken[0] === 'fire_door' && positions(words, ['fire']).length === 0;
  return spoken.length === 1 && !isPlainDoor ? spoken[0]! : null;
}

function namedCondition(words: string[]): Condition | null {
  const { supported, somethingWrong } = conditionsIn(words);
  return supported.size === 1 && !somethingWrong ? [...supported][0]! : null;
}

/** Free text must have been spoken, and not taken back by a later correction. */
function checkSpoken(words: string[], field: FieldName, value: string): Question | null {
  const phrase = matchWords(value);
  const found = positions(words, phrase);
  if (found.length === 0) return { field, reason: 'not_spoken', rejected: value };

  const lastCorrection = Math.max(-1, ...CORRECTIONS.flatMap((c) => positions(words, matchWords(c))));
  const last = found[found.length - 1];
  // A place is the usual thing to correct, and "floor 2, sorry, the basement" shares no word with its
  // correction, so any place said only before one is asked. Other text needs a sign that it was replaced.
  const replaced = field === 'location' || words.indexOf(phrase[0], lastCorrection) !== -1;
  if (last < lastCorrection && replaced) return { field, reason: 'unclear', spoken: value };
  return null;
}

function trimmed(value: string | null): string | null {
  const text = value?.trim() ?? '';
  return text === '' ? null : text;
}

/** Clears every value that has a question, adds questions for empty required fields, and sorts. */
function finish(review: Review): Review {
  const questions = [...review.questions];
  const asked = (field: FieldName) => questions.some((q) => q.field === field);

  const result: Review = {
    ...review,
    item: asked('item') ? null : review.item,
    condition: asked('condition') ? null : review.condition,
    location: asked('location') ? null : review.location,
    problem: asked('problem') ? null : review.problem,
    dueDate: asked('due') ? null : review.dueDate,
  };
    const required: [FieldName, unknown][] = [
    ['item', result.item],
    ['condition', result.condition],
    ['location', result.location],
    // "missing" already says what is wrong.
    ['problem', result.condition === 'damaged' ? result.problem : 'not required'],
  ];
  for (const [field, value] of required) {
    if (value === null && !asked(field)) questions.push({ field, reason: 'missing' });
  }
  questions.sort((a, b) => FIELD_ORDER.indexOf(a.field) - FIELD_ORDER.indexOf(b.field));
  return { ...result, questions };
}

export function buildReview(transcript: string, extraction: Extraction, today: string): Review {
  const words = matchWords(transcript);
  const item = extraction.item ?? namedItem(words);
  const condition = extraction.condition ?? namedCondition(words);
  const location = trimmed(extraction.location);
  const problem = trimmed(extraction.problem);
  const due = trimmed(extraction.due);
  const dueDate = due === null ? null : resolveDueDate(due, today);

  const questions = [
    checkItem(words, item),
    checkCondition(words, condition),
    location === null ? null : checkSpoken(words, 'location', location),
    problem === null ? null : checkSpoken(words, 'problem', problem),
    due === null ? null : checkSpoken(words, 'due', due) ??
      (dueDate === null ? { field: 'due' as const, reason: 'unclear' as const, spoken: due } : null),
  ].filter((q) => q !== null);

  return finish({
    transcript,
    item,
    condition,
    location,
    problem,
    dueDate,
    questions,
  });
}

/** The answer that says an optional field has no value: no due date, or no problem to describe. */
export const NO_VALUE = 'none';

/** Whether the inspector may answer NO_VALUE. A damaged item always needs its problem described. */
export function allowsNone(review: Review, field: FieldName): boolean {
  return field === 'due' || (field === 'problem' && review.condition !== 'damaged');
}

/**
 * The inspector's own answer. It does not have to appear in the transcript,
 * but it must still be a listed item or condition, non-empty text, or a date
 * (YYYY-MM-DD or a phrase like "Friday") that is not in the past.
 */
export function answerQuestion(review: Review, field: FieldName, value: string, today: string): Review {
  const text = value.trim();
  const kept = review.questions.filter((q) => q.field !== field && q.reason !== 'missing');
  const unclear = (): Review =>
    finish({ ...review, questions: [...kept, { field, reason: 'unclear', spoken: value }] });

  if (text.toLowerCase() === NO_VALUE) {
    return allowsNone(review, field)
      ? finish({ ...review, [field === 'due' ? 'dueDate' : field]: null, questions: kept })
      : unclear();
  }
  switch (field) {
    case 'item':
      return (ITEMS as readonly string[]).includes(text)
        ? finish({ ...review, item: text as Item, questions: kept })
        : unclear();
    case 'condition':
      return (CONDITIONS as readonly string[]).includes(text)
        ? finish({ ...review, condition: text as Condition, questions: kept })
        : unclear();
    case 'location':
    case 'problem':
      return text === '' ? unclear() : finish({ ...review, [field]: text, questions: kept });
    case 'due': {
      const date = isValidDate(text) ? text : resolveDueDate(text, today);
      return date !== null && isTodayOrLater(date, today)
        ? finish({ ...review, dueDate: date, questions: kept })
        : unclear();
    }
  }
}

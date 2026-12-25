import type { Condition, Extraction, FieldName, Item, Question, Review } from './types.ts';
import { CONDITIONS, ITEMS } from './types.ts';
import { isTodayOrLater, isValidDate, resolveDueDate, toWords } from './dueDate.ts';

/**
 * The model only proposes. This file decides what may be saved:
 * every value must be supported by the spoken words, and anything
 * missing or unclear becomes a question for the inspector.
 */

const FIELD_ORDER: FieldName[] = ['item', 'condition', 'location', 'problem', 'due'];

/** Words that let a listed item be reported. A plain "door" could be any door, so it only leads to a question. */
const ITEM_WORDS: Record<Exclude<Item, 'other'>, string[]> = {
  fire_door: ['fire door', 'fire doors'],
  extinguisher: ['extinguisher', 'extinguishers'],
  exit_sign: ['exit sign', 'exit signs'],
  emergency_light: ['emergency light', 'emergency lights', 'emergency lighting'],
  handrail: ['handrail', 'handrails', 'hand rail', 'railing', 'banister'],
};

/** Words that support a condition when nothing negates them. */
const CONDITION_WORDS: Record<Condition, string[]> = {
  damaged: ['damaged', 'damage', 'broken', 'cracked', 'loose', 'bent', 'leaking', 'stuck', 'faulty',
    'flickering', 'expired', 'torn', 'blocked', 'wrong', 'problem', 'problems', 'issue', 'issues'],
  missing: ['missing', 'gone', 'removed'],
  ok: ['ok', 'okay', 'fine', 'good', 'intact', 'working', 'works'],
};

/**
 * Any of these earlier in the same clause makes a condition word unclear, so the inspector is asked.
 * "Not damaged", "no longer working" and "doesn't look good" are all asked rather than guessed.
 */
const NEGATIONS = ['not', 'no', 'never', 'nothing', 'without', 'longer', 'hardly', 'barely', 'stopped',
  'isnt', 'arent', 'wasnt', 'werent', 'dont', 'doesnt', 'didnt', 'wont', 'cant', 'cannot', 'couldnt',
  'hasnt', 'havent', 'wouldnt', 'shouldnt'];

/** Words the speaker uses to take back what they just said: "floor 2, sorry, floor 3". */
const CORRECTIONS = ['sorry', 'i mean', 'i meant', 'wait', 'make that', 'oh no', 'correction', 'actually'];

/** Words around a matched date that change its meaning: "next Friday", "Friday or Monday", "January 5 2028". */
const DATE_CHANGERS_BEFORE = ['next', 'last', 'every', 'not', 'from', 'after', 'before', 'or', 'until'];
const DATE_CHANGERS_AFTER = ['or', 'of', 'after', 'before', 'from', 'next'];
const MONTHS = ['january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october',
  'november', 'december'];
const DATE_WORDS = ['today', 'tomorrow', 'tonight', 'soon', 'asap', 'week', 'weeks', 'month', 'days',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', ...MONTHS];

/** Articles are ignored when matching, so "closer is loose" supports "the closer is loose". */
const IGNORED = ['the', 'a', 'an'];

function matchWords(text: string): string[] {
  return toWords(text).filter((word) => !IGNORED.includes(word));
}

/** The transcript split at punctuation and "but"/"and", as lists of words. */
function clausesOf(transcript: string): string[][] {
  return transcript.split(/[.,;:!?]+|\b(?:but|and)\b/i).map(matchWords).filter((c) => c.length > 0);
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

const has = (words: string[], phrase: string) => positions(words, matchWords(phrase)).length > 0;

function itemsIn(words: string[]): Exclude<Item, 'other'>[] {
  return (Object.keys(ITEM_WORDS) as Exclude<Item, 'other'>[]).filter((candidate) =>
    ITEM_WORDS[candidate].some((phrase) => has(words, phrase)),
  );
}

function checkItem(words: string[], item: Item | null): Question | null {
  if (item === null) return null; // finish() asks for it
  const spoken = itemsIn(words);
  if (item === 'other') {
    // "other" contradicts a listed item that was spoken.
    return spoken.length === 0 ? null : { field: 'item', reason: 'unclear', spoken: spoken.join(' or ') };
  }
  if (!spoken.includes(item)) {
    const plainDoor = item === 'fire_door' && (has(words, 'door') || has(words, 'doors'));
    return plainDoor
      ? { field: 'item', reason: 'unclear', spoken: 'door' }
      : { field: 'item', reason: 'not_spoken', rejected: item };
  }
  if (spoken.length > 1) return { field: 'item', reason: 'unclear', spoken: spoken.join(' or ') };
  return null;
}

const PLACE_WORDS = ['on', 'in', 'at', 'from', 'by', 'near', 'above', 'next'];

/** "The exit sign on floor 2 is missing", but not "the cover of the exit sign is missing" or "is missing a screw". */
function itemItselfIsMissing(words: string[], at: number): boolean {
  const next = words[at + 1];
  if (next !== undefined && !PLACE_WORDS.includes(next)) return false;
  return Object.values(ITEM_WORDS).flat().some((name) => {
    const phrase = matchWords(name);
    return positions(words, phrase).some((start) => {
      const after = words[start + phrase.length] ?? '';
      const isSubject = !['of', 'for', 'to', ...PLACE_WORDS].includes(words[start - 1] ?? '');
      return start < at && isSubject && ['is', 'are', 'was', 'has', 'missing', 'gone', ...PLACE_WORDS].includes(after);
    });
  });
}

/**
 * What the condition words in each clause support. A word is unclear when a negation comes
 * earlier in its clause, when it is "okay" or "good morning" opening the sentence, and when
 * "missing" is about a part ("the handle is missing") rather than the item itself.
 */
function conditionsIn(clauses: string[][]) {
  const supported = new Set<Condition>();
  const heard: string[] = [];
  let unclear = false;
  clauses.forEach((words, clause) => {
    for (const condition of CONDITIONS) {
      for (const phrase of CONDITION_WORDS[condition]) {
        for (const at of positions(words, [phrase])) {
          const opener = clause === 0 && at === 0 && condition === 'ok';
          const greeting = phrase === 'good' && ['morning', 'afternoon', 'evening'].includes(words[at + 1] ?? '');
          if (opener || greeting) continue;
          heard.push(words.slice(0, at + 1).join(' '));
          const negated = words.slice(0, at).some((word) => NEGATIONS.includes(word));
          if (negated || (condition === 'missing' && !itemItselfIsMissing(words, at))) unclear = true;
          else supported.add(condition);
        }
      }
    }
    for (const phrase of Object.values(ITEM_WORDS).flat()) {
      if (positions(words, ['no', ...matchWords(phrase)]).length > 0) {
        supported.add('missing'); // "no extinguisher on floor 3"
        heard.push(words.join(' '));
      }
    }
  });
  return { supported, unclear, spoken: [...new Set(heard)].join(', ') };
}

/** A condition passes only with plain support and nothing in the sentence that disagrees or is unclear. */
function checkCondition(clauses: string[][], condition: Condition | null): Question | null {
  if (condition === null) return null; // finish() asks for it
  const { supported, unclear, spoken } = conditionsIn(clauses);
  if (supported.has(condition) && supported.size === 1 && !unclear) return null;
  if (supported.size > 0 || unclear) return { field: 'condition', reason: 'unclear', spoken };
  return { field: 'condition', reason: 'not_spoken', rejected: condition };
}

/** Free text must have been spoken, and not taken back by a later correction. */
function checkSpoken(clauses: string[][], field: FieldName, value: string): Question | null {
  const words = clauses.flat();
  const phrase = matchWords(value);
  const found = positions(words, phrase);
  if (found.length === 0) return { field, reason: 'not_spoken', rejected: value };

  // A "no" that starts a clause is a correction too, "floor 2, no, floor 3", but "no damage" is not.
  const reported = [...Object.values(CONDITION_WORDS), ...Object.values(ITEM_WORDS)].flat();
  let start = 0;
  const clauseStartsWithNo = clauses.map((clause) => {
    const at = start;
    start += clause.length;
    return clause[0] === 'no' && !reported.some((name) => has(clause, name)) ? at : -1;
  });
  const lastCorrection = Math.max(
    -1,
    ...clauseStartsWithNo,
    ...CORRECTIONS.flatMap((c) => positions(words, matchWords(c))),
  );
  const last = found[found.length - 1];
  // A place or a date is the usual thing to correct, and "floor 2, sorry, the basement" shares no word with
  // its correction, so any place or date said only before one is asked. Other text needs a sign it was replaced.
  const replaced = field !== 'problem' || words.indexOf(phrase[0], lastCorrection) !== -1;
  if (last < lastCorrection && replaced) return { field, reason: 'unclear', spoken: value };
  return null;
}

/**
 * A due phrase whose neighbouring words change its meaning, or a month and day so far ahead that
 * the speaker more likely meant one that has passed: "expired on November 30th", said in December.
 */
function dueIsShortened(words: string[], due: string, dueDate: string, today: string): boolean {
  const phrase = matchWords(due);
  const changed = positions(words, phrase).some((at) => {
    const before = words[at - 1] ?? '';
    const after = words[at + phrase.length] ?? '';
    return (
      [...DATE_CHANGERS_BEFORE, ...DATE_WORDS].includes(before) ||
      [...DATE_CHANGERS_AFTER, ...DATE_WORDS].includes(after) ||
      /^\d/.test(after)
    );
  });
  const namesMonth = phrase.some((word) => MONTHS.includes(word) || word === 'may');
  const daysAhead = (Date.parse(dueDate) - Date.parse(today)) / 86_400_000;
  return changed || (namesMonth && daysAhead > 183);
}

/** A date word with no due from the model is asked, not dropped. "May" counts only before a number. */
function mentionsDate(words: string[]): boolean {
  return words.some((word, i) => DATE_WORDS.includes(word) || (word === 'may' && /^\d/.test(words[i + 1] ?? '')));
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
  const clauses = clausesOf(transcript);
  const words = clauses.flat();
  const location = trimmed(extraction.location);
  const problem = trimmed(extraction.problem);
  const due = trimmed(extraction.due);
  const dueDate = due === null ? null : resolveDueDate(due, today);

  const dueQuestion = (): Question | null => {
    if (due === null) return mentionsDate(words) ? { field: 'due', reason: 'missing' } : null;
    const notSpoken = checkSpoken(clauses, 'due', due);
    if (notSpoken) return notSpoken;
    if (dueDate === null || dueIsShortened(words, due, dueDate, today)) return { field: 'due', reason: 'unclear', spoken: due };
    return null;
  };

  const questions = [
    checkItem(words, extraction.item),
    checkCondition(clauses, extraction.condition),
    location === null ? null : checkSpoken(clauses, 'location', location),
    problem === null ? null : checkSpoken(clauses, 'problem', problem),
    dueQuestion(),
  ].filter((q) => q !== null);

  return finish({
    transcript,
    item: extraction.item,
    condition: extraction.condition,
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
  // finish() adds the missing questions for required fields again; an optional due question stays.
  const kept = review.questions.filter((q) => q.field !== field && (q.reason !== 'missing' || q.field === 'due'));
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
      return toWords(text).length === 0 ? unclear() : finish({ ...review, [field]: text, questions: kept });
    case 'due': {
      const date = isValidDate(text) ? text : resolveDueDate(text, today);
      return date !== null && isTodayOrLater(date, today)
        ? finish({ ...review, dueDate: date, questions: kept })
        : unclear();
    }
  }
}

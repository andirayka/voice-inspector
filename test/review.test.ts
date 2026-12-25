import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Extraction, Review } from '../src/domain/types.ts';
import { allowsNone, answerQuestion, buildReview, NO_VALUE } from '../src/domain/review.ts';
import { CASES } from '../src/eval/cases.ts';

const TODAY = '2026-12-25'; // a Friday

const extraction = (overrides: Partial<Extraction>): Extraction => ({
  item: 'fire_door',
  condition: 'ok',
  location: null,
  problem: null,
  due: null,
  ...overrides,
});

const reasons = (review: Review) => review.questions.map((q) => `${q.field}:${q.reason}`);

test('a fully spoken report has no questions', () => {
  const review = buildReview(
    'Fire door on floor 3, the closer is loose, fix it by Friday.',
    extraction({ condition: 'damaged', location: 'floor 3', problem: 'the closer is loose', due: 'Friday' }),
    TODAY,
  );
  assert.deepEqual(review.questions, []);
  assert.equal(review.location, 'floor 3');
  assert.equal(review.dueDate, '2027-01-01');
});

test('case, punctuation and number words do not matter', () => {
  const review = buildReview(
    'Fire door on Floor Three is fine.',
    extraction({ location: 'floor 3' }),
    TODAY,
  );
  assert.deepEqual(review.questions, []);
  const digits = buildReview('Fire door, floor 3: fine', extraction({ location: 'FLOOR THREE' }), TODAY);
  assert.deepEqual(digits.questions, []);
});

test('free text must match whole words: "floor 1" is not in "floor 12"', () => {
  const review = buildReview('Fire door on floor 12 is fine.', extraction({ location: 'floor 1' }), TODAY);
  assert.equal(review.location, null);
  assert.deepEqual(review.questions, [{ field: 'location', reason: 'not_spoken', rejected: 'floor 1' }]);
});

test('an invented problem is removed and asked about', () => {
  const review = buildReview(
    'Fire door on floor 3 is broken.',
    extraction({ condition: 'damaged', location: 'floor 3', problem: 'the hinge is broken' }),
    TODAY,
  );
  assert.equal(review.problem, null);
  assert.deepEqual(reasons(review), ['problem:not_spoken']);
});

test('a self-correction rejects the first value and keeps the corrected one', () => {
  const sentence = 'Fire door on floor 2, sorry, floor 3, it is fine.';
  const first = buildReview(sentence, extraction({ location: 'floor 2' }), TODAY);
  assert.deepEqual(first.questions, [{ field: 'location', reason: 'unclear', spoken: 'floor 2' }]);
  assert.equal(first.location, null);
  const corrected = buildReview(sentence, extraction({ location: 'floor 3' }), TODAY);
  assert.deepEqual(corrected.questions, []);
});

test('an item needs a supporting word', () => {
  const review = buildReview('The extinguisher on floor 3 is fine.', extraction({ location: 'floor 3' }), TODAY);
  assert.equal(review.item, null);
  assert.deepEqual(review.questions, [{ field: 'item', reason: 'not_spoken', rejected: 'fire_door' }]);
});

test('a negated condition is always asked, whatever the model says', () => {
  const sentences = [
    'is not damaged', "isn't missing", "isn't ok", 'is not working', 'is no longer working', 'has stopped working',
    'is not in good condition', "doesn't look good", 'is not very good', 'is not fully working', 'is hardly working',
  ].map((words) => `The emergency light on floor 3 ${words}.`);
  sentences.push("I don't see any damage on the emergency light on floor 3.");
  for (const sentence of sentences) {
    for (const condition of ['ok', 'damaged', 'missing', null] as const) {
      const review = buildReview(sentence, extraction({ item: 'emergency_light', condition, location: 'floor 3' }), TODAY);
      assert.equal(review.condition, null, sentence);
      const reason = condition === null ? 'missing' : 'unclear'; // never "you did not say that"
      assert.ok(reasons(review).includes(`condition:${reason}`), `${sentence} ${condition}: ${reasons(review)}`);
    }
  }
});

test('"won\'t work", "needs some work" and an opening "okay" or "good morning" do not support ok', () => {
  for (const sentence of [
    "The fire door on floor 3 won't work.",
    'The fire door on floor 3 needs some work.',
    'Okay, the fire door on floor 3 is dead.',
    'Okay, fire door on floor 3 does not close.',
    'Good morning, the fire door on floor 3 is dead.',
  ]) {
    assert.deepEqual(reasons(buildReview(sentence, extraction({ location: 'floor 3' }), TODAY)), ['condition:not_spoken'], sentence);
  }
});

test('"no damage" after the place does not take the place back', () => {
  const review = buildReview('Fire door on floor 3, no damage, it is fine.', extraction({ location: 'floor 3' }), TODAY);
  assert.equal(review.location, 'floor 3');
});

test('a missing part is not a missing item', () => {
  const ask = (sentence: string) =>
    reasons(buildReview(sentence, extraction({ condition: 'missing', location: 'floor 3' }), TODAY));
  for (const part of [
    'Fire door on floor 3, the handle is missing.',
    'The handle of the fire door on floor 3 is missing.',
    'The fire door handle on floor 3 is missing.',
    'The fire door on floor 3 is missing a handle.',
  ]) assert.deepEqual(ask(part), ['condition:unclear'], part);
  for (const item of ['The fire door is missing on floor 3.', 'On floor 3, the fire door is gone.']) {
    assert.deepEqual(ask(item), [], item);
  }
});

test('two conditions or two items in one sentence lead to questions, not a guess', () => {
  const review = buildReview(
    'The extinguisher on floor 4 is fine, the exit sign next to it is broken.',
    extraction({ item: 'extinguisher', location: 'floor 4' }),
    TODAY,
  );
  assert.deepEqual(reasons(review), ['item:unclear', 'condition:unclear']);
  assert.equal(review.item, null);
});

test('a problem is required only for damage, because missing already says what is wrong', () => {
  const damaged = buildReview('Fire door on floor 3 is damaged.', extraction({ condition: 'damaged', location: 'floor 3' }), TODAY);
  assert.deepEqual(reasons(damaged), ['problem:missing']);
  const missing = buildReview('Fire door on floor 3 is missing.', extraction({ condition: 'missing', location: 'floor 3' }), TODAY);
  assert.deepEqual(missing.questions, []);
  const ok = buildReview('Fire door on floor 3 is fine.', extraction({ location: 'floor 3' }), TODAY);
  assert.deepEqual(ok.questions, []);
});

test('questions come in a stable order: item, condition, location, problem, due', () => {
  const review = buildReview(
    'Fix it soon.',
    { item: null, condition: null, location: null, problem: 'the closer is loose', due: 'soon' },
    TODAY,
  );
  assert.deepEqual(reasons(review), ['item:missing', 'condition:missing', 'location:missing', 'problem:not_spoken', 'due:unclear']);
});

test('the due date is optional, must be spoken, and must have one meaning', () => {
  const base = { location: 'floor 3' };
  assert.deepEqual(buildReview('Fire door on floor 3 is fine.', extraction(base), TODAY).questions, []);
  const invented = buildReview('Fire door on floor 3 is fine.', extraction({ ...base, due: 'tomorrow' }), TODAY);
  assert.deepEqual(invented.questions, [{ field: 'due', reason: 'not_spoken', rejected: 'tomorrow' }]);
  const nextFriday = buildReview('Fire door on floor 3 is fine, check next Friday.', extraction({ ...base, due: 'next Friday' }), TODAY);
  assert.deepEqual(nextFriday.questions, [{ field: 'due', reason: 'unclear', spoken: 'next Friday' }]);
  assert.equal(nextFriday.dueDate, null);
});

test('an answer does not need to be spoken but must be valid', () => {
  const review = buildReview('Something on floor 3 is fine.', extraction({ item: null, location: 'floor 3' }), TODAY);
  assert.deepEqual(reasons(review), ['item:missing']);

  const invalid = answerQuestion(review, 'item', 'door', TODAY);
  assert.deepEqual(invalid.questions, [{ field: 'item', reason: 'unclear', spoken: 'door' }]);
  assert.equal(invalid.item, null);

  const answered = answerQuestion(review, 'item', 'exit_sign', TODAY);
  assert.deepEqual(answered.questions, []);
  assert.equal(answered.item, 'exit_sign');
});

test('answering the condition adds or removes the problem question', () => {
  const review = buildReview('Fire door on floor 3 is damaged.', extraction({ condition: 'damaged', location: 'floor 3' }), TODAY);
  const ok = answerQuestion(review, 'condition', 'ok', TODAY);
  assert.deepEqual(ok.questions, []);
  const damaged = answerQuestion(ok, 'condition', 'damaged', TODAY);
  assert.deepEqual(reasons(damaged), ['problem:missing']);
  assert.deepEqual(answerQuestion(damaged, 'problem', 'off its hinges', TODAY).questions, []);
});

test('a due date answer must be a real date that is not in the past', () => {
  const review = buildReview('Fire door on floor 3 is fine.', extraction({ location: 'floor 3' }), TODAY);
  assert.equal(answerQuestion(review, 'due', '2027-01-04', TODAY).dueDate, '2027-01-04');
  assert.equal(answerQuestion(review, 'due', 'Monday', TODAY).dueDate, '2026-12-28');
  for (const bad of ['2027-02-30', '2026-12-24', 'next Friday']) {
    const answered = answerQuestion(review, 'due', bad, TODAY);
    assert.equal(answered.dueDate, null, bad);
    assert.deepEqual(reasons(answered), ['due:unclear'], bad);
  }
});

test('"there is no exit sign" supports missing, and only missing', () => {
  const sentence = 'There is no exit sign above the garage door on level 2.';
  const base = { item: 'exit_sign', location: 'above the garage door on level 2' } as const;
  assert.deepEqual(buildReview(sentence, extraction({ ...base, item: 'other', condition: 'damaged' }), TODAY).condition, null);
  const missing = buildReview(sentence, extraction({ ...base, condition: 'missing' }), TODAY);
  assert.equal(missing.condition, 'missing');
});

test('a place said only before a correction is asked, even when the new place shares no word with it', () => {
  const review = buildReview('Fire door on floor 2, sorry, the basement, is fine.', extraction({ location: 'floor 2' }), TODAY);
  assert.deepEqual(review.questions, [{ field: 'location', reason: 'unclear', spoken: 'floor 2' }]);
  const kept = buildReview(
    'The closer is loose on floor 2, sorry, floor 3, fire door damaged.',
    extraction({ condition: 'damaged', location: 'floor 3', problem: 'closer is loose' }),
    TODAY,
  );
  assert.deepEqual(kept.questions, []);
});

test('an item or condition the model left out is asked, also when the sentence seems to name it', () => {
  for (const sentence of [
    'Extinguisher on floor 2 is okay.',
    'The smoke detector next to the extinguisher on floor 2 is broken, the cover is cracked.',
    'The hose reel by the fire door on floor 2 is leaking.',
  ]) {
    const review = buildReview(sentence, extraction({ item: null, condition: null, location: 'floor 2' }), TODAY);
    assert.deepEqual([review.item, review.condition], [null, null]);
    assert.deepEqual(reasons(review), ['item:missing', 'condition:missing']);
  }
});

test('a plain "door" may be any door, so it is asked', () => {
  const review = buildReview('The lift door on floor 3 is stuck.',
    extraction({ condition: 'damaged', location: 'floor 3', problem: 'stuck' }), TODAY);
  assert.deepEqual(review.questions, [{ field: 'item', reason: 'unclear', spoken: 'door' }]);
});

test('a place or date that was taken back is asked, the new one passes', () => {
  for (const words of ['no', 'wait', 'I meant', 'make that', 'oh no', 'sorry']) {
    const sentence = `Fire door on floor 2, ${words}, floor 3, is fine, check it by Monday, ${words}, Tuesday.`;
    const old = buildReview(sentence, extraction({ location: 'floor 2', due: 'Monday' }), TODAY);
    assert.deepEqual(reasons(old), ['location:unclear', 'due:unclear'], words);
  }
  const kept = buildReview('Fire door on floor 3 is fine, check it by Monday, sorry, Tuesday.',
    extraction({ due: 'Tuesday' }), TODAY);
  assert.equal(kept.dueDate, '2026-12-29');
});

test('a date copied without the words that change it is asked', () => {
  for (const [said, due] of [
    ['next Friday', 'Friday'], ['Friday or Monday', 'Friday'], ['Friday or Monday', 'Monday'],
    ['Friday and Monday', 'Friday'], ['a week from Monday', 'Monday'], ['the day after tomorrow', 'tomorrow'],
    ['Friday the 8th of January', 'Friday'], ['January 5th, 2028', 'January 5th'], ['November 30th', 'November 30th'],
  ] as const) {
    const review = buildReview(`Fire door on floor 3 is fine, check it ${said}.`, extraction({ location: 'floor 3', due }), TODAY);
    assert.deepEqual(reasons(review), ['due:unclear'], `${said} -> ${due}`);
    assert.equal(review.dueDate, null);
  }
  const plain = buildReview('Fire door on floor 3 is fine, check it January 5th.', extraction({ location: 'floor 3', due: 'January 5th' }), TODAY);
  assert.deepEqual([plain.dueDate, plain.questions], ['2027-01-05', []]);
});

test('a day that was said but left out by the model is asked, and stays asked until it is answered', () => {
  const review = buildReview('Fire door is fine, check it Friday.', extraction({}), TODAY);
  assert.deepEqual(reasons(review), ['location:missing', 'due:missing']);
  const placed = answerQuestion(review, 'location', 'floor 3', TODAY);
  assert.deepEqual(reasons(placed), ['due:missing']);
  assert.deepEqual(answerQuestion(placed, 'due', NO_VALUE, TODAY).questions, []);
  assert.deepEqual(buildReview('Fire door on floor 3 may be fine.', extraction({ location: 'floor 3' }), TODAY).questions, []);
});

test('odd values are asked instead of crashing or passing', () => {
  const review = buildReview('Fire door on level 1 is fine.', extraction({ location: 'level -1' }), TODAY);
  assert.deepEqual(reasons(review), ['location:not_spoken']);
  const minus = buildReview('Fire door on level -1 is fine.', extraction({ location: 'level 1' }), TODAY);
  assert.deepEqual(reasons(minus), ['location:not_spoken']);
  assert.deepEqual(reasons(answerQuestion(minus, 'location', '.', TODAY)), ['location:unclear']);
  assert.deepEqual(reasons(answerQuestion(minus, 'due', 'in 999999999 days', TODAY)).includes('due:unclear'), true);
});

test('every eval case asks exactly its expected questions for its expected extraction', () => {
  for (const c of CASES) {
    const review = buildReview(c.sentence, c.expected, TODAY);
    assert.deepEqual(reasons(review), c.expectedQuestions.map((q) => `${q.field}:${q.reason}`), c.id);
  }
});

test('there are 30 eval cases with unique ids', () => {
  assert.equal(CASES.length, 30);
  assert.equal(new Set(CASES.map((c) => c.id)).size, 30);
});

test('NO_VALUE closes an optional due or problem question, but never a damaged problem', () => {
  const unclearDue = buildReview('Fire door on floor 3 is fine, check it soon.', extraction({ location: 'floor 3', due: 'soon' }), TODAY);
  assert.deepEqual(reasons(unclearDue), ['due:unclear']);
  assert.equal(allowsNone(unclearDue, 'due'), true);
  const noDue = answerQuestion(unclearDue, 'due', NO_VALUE, TODAY);
  assert.deepEqual(noDue.questions, []);
  assert.equal(noDue.dueDate, null);

  const okProblem = buildReview('Fire door on floor 3 is fine.', extraction({ location: 'floor 3', problem: 'hinge squeaks' }), TODAY);
  assert.deepEqual(reasons(okProblem), ['problem:not_spoken']);
  assert.deepEqual(answerQuestion(okProblem, 'problem', NO_VALUE, TODAY).questions, []);

  const damaged = buildReview('Fire door on floor 3 is damaged.', extraction({ condition: 'damaged', location: 'floor 3' }), TODAY);
  assert.equal(allowsNone(damaged, 'problem'), false);
  assert.equal(allowsNone(damaged, 'location'), false);
  assert.deepEqual(reasons(answerQuestion(damaged, 'problem', NO_VALUE, TODAY)), ['problem:unclear']);
});

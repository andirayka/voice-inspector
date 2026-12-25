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

test('"not damaged" and "no visible damage" support ok, not damaged', () => {
  for (const sentence of ['The fire door in room 14 is not damaged.', 'No visible damage on the fire door in room 14.']) {
    const damaged = buildReview(sentence, extraction({ condition: 'damaged', location: 'room 14', problem: 'damage' }), TODAY);
    assert.equal(damaged.condition, null, sentence);
    assert.equal(reasons(damaged)[0], 'condition:not_spoken', sentence);
    const ok = buildReview(sentence, extraction({ location: 'room 14' }), TODAY);
    assert.deepEqual(ok.questions, [], sentence);
  }
});

test('"No, it\'s damaged" is not a negation of damaged', () => {
  const review = buildReview(
    "Fire door in room 14: no, it's damaged, the glass is cracked.",
    extraction({ condition: 'damaged', location: 'room 14', problem: 'the glass is cracked' }),
    TODAY,
  );
  assert.deepEqual(review.questions, []);
});

test('"isn\'t missing" does not support missing, and "isn\'t ok" asks which problem it is', () => {
  const notMissing = buildReview(
    "The fire door in room 14 isn't missing.",
    extraction({ condition: 'missing', location: 'room 14' }),
    TODAY,
  );
  assert.equal(notMissing.condition, null);
  assert.deepEqual(reasons(notMissing), ['condition:not_spoken']);

  const notOk = buildReview("The fire door in room 14 isn't ok.", extraction({ condition: 'damaged', location: 'room 14' }), TODAY);
  assert.deepEqual(reasons(notOk), ['condition:unclear']);
  const notOkAsOk = buildReview("The fire door in room 14 isn't ok.", extraction({ location: 'room 14' }), TODAY);
  assert.deepEqual(reasons(notOkAsOk), ['condition:not_spoken']);
});

test('"not working" supports damaged', () => {
  const review = buildReview(
    'The emergency light in the gym is not working.',
    extraction({ item: 'emergency_light', condition: 'damaged', location: 'the gym', problem: 'not working' }),
    TODAY,
  );
  assert.deepEqual(review.questions, []);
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

test('an item or condition the model left out is filled in only when the sentence names exactly one', () => {
  const empty = { item: null, condition: null, location: 'east corridor' } as const;
  const plain = buildReview('Extinguisher in the East Corridor is okay.', extraction(empty), TODAY);
  assert.deepEqual([plain.item, plain.condition, plain.questions], ['extinguisher', 'ok', []]);

  const two = buildReview('East corridor: the exit sign is fine but the emergency light is broken.', extraction(empty), TODAY);
  assert.deepEqual([two.item, two.condition], [null, null]);
  assert.deepEqual(reasons(two), ['item:missing', 'condition:missing']);

  const anyDoor = buildReview('The door in the east corridor is okay.', extraction(empty), TODAY);
  assert.deepEqual(reasons(anyDoor), ['item:missing']);

  const notOk = buildReview('Extinguisher in the east corridor is not okay.', extraction(empty), TODAY);
  assert.deepEqual(reasons(notOk), ['condition:missing']);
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

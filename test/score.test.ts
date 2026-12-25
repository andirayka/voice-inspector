import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Extraction } from '../src/domain/types.ts';
import { buildReview } from '../src/domain/review.ts';
import { CASES } from '../src/eval/cases.ts';
import { sameText, scoreCase, summarise } from '../src/eval/score.ts';

const TODAY = '2026-12-25';
const byId = (id: string) => {
  const found = CASES.find((c) => c.id === id);
  if (!found) throw new Error(id);
  return found;
};
const score = (id: string, actual: Extraction) => {
  const c = byId(id);
  return scoreCase(c, actual, buildReview(c.sentence, actual, TODAY), TODAY);
};

test('free text compares meaning, not articles, case or number words', () => {
  assert.ok(sameText('closer is loose', 'The closer is loose.'));
  assert.ok(sameText('Floor three', 'floor 3'));
  assert.ok(sameText('on floor 3', 'floor 3'));
  assert.ok(!sameText('floor 1', 'floor 12'));
  assert.ok(!sameText(null, 'floor 3'));
  assert.ok(sameText(null, null));
});

test('a perfect extraction is all correct and nothing slips through', () => {
  const result = score('complete-closer', byId('complete-closer').expected);
  assert.deepEqual(result.wrongAndUnasked, []);
  assert.ok(Object.values(result.correct).every(Boolean));
  assert.ok(result.questionsMatch);
});

test('a due phrase with the same date counts as correct', () => {
  const c = byId('complete-closer');
  const result = scoreCase(c, { ...c.expected, due: 'by Friday' }, buildReview(c.sentence, { ...c.expected, due: 'Friday' }, TODAY), TODAY);
  assert.equal(result.correct.due, true);
});

test('a wrong value that the review caught is inaccurate but not dangerous', () => {
  const actual = { ...byId('tricky-two-numbers').expected, location: 'floor 12' };
  const result = score('tricky-two-numbers', actual);
  assert.equal(result.correct.location, false);
  assert.deepEqual(result.wrongAndUnasked, []);
  assert.equal(result.questionsMatch, false);
});

test('a wrong value with no question is counted as wrong and unasked', () => {
  // The model calls an unnamed thing "other": nothing contradicts it, so it would be saved.
  const actual = { ...byId('missing-item').expected, item: 'other' as const };
  const result = score('missing-item', actual);
  assert.deepEqual(result.wrongAndUnasked, ['item']);
});

test('summarise reports per-field accuracy and the total wrong-and-unasked', () => {
  const good = score('complete-closer', byId('complete-closer').expected);
  const bad = score('missing-item', { ...byId('missing-item').expected, item: 'other' });
  const summary = summarise([good, bad]);
  assert.equal(summary.cases, 2);
  assert.equal(summary.fieldAccuracy.item, 0.5);
  assert.equal(summary.fieldAccuracy.location, 1);
  assert.equal(summary.wrongAndUnasked, 1);
  assert.equal(summary.questionsMatched, 1);
});

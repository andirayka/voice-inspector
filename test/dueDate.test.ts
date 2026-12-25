import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDueDate } from '../src/domain/dueDate.ts';

// 2026-12-25 is a Friday.
const FRIDAY = '2026-12-25';

test('today and tomorrow, including across the year boundary', () => {
  assert.equal(resolveDueDate('today', FRIDAY), '2026-12-25');
  assert.equal(resolveDueDate('Tomorrow.', '2026-12-31'), '2027-01-01');
  assert.equal(resolveDueDate('tomorrow', '2028-02-28'), '2028-02-29');
});

test('a weekday is the next one strictly after today', () => {
  assert.equal(resolveDueDate('Friday', FRIDAY), '2027-01-01');
  assert.equal(resolveDueDate('Saturday', FRIDAY), '2026-12-26');
  assert.equal(resolveDueDate('by Thursday', FRIDAY), '2026-12-31');
  assert.equal(resolveDueDate('on Monday', FRIDAY), '2026-12-28');
});

test('"in N days" and "in N weeks" accept digits and words', () => {
  assert.equal(resolveDueDate('in 3 days', '2026-12-30'), '2027-01-02');
  assert.equal(resolveDueDate('in three days', '2026-12-30'), '2027-01-02');
  assert.equal(resolveDueDate('in two weeks', FRIDAY), '2027-01-08');
  assert.equal(resolveDueDate('in a week', FRIDAY), '2027-01-01');
});

test('days are counted on the calendar, not in hours, around daylight saving changes', () => {
  assert.equal(resolveDueDate('in 1 day', '2026-03-28'), '2026-03-29'); // Europe springs forward
  assert.equal(resolveDueDate('tomorrow', '2026-03-08'), '2026-03-09'); // US springs forward
  assert.equal(resolveDueDate('in 7 days', '2026-10-25'), '2026-11-01'); // Europe falls back
});

test('a month and day is the next occurrence, across the year boundary', () => {
  assert.equal(resolveDueDate('January 5', FRIDAY), '2027-01-05');
  assert.equal(resolveDueDate('5 January', FRIDAY), '2027-01-05');
  assert.equal(resolveDueDate('January 5th', FRIDAY), '2027-01-05');
  assert.equal(resolveDueDate('December 24', FRIDAY), '2027-12-24');
  assert.equal(resolveDueDate('December 25', FRIDAY), '2026-12-25');
  assert.equal(resolveDueDate('March 1', '2028-02-28'), '2028-03-01');
});

test('February 29 waits for a leap year; February 30 never exists', () => {
  assert.equal(resolveDueDate('February 29', FRIDAY), '2028-02-29');
  assert.equal(resolveDueDate('February 30', FRIDAY), null);
  assert.equal(resolveDueDate('April 31', FRIDAY), null);
});

test('phrases without a single meaning are unclear', () => {
  for (const phrase of ['next Friday', 'soon', 'Friday or Monday', 'end of the month', 'in a few days', '']) {
    assert.equal(resolveDueDate(phrase, FRIDAY), null, phrase);
  }
});

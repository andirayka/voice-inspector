// Checks the app's promises on a release build, with airplane mode on:
//   npm run verify:emulator
// The saved records are read from the app's own database, not from the screen.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

import { resolveDueDate } from '../src/domain/dueDate.ts';
import type { Review, SavedRecord } from '../src/domain/types.ts';
import { adb, APP, DEVICE, ensureModels, install, kill, node, open, pid, root, screenshot, scrollTo, seen, tap, tapNode, waitFor } from './device.ts';

const APK = process.env.APK ?? 'android/app/build/outputs/apk/release/app-release.apk';
const DB = `/data/data/${APP}/files/SQLite/voice-inspector.db`;
const MODEL_TIMEOUT = 180_000; // an emulator that swaps memory is slow

const lines: string[] = [];
const say = (line: string) => {
  console.log(line);
  lines.push(line);
};
const pass = (line: string) => say(`  PASS  ${line}`);

const records = (): SavedRecord[] =>
  root(`sqlite3 ${DB} "select record from records order by confirmed_at"`)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const saved = (column: 'transcript' | 'review') => root(`sqlite3 ${DB} "select ${column} from draft"`).trim();
const draft = () => root(`sqlite3 ${DB} "select id, transcript is not null, review is not null from draft"`).trim();

const today = adb('shell', 'date', '+%Y-%m-%d').trim();

async function review(sample: string) {
  await tap(`home-sample-${sample}`);
  await seen('review-screen', MODEL_TIMEOUT);
}

/** Answers until the app allows the confirmation. */
async function confirmEnabled() {
  await waitFor('Confirm to be allowed', () => {
    const button = node('review-confirm');
    if (!button) adb('shell', 'input', 'swipe', '360', '1100', '360', '600', '200');
    return button?.enabled;
  });
}

async function main() {
  mkdirSync('docs/evidence', { recursive: true });
  mkdirSync('docs/screenshots', { recursive: true });
  say(`${new Date().toISOString()}  ${DEVICE}  API ${adb('shell', 'getprop', 'ro.build.version.sdk').trim()}  release build`);

  install(APK);
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable');
  await ensureModels();
  adb('shell', 'am', 'force-stop', APP);
  root(`rm -f ${DB} ${DB}-wal ${DB}-shm`);
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');

  say('\nOFFLINE  Everything below runs in airplane mode');
  await waitFor('no network', () => /Active default network: none/.test(adb('shell', 'dumpsys', 'connectivity')));
  pass('Android reports no active network');

  say('\nCOMPLETE  A sentence with every fact');
  open();
  await seen('home-screen');
  await review('door');
  screenshot('docs/screenshots/review.png');
  assert.deepEqual(records(), [], 'nothing may be saved before the confirmation');
  pass('the review is on screen and nothing is saved yet');
  await confirmEnabled();
  await tap('review-confirm', 2);
  await seen('home-screen');
  assert.equal(records().length, 1);
  pass('two fast taps on Confirm made one record');
  const door = records()[0]!;
  assert.equal(door.item, 'fire_door');
  assert.equal(door.condition, 'damaged');
  assert.match(door.location, /floor (3|three)/i);
  assert.equal(door.dueDate, resolveDueDate('Friday', today));
  pass(`the record matches the sentence: ${JSON.stringify(door)}`);
  screenshot('docs/screenshots/saved.png');

  say('\nUNCLEAR  "Something is wrong with the extinguisher"');
  await review('vague');
  screenshot('docs/screenshots/questions.png');
  await scrollTo('review-question-location');
  await tap('review-confirm');
  assert.equal(records().length, 1);
  pass('the app asks for the place, and Confirm does nothing while a question is open');

  say('\nKILLED IN REVIEW  The process ends while a question is open');
  const waiting = draft();
  await kill();
  assert.equal(pid(), '');
  open();
  await seen('review-screen');
  await scrollTo('review-question-location');
  assert.equal(draft(), waiting);
  assert.equal(records().length, 1);
  pass('the reopened app shows the same question, and nothing was saved');
  await tap('review-discard');
  await seen('home-screen');
  assert.equal(draft(), '');
  pass('Discard removed the draft');

  say('\nKILLED WHILE THINKING  The process ends after listening, before the record is filled in');
  // The model may finish before the kill arrives. Then there is nothing to test, so try again.
  for (let attempt = 1; ; attempt++) {
    await tap('home-sample-corrected');
    await waitFor('the transcript', () => /\|1\|[01]$/.test(draft()), MODEL_TIMEOUT);
    await kill();
    if (draft().endsWith('|1|0')) break;
    assert.ok(attempt < 4, 'the model always finished before the app could be killed');
    open();
    await tap('review-discard');
    await seen('home-screen');
  }
  // Mark the saved transcript. Only an app that goes on from it, and does not listen again, can show the mark.
  root(`sqlite3 ${DB} "update draft set transcript = transcript || char(32) || hex(171)"`);
  const heard = saved('transcript');
  assert.match(heard, / 313731$/);
  open();
  await seen('review-screen', MODEL_TIMEOUT);
  const corrected: Review = JSON.parse(saved('review'));
  assert.equal(corrected.transcript, heard);
  pass('the reopened app went on with the saved transcript and did not listen again');
  assert.match(heard, /floor (2|two)\b.*floor (4|four)\b/i);
  if (corrected.location === null) assert.ok(corrected.questions.some(({ field }) => field === 'location'));
  else assert.match(corrected.location, /floor (4|four)\b/i);
  assert.doesNotMatch(corrected.location ?? '', /two|2/i, 'the place the speaker took back must not be accepted');
  assert.equal(records().length, 1);
  pass(`"floor two, sorry, floor four" became ${corrected.location ?? 'a question'}, and nothing was saved`);
  screenshot('docs/screenshots/corrected.png');
  await tap('review-discard');
  await seen('home-screen');

  say('\nCANCEL  While the model works');
  await tap('home-sample-soon');
  // Whichever step is on screen: both are over in seconds, so there is no time to look twice.
  tapNode(await waitFor('a Cancel button', () => node('transcribing-cancel') ?? node('extracting-cancel')));
  await seen('home-screen');
  assert.equal(draft(), '');
  pass('Cancel went home and left no draft');

  say('\nALL SCENARIOS PASSED');
}

try {
  await main();
} catch (error) {
  say(`\nFAILED  ${error instanceof Error ? error.stack : error}`);
  screenshot('docs/evidence/failure.png');
  process.exitCode = 1;
} finally {
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable');
  if (!process.exitCode) writeFileSync('docs/evidence/verify-emulator.log', lines.join('\n') + '\n');
}

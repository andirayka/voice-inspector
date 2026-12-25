// Checks the app's promises on a release build, with airplane mode on:
//   npm run verify:emulator
// The saved records are read from the app's own database, not from the screen.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

import { resolveDueDate } from '../src/domain/dueDate.ts';
import type { SavedRecord } from '../src/domain/types.ts';
import { adb, APP, DEVICE, ensureModels, install, kill, node, open, pid, root, screenshot, seen, tap, waitFor } from './device.ts';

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
  await seen('review-question-location');
  screenshot('docs/screenshots/questions.png');
  await tap('review-confirm');
  assert.equal(records().length, 1);
  pass('the app asks for the place, and Confirm does nothing while a question is open');

  say('\nKILLED IN REVIEW  The process ends while a question is open');
  const waiting = draft();
  await kill();
  assert.equal(pid(), '');
  open();
  await seen('review-question-location');
  assert.equal(draft(), waiting);
  assert.equal(records().length, 1);
  pass('the reopened app shows the same question, and nothing was saved');
  await tap('review-discard');
  await seen('home-screen');
  assert.equal(draft(), '');
  pass('Discard removed the draft');

  say('\nKILLED WHILE THINKING  The process ends after listening, before the record is filled in');
  await tap('home-sample-corrected');
  await seen('extracting-screen', MODEL_TIMEOUT);
  const heard = draft();
  assert.match(heard, /\|1\|0$/);
  await kill();
  open();
  await seen('extracting-screen');
  assert.equal(draft(), heard);
  pass('the reopened app went on with the saved transcript and did not listen again');
  await seen('review-screen', MODEL_TIMEOUT);
  const location = node('review-field-location')?.desc ?? node('review-field-location')?.text ?? '';
  assert.doesNotMatch(location, /two|2/, 'the place the speaker took back must not be accepted');
  assert.equal(records().length, 1);
  pass('"floor two, sorry, floor four" did not become floor two, and nothing was saved');
  screenshot('docs/screenshots/corrected.png');
  await tap('review-discard');
  await seen('home-screen');

  say('\nCANCEL  While the model works');
  await tap('home-sample-soon');
  await seen('transcribing-screen');
  await tap('transcribing-cancel');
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

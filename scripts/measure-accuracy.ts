// Speaks the 30 fixed sentences with a macOS voice, runs them through both models on the
// device, and scores the result:
//   npm run measure:accuracy
// A computer voice in a silent room is easier than a person in a stairwell. Read the numbers so.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { buildReview } from '../src/domain/review.ts';
import type { Extraction } from '../src/domain/types.ts';
import { CASES } from '../src/eval/cases.ts';
import { scoreCase, summarise } from '../src/eval/score.ts';
import { adb, APP, DEVICE, ensureModels, install, node, open, root, seen, tap, waitFor } from './device.ts';

const APK = process.env.APK ?? 'android/app/build/outputs/apk/release/app-release.apk';
const FOLDER = `/storage/emulated/0/Android/data/${APP}/files/accuracy`;
const TODAY = '2026-12-25'; // fixed, so that a rerun on another day scores the same
const EMPTY: Extraction = { item: null, condition: null, location: null, problem: null, due: null };

type Measured = { id: string; transcript: string; transcribeMs: number; extraction: Extraction | null; extractMs: number; error: string | null };

mkdirSync('docs/evidence', { recursive: true });
const audio = mkdtempSync(path.join(tmpdir(), 'voice-inspector-'));
try {
  CASES.forEach(({ id, sentence }, i) => {
    const voice = i % 2 ? 'Daniel' : 'Samantha';
    execFileSync('say', ['-v', voice, '-o', path.join(audio, `${id}.wav`), '--file-format=WAVE', '--data-format=LEI16@16000', sentence]);
  });

  install(APK);
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable');
  await ensureModels();
  adb('shell', 'rm', '-rf', FOLDER);
  adb('push', audio, FOLDER);
  // adb creates the folder as another user, and then the app cannot see it.
  root(`chown -R $(stat -c %u /data/data/${APP}) ${FOLDER.replace('/storage/emulated', '/data/media')}`);

  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');
  adb('shell', 'am', 'force-stop', APP);
  open();
  await seen('home-screen');
  await tap('accuracy-start');
  await waitFor('the accuracy test', () => {
    const text = node('accuracy-progress')?.text ?? '';
    if (text.includes('failed')) throw new Error(text);
    return text.includes('finished');
  }, 20 * 60_000);

  const raw = JSON.parse(adb('exec-out', 'cat', `${FOLDER}/results.json`)) as {
    speechLoadMs: number;
    languageLoadMs: number;
    results: Measured[];
  };
  const scored = CASES.map((testCase) => {
    const result = raw.results.find(({ id }) => id === testCase.id);
    if (!result) throw new Error(`No result for ${testCase.id}`);
    const extraction = result.extraction ?? EMPTY;
    const review = buildReview(result.transcript, extraction, TODAY);
    return { case: testCase, ...result, review, score: scoreCase(testCase, extraction, review, TODAY) };
  });
  const summary = summarise(scored.map(({ score }) => score));
  // Without the checks, every value the model returned would have been saved.
  const unchecked = scored.reduce((sum, { score }) => sum + Object.values(score.correct).filter((ok) => !ok).length, 0);
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

  const report = {
    date: new Date().toISOString(),
    device: `${DEVICE}, API ${adb('shell', 'getprop', 'ro.build.version.sdk').trim()}, emulator, release build`,
    voice: 'macOS say: Samantha and Daniel',
    speechLoadMs: raw.speechLoadMs,
    languageLoadMs: raw.languageLoadMs,
    medianTranscribeMs: median(raw.results.map(({ transcribeMs }) => transcribeMs)),
    medianExtractMs: median(raw.results.map(({ extractMs }) => extractMs)),
    // Scored as if the model had returned nothing.
    failedExtractions: raw.results.filter(({ error }) => error !== null).length,
    wrongFieldsFromModel: unchecked,
    ...summary,
    results: scored,
  };
  writeFileSync('docs/evidence/accuracy.json', JSON.stringify(report, null, 2) + '\n');

  const { results, ...numbers } = report;
  console.log(numbers);
  for (const { case: c, transcript, extraction, error, review, score } of results) {
    if (error !== null) console.log(`\n${c.id}\n  FAILED    ${error}`);
    if (score.questionsMatch && score.wrongAndUnasked.length === 0) continue;
    console.log(`\n${c.id}\n  heard     ${transcript}\n  model     ${JSON.stringify(extraction)}`);
    console.log(`  asked     ${review.questions.map((q) => `${q.field}:${q.reason}`).join(', ') || 'nothing'}`);
    console.log(`  passed unasked but wrong: ${score.wrongAndUnasked.join(', ') || 'none'}`);
  }
} finally {
  rmSync(audio, { recursive: true, force: true });
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable');
}

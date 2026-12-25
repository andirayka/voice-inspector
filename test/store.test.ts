import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { Review } from '../src/domain/types.ts';
import {
  confirmDraft,
  discardDraft,
  listRecords,
  loadDraft,
  migrate,
  saveReview,
  saveTranscript,
  startDraft,
} from '../src/store/index.ts';
import { nodeDb } from './node-db.ts';

const TRANSCRIPT = 'The fire door on floor 3 is damaged, the closer is loose, fix it by 2027-01-08.';
const DAY = '2026-12-25';
const AT = '2026-12-25T09:00:00.000Z';

const review = (questions: Review['questions'] = []): Review => ({
  transcript: TRANSCRIPT,
  item: 'fire_door',
  condition: 'damaged',
  location: 'floor 3',
  problem: 'the closer is loose',
  dueDate: '2027-01-08',
  questions,
});

/** A database file, opened again the way the app opens it after being killed. */
function phone() {
  const file = join(mkdtempSync(join(tmpdir(), 'voice-inspector-')), 'app.db');
  return async () => {
    const db = nodeDb(new DatabaseSync(file));
    await migrate(db);
    return db;
  };
}

test('after each finished step, reopening continues from that step', async () => {
  const open = phone();
  await startDraft(await open(), 'd1', '/rec/1.wav', DAY);
  assert.deepEqual(await loadDraft(await open()), { id: 'd1', step: 'recorded', wavPath: '/rec/1.wav', recordedOn: DAY });

  await saveTranscript(await open(), 'd1', TRANSCRIPT);
  assert.deepEqual(await loadDraft(await open()), {
    id: 'd1',
    step: 'transcribed',
    wavPath: '/rec/1.wav',
    recordedOn: DAY,
    transcript: TRANSCRIPT,
  });

  await saveReview(await open(), 'd1', review());
  const db = await open();
  assert.deepEqual(await loadDraft(db), {
    id: 'd1',
    step: 'reviewed',
    wavPath: '/rec/1.wav',
    recordedOn: DAY,
    transcript: TRANSCRIPT,
    review: review(),
  });
  assert.deepEqual(await listRecords(db), [], 'nothing is saved without a confirmation');
});

test('the draft keeps the day it was recorded, and an old database without it still opens', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'voice-inspector-')), 'app.db');
  const spike = new DatabaseSync(file);
  spike.exec(`CREATE TABLE draft (only_row INTEGER PRIMARY KEY, id TEXT NOT NULL, wav_path TEXT NOT NULL, transcript TEXT, review TEXT);
    CREATE TABLE records (id TEXT PRIMARY KEY, record TEXT NOT NULL, confirmed_at TEXT NOT NULL);
    INSERT INTO draft VALUES (1, 'old', '/rec/old.wav', NULL, NULL);
    INSERT INTO records VALUES ('r1', '{"id":"r1"}', '${AT}');`);
  const db = nodeDb(new DatabaseSync(file));
  await migrate(db);
  await migrate(db);
  assert.equal(await loadDraft(db), null, 'a spike draft has no recording day, so it is dropped');
  assert.equal((await listRecords(db)).length, 1, 'saved records are kept');
  await startDraft(db, 'd1', '/rec/1.wav', '2026-12-25');
  await saveTranscript(db, 'd1', TRANSCRIPT);
  assert.equal((await loadDraft(nodeDb(new DatabaseSync(file))))?.recordedOn, '2026-12-25');
});

test('a finished step is not written again', async () => {
  const db = await phone()();
  await startDraft(db, 'd1', '/rec/1.wav', DAY);
  await saveTranscript(db, 'd1', TRANSCRIPT);
  assert.equal(await saveTranscript(db, 'd1', 'a second transcription'), null);
  assert.equal((await loadDraft(db))?.step, 'transcribed');
  await assert.rejects(startDraft(db, 'd2', '/rec/2.wav', DAY), 'a second draft is refused');
});

test('confirming twice, or again after reopening, makes one record', async () => {
  const open = phone();
  const db = await open();
  await startDraft(db, 'd1', '/rec/1.wav', DAY);
  await saveTranscript(db, 'd1', TRANSCRIPT);
  await saveReview(db, 'd1', review());

  const [first, second] = await Promise.all([confirmDraft(db, 'd1', AT), confirmDraft(db, 'd1', AT)]);
  const again = await confirmDraft(await open(), 'd1', '2026-12-25T10:00:00.000Z');
  assert.deepEqual(second, first);
  assert.deepEqual(again, first);
  assert.equal(first.id, 'd1');
  assert.equal(first.confirmedAt, AT);
  assert.equal('questions' in first, false);

  const reopened = await open();
  assert.deepEqual(await listRecords(reopened), [first]);
  assert.equal(await loadDraft(reopened), null);
});

test('confirm is refused while a question is open, and before the review', async () => {
  const db = await phone()();
  await startDraft(db, 'd1', '/rec/1.wav', DAY);
  await saveTranscript(db, 'd1', TRANSCRIPT);
  await assert.rejects(confirmDraft(db, 'd1', AT), /not been reviewed/);

  await saveReview(db, 'd1', { ...review([{ field: 'location', reason: 'not_spoken', rejected: 'Floor 4' }]), location: null });
  await assert.rejects(confirmDraft(db, 'd1', AT), /still has questions/);
  assert.deepEqual(await listRecords(db), []);
  assert.equal((await loadDraft(db))?.step, 'reviewed', 'the draft is kept');

  await saveReview(db, 'd1', review());
  assert.equal((await confirmDraft(db, 'd1', AT)).location, 'floor 3');
});

test('cancel and discard remove the draft, and a late result for it is ignored', async () => {
  const open = phone();
  const db = await open();
  await startDraft(db, 'd1', '/rec/1.wav', DAY);
  await discardDraft(db, 'd1');
  assert.equal(await saveTranscript(db, 'd1', TRANSCRIPT), null, 'the cancelled transcription finished late');
  assert.equal(await loadDraft(await open()), null);

  await startDraft(db, 'd2', '/rec/2.wav', DAY);
  await saveTranscript(db, 'd2', TRANSCRIPT);
  await saveReview(db, 'd2', review());
  await discardDraft(db, 'd2');
  assert.equal(await saveReview(db, 'd2', review()), null);
  await assert.rejects(confirmDraft(db, 'd2', AT), /no draft/);
  assert.equal(await loadDraft(await open()), null);
  assert.deepEqual(await listRecords(db), []);
});

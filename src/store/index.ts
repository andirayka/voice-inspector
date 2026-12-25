// The phone's database: at most one draft, and the records the inspector confirmed.
// The draft is written after every finished step, so a killed app continues where it stopped.
import type { Review, SavedRecord } from '../domain/types.ts';

/** The part of expo-sqlite's database that the store needs. Node implements it with node:sqlite. */
export interface Db {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: (string | null)[]): Promise<{ changes: number | bigint }>;
  getAllAsync<T>(sql: string, ...params: (string | null)[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: (string | null)[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

/** The last finished step decides what the app does next. */
/** `recordedOn` is the local day the sentence was spoken: "tomorrow" counts from it. */
type Started = { id: string; wavPath: string; recordedOn: string };
export type Draft =
  | (Started & { step: 'recorded' })
  | (Started & { step: 'transcribed'; transcript: string })
  | (Started & { step: 'reviewed'; transcript: string; review: Review });

/**
 * Version 1 added `recorded_on`. A database from before it has no version; its draft
 * cannot say which day "tomorrow" meant, so it is dropped. Saved records are kept.
 */
export async function migrate(db: Db) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (row!.user_version >= 1) return;
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS draft;
      CREATE TABLE draft (
        only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
        id TEXT NOT NULL,             -- becomes the record's id, so confirming twice cannot make two
        wav_path TEXT NOT NULL,
        recorded_on TEXT NOT NULL,    -- local YYYY-MM-DD
        transcript TEXT,
        review TEXT                   -- JSON
      );
      CREATE TABLE IF NOT EXISTS records (
        id TEXT PRIMARY KEY,
        record TEXT NOT NULL,         -- JSON
        confirmed_at TEXT NOT NULL
      );
      PRAGMA user_version = 1;
    `);
  });
}

type DraftRow = { id: string; wav_path: string; recorded_on: string; transcript: string | null; review: string | null };

export async function loadDraft(db: Db): Promise<Draft | null> {
  const row = await db.getFirstAsync<DraftRow>('SELECT id, wav_path, recorded_on, transcript, review FROM draft');
  if (!row) return null;
  const started = { id: row.id, wavPath: row.wav_path, recordedOn: row.recorded_on };
  const { transcript, review } = row;
  if (transcript === null) return { ...started, step: 'recorded' };
  if (review === null) return { ...started, step: 'transcribed', transcript };
  return { ...started, step: 'reviewed', transcript, review: JSON.parse(review) };
}

/** Fails if a draft already exists: the inspector finishes or discards it first. */
export async function startDraft(db: Db, id: string, wavPath: string, recordedOn: string): Promise<Draft> {
  await db.runAsync(
    'INSERT INTO draft (only_row, id, wav_path, recorded_on) VALUES (1, ?, ?, ?)',
    id,
    wavPath,
    recordedOn,
  );
  return { id, step: 'recorded', wavPath, recordedOn };
}

/**
 * Each write names the draft and the step it finishes. A late answer for a cancelled
 * draft, or a step that already finished, changes nothing and returns null.
 */
export async function saveTranscript(db: Db, id: string, transcript: string): Promise<Draft | null> {
  const result = await db.runAsync(
    'UPDATE draft SET transcript = ? WHERE id = ? AND transcript IS NULL',
    transcript,
    id,
  );
  return Number(result.changes) === 1 ? loadDraft(db) : null;
}

/** Writes the first review, and every review after the inspector answers a question. */
export async function saveReview(db: Db, id: string, review: Review): Promise<Draft | null> {
  const result = await db.runAsync(
    'UPDATE draft SET review = ? WHERE id = ? AND transcript IS NOT NULL',
    JSON.stringify(review),
    id,
  );
  return Number(result.changes) === 1 ? loadDraft(db) : null;
}

/** Cancel and Discard both end here. */
export async function discardDraft(db: Db, id: string) {
  await db.runAsync('DELETE FROM draft WHERE id = ?', id);
}

// One connection cannot hold two transactions at once, so a double tap waits for the first.
let confirming: Promise<unknown> = Promise.resolve();

/**
 * Moves the draft to the records in one transaction. Confirming the same draft again
 * returns the record already saved.
 */
export function confirmDraft(db: Db, id: string, confirmedAt: string): Promise<SavedRecord> {
  const next = confirming.catch(() => {}).then(() => moveToRecords(db, id, confirmedAt));
  confirming = next;
  return next;
}

async function moveToRecords(db: Db, id: string, confirmedAt: string): Promise<SavedRecord> {
  let saved: SavedRecord | null = null;
  await db.withTransactionAsync(async () => {
    saved = await findRecord(db, id);
    if (saved) return;
    const draft = await loadDraft(db);
    if (!draft || draft.id !== id) throw new Error('There is no draft to confirm.');
    if (draft.step !== 'reviewed') throw new Error('The draft has not been reviewed yet.');
    const { questions, item, condition, location, ...rest } = draft.review;
    if (questions.length > 0 || item === null || condition === null || location === null) {
      throw new Error('The review still has questions.');
    }
    saved = { ...rest, id, item, condition, location, confirmedAt };
    await db.runAsync(
      'INSERT INTO records (id, record, confirmed_at) VALUES (?, ?, ?)',
      id,
      JSON.stringify(saved),
      confirmedAt,
    );
    await db.runAsync('DELETE FROM draft WHERE id = ?', id);
  });
  return saved!;
}

async function findRecord(db: Db, id: string): Promise<SavedRecord | null> {
  const row = await db.getFirstAsync<{ record: string }>('SELECT record FROM records WHERE id = ?', id);
  return row && JSON.parse(row.record);
}

/** Newest first. */
export async function listRecords(db: Db): Promise<SavedRecord[]> {
  const rows = await db.getAllAsync<{ record: string }>('SELECT record FROM records ORDER BY confirmed_at DESC');
  return rows.map((row) => JSON.parse(row.record));
}

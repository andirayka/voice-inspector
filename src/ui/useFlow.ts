// Runs one inspection: record, transcribe, extract, review, confirm. Every finished step is
// in the database before the next starts, so opening the app again continues from there.
import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { answerQuestion, buildReview } from '../domain/review.ts';
import type { FieldName, Review, SavedRecord } from '../domain/types.ts';
import { deleteRecording, engine, startRecording } from '../engine/index.ts';
import { deleteRecordingsExcept } from '../engine/recorder.ts';
import * as store from '../store/index.ts';
import type { Db, Draft } from '../store/index.ts';

export type Phase =
  | { name: 'loading' }
  | { name: 'home'; records: SavedRecord[] }
  | { name: 'recording'; started: boolean }
  | { name: 'transcribing' }
  | { name: 'extracting' }
  | { name: 'review'; draftId: string; review: Review; busy: boolean }
  | { name: 'failed'; message: string; hasDraft: boolean };

const pad = (n: number) => String(n).padStart(2, '0');

/** The phone's local calendar date, YYYY-MM-DD. */
export function localDate(days = 0, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useFlow() {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });
  // Refs, not state: the AppState and back handlers are registered once and must see the latest.
  const db = useRef<Db | null>(null);
  const draftInUse = useRef<{ id: string; wavPath: string } | null>(null);
  const running = useRef<AbortController | null>(null);
  // Every Record, sample, Try again and Cancel starts a new run. Work from an older run is stale:
  // it writes nothing, and a recording it made is deleted.
  const run = useRef(0);
  // The run that owns the screen until it reaches a result. Taps that would start another are ignored.
  const inFlight = useRef<number | null>(null);
  const recorder = useRef<{ run: number; stop: () => Promise<string> } | null>(null);
  // Settles once the microphone of the last Record is off, so a new one never starts beside it.
  const micOff = useRef<Promise<void>>(Promise.resolve());

  const isCurrent = (token: number) => token === run.current;
  const fail = (error: unknown) => setPhase({ name: 'failed', message: messageOf(error), hasDraft: !!draftInUse.current });

  async function showHome() {
    draftInUse.current = null;
    setPhase({ name: 'home', records: await store.listRecords(db.current!) });
  }

  /** Runs only the steps that have not finished. A cancelled or stale run writes nothing. */
  async function continueDraft(start: Draft, token: number) {
    const controller = new AbortController();
    running.current = controller;
    draftInUse.current = start;
    const { signal } = controller;
    const live = () => !signal.aborted && isCurrent(token);
    let draft: Draft | null = start;
    try {
      if (draft.step === 'recorded') {
        setPhase({ name: 'transcribing' });
        const transcript = await engine.transcribe(draft.wavPath, signal);
        if (!live()) return;
        draft = await store.saveTranscript(db.current!, draft.id, transcript);
      }
      if (draft?.step === 'transcribed') {
        setPhase({ name: 'extracting' });
        const extraction = await engine.extract(draft.transcript, signal);
        if (!live()) return;
        // "Tomorrow" counts from the day it was said, even if the app is reopened days later.
        const review = buildReview(draft.transcript, extraction, draft.recordedOn);
        draft = await store.saveReview(db.current!, draft.id, review);
      }
      if (draft?.step === 'reviewed' && live()) {
        setPhase({ name: 'review', draftId: draft.id, review: draft.review, busy: false });
      }
    } catch (error) {
      if (live()) fail(error);
    }
  }

  /** Starts a run unless one is still working. Returns its token, or null when ignored. */
  function claim(): number | null {
    if (inFlight.current !== null) return null;
    const token = ++run.current;
    inFlight.current = token;
    return token;
  }

  function release(token: number) {
    if (inFlight.current === token) inFlight.current = null;
  }

  useEffect(() => {
    (async () => {
      const opened = await openDatabaseAsync('voice-inspector.db');
      await store.migrate(opened);
      db.current = opened;
      const draft = await store.loadDraft(opened);
      // Nothing can be recording yet: the record button is not on screen while this runs.
      await deleteRecordingsExcept(draft?.wavPath ?? null);
      if (!draft) return showHome();
      const token = claim()!;
      await continueDraft(draft, token).finally(() => release(token));
    })().catch(fail);

    // Android may take the microphone away in the background: keep what was said so far.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' && recorder.current) void stop();
    });
    return () => subscription.remove();
  }, []);

  async function begin(wavPath: string, token: number) {
    const draft = await store.startDraft(db.current!, randomUUID(), wavPath, localDate());
    if (!isCurrent(token)) {
      await store.discardDraft(db.current!, draft.id);
      return deleteRecording(wavPath);
    }
    await continueDraft(draft, token);
  }

  async function record() {
    const token = claim();
    if (token === null) return;
    setPhase({ name: 'recording', started: false });
    const previous = micOff.current;
    let off!: () => void;
    micOff.current = new Promise((resolve) => (off = resolve));
    try {
      await previous;
      if (!isCurrent(token)) return off();
      const started = await startRecording();
      if (!isCurrent(token)) {
        try {
          await deleteRecording(await started.stop());
        } finally {
          off();
        }
        return;
      }
      recorder.current = {
        run: token,
        stop: () => started.stop().finally(off),
      };
      setPhase({ name: 'recording', started: true });
    } catch (error) {
      off();
      release(token);
      if (isCurrent(token)) fail(error);
    }
  }

  async function stop() {
    const active = recorder.current;
    recorder.current = null;
    if (!active) return;
    try {
      const wavPath = await active.stop();
      // Cancel was tapped while the microphone was stopping.
      if (!isCurrent(active.run)) return await deleteRecording(wavPath);
      await begin(wavPath, active.run);
    } catch (error) {
      if (isCurrent(active.run)) fail(error);
    } finally {
      release(active.run);
    }
  }

  /** Cancel on any screen before the review: stop the work and drop the draft. */
  async function cancel() {
    run.current++;
    inFlight.current = null;
    const active = recorder.current;
    recorder.current = null;
    running.current?.abort();
    try {
      if (active) await deleteRecording(await active.stop());
      if (draftInUse.current) {
        await store.discardDraft(db.current!, draftInUse.current.id);
        await deleteRecording(draftInUse.current.wavPath);
      }
      await showHome();
    } catch (error) {
      fail(error);
    }
  }

  async function answer(field: FieldName, value: string) {
    if (phase.name !== 'review') return;
    try {
      // An answer typed now means now: "tomorrow" is the day after the inspector typed it.
      const review = answerQuestion(phase.review, field, value, localDate());
      const draft = await store.saveReview(db.current!, phase.draftId, review);
      if (draft?.step === 'reviewed') setPhase({ ...phase, review: draft.review });
    } catch (error) {
      fail(error);
    }
  }

  async function confirm() {
    if (phase.name !== 'review' || phase.busy) return;
    setPhase({ ...phase, busy: true });
    try {
      await store.confirmDraft(db.current!, phase.draftId, new Date().toISOString());
      if (draftInUse.current) await deleteRecording(draftInUse.current.wavPath);
      await showHome();
    } catch (error) {
      fail(error);
    }
  }

  /** Starts a run with the guard held, so a double tap cannot start two. */
  function once(task: (token: number) => Promise<void>) {
    const token = claim();
    if (token === null) return;
    task(token)
      .catch((error) => isCurrent(token) && fail(error))
      .finally(() => release(token));
  }

  /** From the last finished step; with no draft left, back to the start. */
  async function retry(token: number) {
    const draft = await store.loadDraft(db.current!);
    if (draft) await continueDraft(draft, token);
    else await showHome();
  }

  return {
    phase,
    record: () => void record(),
    useSample: (wavPath: string) => once((token) => begin(wavPath, token)),
    stop: () => void stop(),
    cancel: () => void cancel(),
    discard: () => void cancel(),
    answer: (field: FieldName, value: string) => void answer(field, value),
    confirm: () => void confirm(),
    retry: () => once(retry),
  };
}

export type Flow = ReturnType<typeof useFlow>;

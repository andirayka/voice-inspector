// Runs one inspection: record, transcribe, extract, review, confirm. Every finished step is
// in the database before the next starts, so opening the app again continues from there.
import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { answerQuestion, buildReview } from '../domain/review.ts';
import type { FieldName, Review, SavedRecord } from '../domain/types.ts';
import { deleteRecording, engine, startRecording } from '../engine/index.ts';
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
  const recorder = useRef<{ stop: () => Promise<string> } | null>(null);
  const wantsRecording = useRef(false);

  const fail = (error: unknown) => setPhase({ name: 'failed', message: messageOf(error), hasDraft: !!draftInUse.current });

  async function showHome() {
    draftInUse.current = null;
    setPhase({ name: 'home', records: await store.listRecords(db.current!) });
  }

  /** Runs only the steps that have not finished. A cancelled run writes nothing. */
  async function continueDraft(start: Draft) {
    const controller = new AbortController();
    running.current = controller;
    draftInUse.current = start;
    const { signal } = controller;
    let draft: Draft | null = start;
    try {
      if (draft.step === 'recorded') {
        setPhase({ name: 'transcribing' });
        const transcript = await engine.transcribe(draft.wavPath, signal);
        if (signal.aborted) return;
        draft = await store.saveTranscript(db.current!, draft.id, transcript);
      }
      if (draft?.step === 'transcribed') {
        setPhase({ name: 'extracting' });
        const extraction = await engine.extract(draft.transcript, signal);
        if (signal.aborted) return;
        draft = await store.saveReview(db.current!, draft.id, buildReview(draft.transcript, extraction, localDate()));
      }
      if (draft?.step === 'reviewed') setPhase({ name: 'review', draftId: draft.id, review: draft.review, busy: false });
    } catch (error) {
      if (!signal.aborted) fail(error);
    }
  }

  useEffect(() => {
    (async () => {
      const opened = await openDatabaseAsync('voice-inspector.db');
      await store.migrate(opened);
      db.current = opened;
      const draft = await store.loadDraft(opened);
      if (draft) await continueDraft(draft);
      else await showHome();
    })().catch(fail);

    // Android may take the microphone away in the background: keep what was said so far.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' && recorder.current) void stop();
    });
    return () => subscription.remove();
  }, []);

  async function begin(wavPath: string) {
    const draft = await store.startDraft(db.current!, randomUUID(), wavPath);
    await continueDraft(draft);
  }

  async function record() {
    wantsRecording.current = true;
    setPhase({ name: 'recording', started: false });
    try {
      const started = await startRecording();
      if (!wantsRecording.current) return await deleteRecording(await started.stop());
      recorder.current = started;
      setPhase({ name: 'recording', started: true });
    } catch (error) {
      if (wantsRecording.current) fail(error);
      wantsRecording.current = false;
    }
  }

  async function stop() {
    const active = recorder.current;
    recorder.current = null;
    wantsRecording.current = false;
    if (!active) return;
    try {
      await begin(await active.stop());
    } catch (error) {
      fail(error);
    }
  }

  /** Cancel on any screen before the review: stop the work and drop the draft. */
  async function cancel() {
    wantsRecording.current = false;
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

  /** From the last finished step; with no draft left, back to the start. */
  async function retry() {
    try {
      const draft = await store.loadDraft(db.current!);
      if (draft) await continueDraft(draft);
      else await showHome();
    } catch (error) {
      fail(error);
    }
  }

  return {
    phase,
    record: () => void record(),
    useSample: (wavPath: string) => void begin(wavPath).catch(fail),
    stop: () => void stop(),
    cancel: () => void cancel(),
    discard: () => void cancel(),
    answer: (field: FieldName, value: string) => void answer(field, value),
    confirm: () => void confirm(),
    retry: () => void retry(),
  };
}

export type Flow = ReturnType<typeof useFlow>;

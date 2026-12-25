import { useEffect, useState } from 'react';
import RNBlobUtil from 'react-native-blob-util';
import { download, getResourceCachePath, setTelemetryEnabled } from 'react-native-executorch';

import type { VoiceEngine } from '../domain/types.ts';
import { languageModel, openExtractor } from './extractor.ts';
import * as accuracy from './measure.ts';
import { openSpeech, speechModel } from './speech.ts';

export { deleteRecording, startRecording } from './recorder.ts';
export { hasRecordings } from './measure.ts';
export { samples } from './samples.ts';

// The library reports each model download to its maker unless this is off.
setTelemetryEnabled(false);

let last: Promise<unknown> = Promise.resolve();

/**
 * One model in memory at a time. A cancelled run keeps its model until the native call returns,
 * so the next run waits for it instead of loading a second model next to it.
 */
function alone<T>(task: () => Promise<T>): Promise<T> {
  const run = last.then(task);
  last = run.catch(() => {});
  return run;
}

export const engine: VoiceEngine = {
  transcribe: (wavPath, signal) =>
    alone(async () => {
      signal.throwIfAborted();
      const speech = await openSpeech();
      try {
        return await speech.transcribe(wavPath, signal);
      } finally {
        speech.dispose();
      }
    }),
  extract: (transcript, signal) =>
    alone(async () => {
      signal.throwIfAborted();
      const extractor = await openExtractor();
      try {
        return await extractor.extract(transcript, signal);
      } finally {
        extractor.dispose();
      }
    }),
};

export const measure = (onProgress: (text: string) => void) => alone(() => accuracy.measure(onProgress));

export type ModelState =
  | { status: 'checking' }
  | { status: 'missing' }
  | { status: 'downloading'; progress: number }
  | { status: 'ready' }
  | { status: 'failed'; message: string };

const NEEDED = { speechModel, languageModel };

/** Sum of the file sizes on Hugging Face for the two models and their tokenizers. */
export const DOWNLOAD_SIZE = '800 MB';

// The background downloader reports progress only after another 1 MB has arrived
// (DEFAULT_PROGRESS_MIN_BYTES in its src/config.ts), so silence is normal on a slow line.
// Two minutes of silence fits any connection faster than about 9 KB/s.
const STALLED_AFTER_MS = 120_000;

/** Every remote file in a model description, however deeply nested. */
function urlsIn(value: unknown): string[] {
  if (typeof value === 'string') return value.startsWith('https://') ? [value] : [];
  return value && typeof value === 'object' ? Object.values(value).flatMap(urlsIn) : [];
}

async function allOnPhone(): Promise<boolean> {
  const found = await Promise.all(urlsIn(NEEDED).map((url) => RNBlobUtil.fs.exists(getResourceCachePath(url))));
  return found.every(Boolean);
}

export function useModels(): { state: ModelState; download: () => void } {
  const [state, setState] = useState<ModelState>({ status: 'checking' });

  useEffect(() => {
    allOnPhone().then(
      (ready) => setState({ status: ready ? 'ready' : 'missing' }),
      () => setState({ status: 'missing' }),
    );
  }, []);

  return {
    state,
    download: () => {
      // Without a network the library waits forever and reports nothing, so silence counts as a failure.
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout>;
      const expectProgress = () => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(), STALLED_AFTER_MS);
      };
      const onProgress = (progress: number) => {
        expectProgress();
        setState({ status: 'downloading', progress });
      };
      setState({ status: 'downloading', progress: 0 });
      expectProgress();
      // A second attempt continues from the bytes that already arrived.
      download(NEEDED, { onProgress, signal: controller.signal })
        .then(
          () => setState({ status: 'ready' }),
          (error: unknown) =>
            setState({
              status: 'failed',
              message: controller.signal.aborted
                ? 'Nothing arrived for 2 minutes. Check the connection.'
                : error instanceof Error
                  ? error.message
                  : String(error),
            }),
        )
        .finally(() => clearTimeout(timer));
    },
  };
}

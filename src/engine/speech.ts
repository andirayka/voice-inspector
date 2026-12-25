import { decodeAudioData } from 'react-native-audio-api';
import { createWhisperSpeechToText, download, models } from 'react-native-executorch';

import { resolveAudio } from './samples.ts';

export const speechModel = models.speechToText.WHISPER.EN.BASE.XNNPACK_INT8;

const SAMPLE_RATE = 16_000;

/** Loads the speech model. The caller must dispose it before loading the language model. */
export async function openSpeech() {
  const stt = await createWhisperSpeechToText(await download(speechModel));
  return {
    dispose: stt.dispose,
    async transcribe(wavPath: string, signal?: AbortSignal): Promise<string> {
      signal?.throwIfAborted();
      const audio = await decodeAudioData(resolveAudio(wavPath), SAMPLE_RATE);
      signal?.addEventListener('abort', stt.transcribeStop);
      try {
        const text = await stt.transcribe(audio.getChannelData(0), { language: 'en' });
        // A stopped transcription returns the words so far. They must not pass as a full sentence.
        signal?.throwIfAborted();
        return text;
      } finally {
        signal?.removeEventListener('abort', stt.transcribeStop);
      }
    },
  };
}

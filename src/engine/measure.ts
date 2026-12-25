import RNBlobUtil from 'react-native-blob-util';

import type { Extraction } from '../domain/types.ts';
import { openExtractor } from './extractor.ts';
import { openSpeech } from './speech.ts';

/** scripts/measure-accuracy.ts puts recordings here. On a normal install the folder does not exist. */
const FOLDER = `${RNBlobUtil.fs.dirs.SDCardDir}/accuracy`;

export type Measured = {
  id: string;
  transcript: string;
  transcribeMs: number;
  extraction: Extraction | null;
  extractMs: number;
  error: string | null;
};

export const hasRecordings = () => RNBlobUtil.fs.exists(FOLDER);

/**
 * Runs every recording through the same two models as the app, and writes the raw output.
 * The script on the computer scores it. Loading is timed apart from the work.
 */
export async function measure(onProgress: (text: string) => void): Promise<void> {
  const files = (await RNBlobUtil.fs.ls(FOLDER)).filter((name) => name.endsWith('.wav')).sort();
  const results: Measured[] = [];

  let start = Date.now();
  const speech = await openSpeech();
  const speechLoadMs = Date.now() - start;
  try {
    for (const [i, name] of files.entries()) {
      onProgress(`Listening ${i + 1} of ${files.length}`);
      start = Date.now();
      const transcript = await speech.transcribe(`file://${FOLDER}/${name}`);
      results.push({
        id: name.replace('.wav', ''),
        transcript,
        transcribeMs: Date.now() - start,
        extraction: null,
        extractMs: 0,
        error: null,
      });
    }
  } finally {
    speech.dispose();
  }

  start = Date.now();
  const extractor = await openExtractor();
  const languageLoadMs = Date.now() - start;
  try {
    for (const [i, result] of results.entries()) {
      onProgress(`Filling in ${i + 1} of ${results.length}`);
      start = Date.now();
      try {
        result.extraction = await extractor.extract(result.transcript);
      } catch (error) {
        result.error = String(error);
      }
      result.extractMs = Date.now() - start;
    }
  } finally {
    extractor.dispose();
  }

  await RNBlobUtil.fs.writeFile(
    `${FOLDER}/results.json`,
    JSON.stringify({ speechLoadMs, languageLoadMs, results }, null, 2),
    'utf8',
  );
  onProgress('Accuracy test finished');
}

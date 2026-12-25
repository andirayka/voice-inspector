/** Computer-spoken sentences, so that the app can be tried without a microphone. */
const FILES: Record<string, { label: string; asset: number }> = {
  door: { label: 'Damaged fire door, due Friday', asset: require('../../assets/samples/door.wav') },
  corrected: { label: 'Speaker corrects the floor', asset: require('../../assets/samples/corrected.wav') },
  vague: { label: 'Something is wrong, but where?', asset: require('../../assets/samples/vague.wav') },
  soon: { label: 'Fix it "soon"', asset: require('../../assets/samples/soon.wav') },
};

const PREFIX = 'sample:';

export const samples = Object.entries(FILES).map(([id, { label }]) => ({ id, label, wavPath: PREFIX + id }));

/** A draft stores "sample:door", because the number of a bundled file changes between builds. */
export function resolveAudio(wavPath: string): string | number {
  if (!wavPath.startsWith(PREFIX)) return wavPath;
  const sample = FILES[wavPath.slice(PREFIX.length)];
  if (!sample) throw new Error('This sample is no longer part of the app.');
  return sample.asset;
}

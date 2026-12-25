import { AudioManager, AudioRecorder, FileDirectory, FileFormat, FilePreset } from 'react-native-audio-api';
import RNBlobUtil from 'react-native-blob-util';

/** Records speech to a mono 16 kHz WAV file, which is what the speech model reads. */
export async function startRecording(): Promise<{ stop: () => Promise<string> }> {
  if ((await AudioManager.requestRecordingPermissions()) !== 'Granted') {
    throw new Error('The microphone is not allowed. You can allow it in the app settings.');
  }
  const recorder = new AudioRecorder();
  recorder.enableFileOutput({
    // Not the cache: Android may clear that before an interrupted draft is continued.
    directory: FileDirectory.Document,
    subDirectory: 'recordings',
    format: FileFormat.Wav,
    channelCount: 1,
    preset: { ...FilePreset.Low, sampleRate: 16_000 },
  });
  const started = await recorder.start();
  if (started.status === 'error') throw new Error(started.message);
  return {
    async stop() {
      const stopped = await recorder.stop();
      if (stopped.status === 'error') throw new Error(stopped.message);
      const path = stopped.paths[0];
      if (!path) throw new Error('The recording is empty.');
      return path.startsWith('file://') ? path : `file://${path}`;
    },
  };
}

/** Someone's voice is private: it is deleted once the record is confirmed or discarded. */
export async function deleteRecording(wavPath: string): Promise<void> {
  if (!wavPath.startsWith('file://')) return; // a bundled sample
  await RNBlobUtil.fs.unlink(wavPath.slice('file://'.length)).catch(() => {});
}

/**
 * Deletes every recording except the current draft's. Files are left behind when the app is
 * killed while recording or between saving a record and deleting its file. Call it only at
 * startup, before the record button is shown, so no recording can be in progress.
 */
export async function deleteRecordingsExcept(keep: string | null): Promise<void> {
  const dir = `${RNBlobUtil.fs.dirs.DocumentDir}/recordings`;
  if (!(await RNBlobUtil.fs.exists(dir))) return;
  const names = await RNBlobUtil.fs.ls(dir);
  const kept = keep?.replace(/^file:\/\//, '');
  await Promise.all(
    names.map((name) => `${dir}/${name}`).filter((path) => path !== kept).map((path) => RNBlobUtil.fs.unlink(path).catch(() => {})),
  );
}

// What the emulator check and the accuracy test need from adb.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

export const APP = 'com.andirayka.voiceinspector';
export const DB = `/data/data/${APP}/files/SQLite/voice-inspector.db`;
export const DEVICE = process.env.DEVICE ?? process.env.ANDROID_SERIAL ?? 'emulator-5554';
const BIG = 32 * 1024 * 1024;

export const adb = (...args: string[]) =>
  execFileSync('adb', ['-s', DEVICE, ...args], { encoding: 'utf8', maxBuffer: BIG });

export function screenshot(path: string) {
  writeFileSync(path, execFileSync('adb', ['-s', DEVICE, 'exec-out', 'screencap', '-p'], { maxBuffer: BIG }));
}

const unescape = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/** Everything on screen right now. */
export function nodes() {
  let xml = '';
  for (let attempt = 0; attempt < 5 && !xml.includes('<hierarchy'); attempt++) {
    try {
      xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
    } catch {
      // uiautomator can be briefly busy, for example right after Maestro exits.
    }
  }
  if (!xml.includes('<hierarchy')) throw new Error('could not read the screen');
  return [...xml.matchAll(/<node [^>]*?\/?>/g)].map(([tag]) => {
    const attr = (name: string) => unescape(tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? '');
    return {
      text: attr('text'),
      desc: attr('content-desc'),
      id: attr('resource-id'),
      enabled: attr('enabled') === 'true',
      bounds: attr('bounds'),
    };
  });
}

export async function waitFor<T>(what: string, probe: () => T | undefined | false, ms = 30000) {
  const end = Date.now() + ms;
  let last: unknown;
  for (;;) {
    try {
      const found = probe();
      if (found) return found;
    } catch (error) {
      last = error;
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}${last ? `: ${(last as Error).message}` : ''}`);
    await sleep(500);
  }
}

export const node = (id: string) => nodes().find((n) => n.id === id);
export const seen = (id: string, ms?: number) => waitFor(id, () => node(id), ms);

/** Scrolls down until the control is on screen. */
export const scrollTo = (id: string) =>
  waitFor(`${id} after scrolling`, () => {
    const target = node(id);
    if (!target) adb('shell', 'input', 'swipe', '360', '1100', '360', '600', '200');
    return target;
  });

/** Scrolls to the control, then taps its middle. */
export async function tap(id: string, times = 1) {
  tapNode(await scrollTo(id), times);
}

export function tapNode(found: { bounds: string }, times = 1) {
  const [x1, y1, x2, y2] = found.bounds.match(/\d+/g)!.map(Number);
  const point = [String((x1! + x2!) / 2), String((y1! + y2!) / 2)];
  // One adb call, so that a double tap is as fast as the device allows.
  adb('shell', Array(times).fill(`input tap ${point.join(' ')}`).join(' & '));
}

/** Runs as root, so only on an emulator image without Google Play. */
export const root = (command: string) => adb('shell', `su 0 sh -c '${command}'`);
export const pid = () => {
  try {
    return adb('shell', 'pidof', APP).trim();
  } catch {
    return '';
  }
};
export const open = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);

/** Stops the app and deletes its records. An unfinished draft would open instead of the home screen. */
export function forgetRecords() {
  adb('shell', 'am', 'force-stop', APP);
  root(`rm -f ${DB} ${DB}-wal ${DB}-shm`);
}

/** Ends the process as Android does under memory pressure. This is not a force-stop. */
export async function kill() {
  const before = pid();
  root(`kill -9 ${before}`);
  // Until Android itself knows, it would send the next start to the dying screen and then close it.
  await waitFor('Android to notice', () => !adb('shell', 'dumpsys', 'activity', 'processes').includes(`${before}:${APP}/`));
}

/** Installs over an existing version, so that downloaded models stay. */
export function install(apk: string) {
  adb('install', '-r', apk);
}

/** Lets the app fetch its models itself. Does nothing when they are already there. */
export async function ensureModels() {
  open();
  await waitFor('the first screen', () => node('home-screen') ?? node('setup-screen') ?? node('review-screen'));
  if (!node('setup-screen')) return;
  await tap('setup-download');
  await waitFor('the models to download', () => {
    const error = node('setup-error');
    if (error) throw new Error(error.text);
    return node('home-screen');
  }, 30 * 60_000);
}

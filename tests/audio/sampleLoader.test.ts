import { expect, test, vi } from 'vitest';
import { armWhenReady } from '../../src/audio/musicLoader';
import { SampleLoader } from '../../src/audio/sampleLoader';

/** Lets every settled promise run its continuations. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

const URLS = ['roar-1.m4a', 'roar-2.m4a', 'roar-3.m4a'] as const;

/** A fake file's bytes, whose first byte says which file it is, and a fake decode that turns them into a tagged buffer. */
const bytesOf = (url: string): ArrayBuffer => new Uint8Array([URLS.indexOf(url as (typeof URLS)[number])]).buffer;
const bufferOf = (bytes: ArrayBuffer): AudioBuffer => ({ tag: new Uint8Array(bytes)[0] }) as unknown as AudioBuffer;
const tags = (bufs: readonly AudioBuffer[]): unknown[] => bufs.map((b) => (b as unknown as { tag: number }).tag);

function rig(failing: readonly string[] = []) {
  const fetchBytes = vi.fn((url: string) => (failing.includes(url) ? Promise.reject(new Error(`${url} answered 404`)) : Promise.resolve(bytesOf(url))));
  const decode = vi.fn((bytes: ArrayBuffer) => Promise.resolve(bufferOf(bytes)));
  const loaded = vi.fn<(buffers: readonly AudioBuffer[]) => void>();
  const loader = new SampleLoader(URLS, decode, loaded, fetchBytes);
  return { fetchBytes, decode, loaded, loader };
}

test('nothing is fetched until armed', async () => {
  const { fetchBytes, loaded } = rig();
  await settle();
  expect(fetchBytes).not.toHaveBeenCalled();
  expect(loaded).not.toHaveBeenCalled();
});

test('armed, it fetches every file once and hands over the buffers in order', async () => {
  const { fetchBytes, loaded, loader } = rig();
  loader.arm();
  loader.arm();
  await settle();
  expect(fetchBytes.mock.calls.map((c) => c[0])).toEqual([...URLS]);
  expect(loaded).toHaveBeenCalledTimes(1);
  expect(tags(loaded.mock.calls[0]![0])).toEqual([0, 1, 2]);
});

test('a file that fails is left out, the rest still load', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { loaded, loader } = rig(['roar-2.m4a']);
  loader.arm();
  await settle();
  expect(loaded).toHaveBeenCalledTimes(1);
  expect(tags(loaded.mock.calls[0]![0])).toEqual([0, 2]);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0]![0])).toContain('roar-2.m4a');
  warn.mockRestore();
});

test('a file that fetches but cannot be decoded is left out too', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fetchBytes = vi.fn((url: string) => Promise.resolve(bytesOf(url)));
  const decode = vi.fn((bytes: ArrayBuffer) => (new Uint8Array(bytes)[0] === 0 ? Promise.reject(new Error('codec')) : Promise.resolve(bufferOf(bytes))));
  const loaded = vi.fn<(buffers: readonly AudioBuffer[]) => void>();
  new SampleLoader(URLS, decode, loaded, fetchBytes).arm();
  await settle();
  expect(tags(loaded.mock.calls[0]![0])).toEqual([1, 2]);
  warn.mockRestore();
});

test('when every file fails, loaded is never called', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { loaded, loader } = rig([...URLS]);
  loader.arm();
  await settle();
  expect(loaded).not.toHaveBeenCalled();
  warn.mockRestore();
});

test('it arms through armWhenReady like the music', async () => {
  const { fetchBytes, loader } = rig();
  expect(armWhenReady(loader, { ready: false, state: 'suspended' })).toBe(false);
  await settle();
  expect(fetchBytes).not.toHaveBeenCalled();
  expect(armWhenReady(loader, { ready: true, state: 'running' })).toBe(true);
  await settle();
  expect(fetchBytes).toHaveBeenCalledTimes(URLS.length);
});

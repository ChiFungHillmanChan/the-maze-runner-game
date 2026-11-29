import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine } from '../../src/audio/audio';
import { MusicDirector } from '../../src/audio/musicDirector';
import { PieceLoader } from '../../src/audio/musicLoader';
import { musicReader, type MusicReading } from '../../src/dev/musicHook';
import { FakeAudioContext, lastCtx, resetFake, unlockNow } from './fakeAudio';
import { source } from '../dev/mainPages';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetFake();
});

/** A stand-in for the engine, the director and the loader, as the reader reads them. */
function standIns() {
  const audio = {
    musicEnabled: true, mazeNodes: 0, mazeBuiltAt: null as number | null,
    probe: vi.fn(() => ({ music: { maze: null as { zone: number; urgency: number; tempo: number } | null } })),
  };
  const director = { playingPiece: null as number | null };
  const stamps = [{ fetchedAt: 100, decodedAt: 140 }, { fetchedAt: null, decodedAt: null }];
  const pieces = { stamps: vi.fn((i: number) => stamps[i] ?? { fetchedAt: null, decodedAt: null }) };
  return { audio, director, pieces };
}

test('W-MU: window.__music() reads on, base, maze, mazeNodes and mazeBuiltAt, by those names and no others', () => {
  const { audio, director, pieces } = standIns();
  const read = musicReader(audio as unknown as AudioEngine, director as unknown as MusicDirector, pieces as unknown as PieceLoader);
  const quiet: MusicReading = read();
  expect(quiet).toEqual({ on: true, base: null, maze: null, mazeNodes: 0, mazeBuiltAt: null });
  // A base piece playing, its stamps beside it; the maze music as the probe has it (zone and tempo); the bank's read.
  director.playingPiece = 0;
  audio.probe.mockReturnValue({ music: { maze: { zone: 3, urgency: 0, tempo: 80 } } });
  Object.assign(audio, { mazeNodes: 41, mazeBuiltAt: 5123.25, musicEnabled: false });
  expect(read()).toEqual({
    on: false, base: { piece: 0, fetchedAt: 100, decodedAt: 140 }, maze: { zone: 3, tempo: 80 }, mazeNodes: 41, mazeBuiltAt: 5123.25,
  });
  expect(Object.keys(read())).toEqual(['on', 'base', 'maze', 'mazeNodes', 'mazeBuiltAt']);
  // A piece playing that was never stamped reads nulls; no probe music (before the graph) is no maze.
  director.playingPiece = 1;
  audio.probe.mockReturnValue({} as never);
  expect(read()).toMatchObject({ base: { piece: 1, fetchedAt: null, decodedAt: null }, maze: null });
});

test('W-MU: on the real engine, director and loader, before the graph and after a maze play', () => {
  const none = new AudioEngine(); // no WebAudio: never a throw
  const read0 = musicReader(none, new MusicDirector(none, new PieceLoader([], () => Promise.reject(new Error('none')))), new PieceLoader([], () => Promise.reject(new Error('none'))));
  expect(read0()).toEqual({ on: true, base: null, maze: null, mazeNodes: 0, mazeBuiltAt: null });
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const audio = new AudioEngine();
  unlockNow(audio);
  const pieces = new PieceLoader([], (bytes) => audio.decode(bytes));
  const read = musicReader(audio, new MusicDirector(audio, pieces), pieces);
  lastCtx.currentTime = 2;
  audio.mazeMusic(2, 0);
  const r = read();
  expect(r.maze).toEqual({ zone: 2, tempo: audio.probe().music!.maze!.tempo });
  expect(r.mazeNodes).toBe(audio.mazeNodes);
  expect(r.mazeNodes).toBeGreaterThan(0);
  expect(r.mazeBuiltAt).toBe(audio.mazeBuiltAt);
});

test('W-MU: main.ts sets window.__music only in a dev build, on the page\'s one engine, director and loader', () => {
  const main = source('main.ts');
  expect(main).toContain("import { musicReader } from './dev/musicHook';");
  const set = main.split('\n').filter((l) => l.includes('window.__music'));
  expect(set).toHaveLength(1);
  expect(set[0]).toMatch(/^if \(import\.meta\.env\.DEV\) window\.__music = musicReader\(audio, music, pieces\);/);
  // after all three are made
  expect(main.indexOf('window.__music')).toBeGreaterThan(main.indexOf('const music = new MusicDirector('));
  // typed as the other dev globals are: a declare global on Window
  expect(source('dev/musicHook.ts')).toMatch(/declare global \{\s*interface Window \{\s*__music\?: \(\) => MusicReading;/);
});

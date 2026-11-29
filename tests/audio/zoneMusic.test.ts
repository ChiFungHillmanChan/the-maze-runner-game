import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { urgencyAt } from '../../src/audio/musicCue';
import { barSeconds, midiHz, mazeLayers, mazeTempo, ZONE_MUSIC } from '../../src/audio/zoneMusic';
import { SECTORS } from '../../src/core/sectors';

test('one version per zone', () => expect(ZONE_MUSIC).toHaveLength(SECTORS.length));

test('every two zones differ in key, in pulse pattern and in chords', () => {
  for (let a = 0; a < ZONE_MUSIC.length; a++) {
    for (let b = a + 1; b < ZONE_MUSIC.length; b++) {
      const x = ZONE_MUSIC[a], y = ZONE_MUSIC[b];
      expect(x.root % 12, `zones ${a} and ${b} share a key`).not.toBe(y.root % 12);
      expect(x.pulse, `zones ${a} and ${b} share a pulse`).not.toEqual(y.pulse);
      expect(x.chords, `zones ${a} and ${b} share chords`).not.toEqual(y.chords);
    }
  }
});

test('each zone is playable', () => {
  for (const z of ZONE_MUSIC) {
    expect(z.root).toBeGreaterThanOrEqual(36);
    expect(z.root).toBeLessThanOrEqual(60);
    expect(z.pulse).toHaveLength(16);
    for (const step of z.pulse) {
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThanOrEqual(1);
    }
    expect(z.pulse.filter((s) => s > 0).length).toBeGreaterThanOrEqual(4);
    expect(z.chords.length).toBeGreaterThanOrEqual(2);
    expect(z.chords.length).toBeLessThanOrEqual(8);
    for (const chord of z.chords) {
      expect(chord.length).toBeGreaterThanOrEqual(2);
      expect(chord.length).toBeLessThanOrEqual(4);
    }
  }
});

test('tempo runs from about 80 to about 130 bpm and only rises', () => {
  expect(mazeTempo(0)).toBeCloseTo(80, 0);
  expect(mazeTempo(1)).toBeCloseTo(130, 0);
  for (let u = 0; u < 1 - 1e-9; u += 0.05) expect(mazeTempo(u + 0.05)).toBeGreaterThanOrEqual(mazeTempo(u));
});

test('tempo is clearly faster by the start of dusk, and stays in range for stray urgencies', () => {
  const duskStart = urgencyAt({ day: 1, phase: 'dusk', t: 0 });
  expect(mazeTempo(duskStart)).toBeGreaterThan(mazeTempo(0) + 30);
  expect(mazeTempo(-1)).toBe(mazeTempo(0));
  expect(mazeTempo(2)).toBe(mazeTempo(1));
});

test('the layers join in turn', () => {
  const duskStart = urgencyAt({ day: 1, phase: 'dusk', t: 0 });
  const lastGate = urgencyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK - CONFIG.GATE_CLOSE });
  expect(mazeLayers(0).tick).toBe(0);
  // A soft pulse at the tempo and the pad's chords from the start, so each zone's version is heard all day.
  for (const k of ['pad', 'pulse'] as const) {
    expect(mazeLayers(0)[k]).toBeGreaterThan(0);
    expect(mazeLayers(0)[k]).toBeLessThanOrEqual(0.5);
  }
  expect(mazeLayers(0.01).tick).toBeGreaterThan(0); // ticking joins at 7:20
  expect(mazeLayers(duskStart).pulse).toBeGreaterThan(mazeLayers(duskStart - 0.1).pulse); // more pulse by dusk
  expect(Object.values(mazeLayers(lastGate))).toEqual([1, 1, 1, 1]); // everything by the last 15 s
  expect(mazeLayers(0).drone).toBe(1);
});

test('layers only grow with urgency and stay within 0..1', () => {
  let last = mazeLayers(0);
  for (let u = 0.01; u <= 1 + 1e-9; u += 0.01) {
    const now = mazeLayers(u);
    for (const k of ['drone', 'pad', 'pulse', 'tick'] as const) {
      expect(now[k]).toBeGreaterThanOrEqual(last[k]);
      expect(now[k]).toBeLessThanOrEqual(1);
    }
    last = now;
  }
});

test('a bar lasts 240 / bpm seconds and MIDI 69 is 440 Hz', () => {
  expect(barSeconds(120)).toBe(2);
  expect(barSeconds(80)).toBe(3);
  expect(midiHz(69)).toBeCloseTo(440, 6);
  expect(midiHz(57)).toBeCloseTo(220, 6);
});

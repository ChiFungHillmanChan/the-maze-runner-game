import { describe, expect, test } from 'vitest';
import { fillKey, spokenFill, spokenText, textKey, voicePieces, voiceSteps } from '../../src/story/voicePlan';
import { finalText } from '../../src/story/typer';
import { CLIP_BYTES_KEPT, DevSpeech, soundSpan, type SpeechSound } from '../../src/audio/devSpeech';

// How a dev line becomes clips (story/voicePlan) and how the speech loads and says them (audio/devSpeech).

describe('voicePieces', () => {
  test('the dev reads TODO as two syllables, spells out the railway and says the title as a word', () => {
    const caption = 'A TODO. Two TODOs. MTR. MAZE!!';
    expect(spokenText(caption)).toBe('A to-do. Two to-dos. M T R. Maze!');
    expect(finalText(caption)).toBe(caption);
    expect(voiceSteps('TODO: art.', {}, () => true)).toEqual([{ clip: textKey('to-do: art.') }]);
  });
  test('a line with no fill is one piece, its pauses gone', () => {
    expect(voicePieces("There we go.{p} Thought I'd have to restart it.")).toEqual([{ kind: 'text', say: "There we go. Thought I'd have to restart it." }]);
  });

  test('a line is cut where its fills go; # is said as "number"', () => {
    expect(voicePieces('Test #{n} started.')).toEqual([{ kind: 'text', say: 'Test number' }, { kind: 'fill', fill: 'n' }, { kind: 'text', say: 'started.' }]);
  });

  test("punctuation after a fill is dropped, and a possessive goes with the name", () => {
    expect(voicePieces('{husk}. Twice now.')).toEqual([{ kind: 'fill', fill: 'husk' }, { kind: 'text', say: 'Twice now.' }]);
    expect(voicePieces("Why did you break {person}'s door?")).toEqual([
      { kind: 'text', say: 'Why did you break' }, { kind: 'fill', fill: 'person', possessive: true }, { kind: 'text', say: 'door?' },
    ]);
  });
});

describe('spokenFill and the keys', () => {
  test('a test number without its zeros, a plate as letters', () => {
    expect(spokenFill('007')).toBe('7');
    expect(spokenFill('NPC_03')).toBe('N P C 3');
    expect(fillKey('007')).toBe(fillKey(7));
    expect(fillKey('Mara', true)).not.toBe(fillKey('Mara'));
  });
});

describe('voiceSteps', () => {
  const all = (): boolean => true;
  test('the clips in order, a deleted name a silence', () => {
    expect(voiceSteps('Caught by {husk}. Rolling back.', { husk: 'Ivo' }, all)).toEqual([
      { clip: textKey('Caught by') }, { clip: fillKey('Ivo') }, { clip: textKey('Rolling back.') },
    ]);
    expect(voiceSteps('Caught by {husk}. Rolling back.', { husk: '■■■' }, all, (v) => v === '■■■')).toEqual([
      { clip: textKey('Caught by') }, { gap: 0.5 }, { clip: textKey('Rolling back.') },
    ]);
  });

  test('null with a clip missing, or a fill with no value', () => {
    expect(voiceSteps('Caught by {husk}. Rolling back.', { husk: 'Zed' }, (k) => k !== fillKey('Zed'))).toBeNull();
    expect(voiceSteps('Caught by {husk}. Rolling back.', {}, all)).toBeNull();
  });
});

describe('soundSpan', () => {
  test('the silence either end is trimmed, a little kept', () => {
    const d = new Float32Array(1000);
    d.fill(0.5, 300, 700);
    const s = soundSpan({ getChannelData: () => d, sampleRate: 1000, duration: 1 });
    expect(s.from).toBeCloseTo(0.28);
    expect(s.to).toBeCloseTo(0.749);
  });
});

describe('DevSpeech', () => {
  const buffer = (): AudioBuffer => {
    const d = new Float32Array(100).fill(0.5);
    return { getChannelData: () => d, sampleRate: 100, duration: 1 } as unknown as AudioBuffer;
  };
  const sound = (ready = true) => {
    const spoken: number[] = [];
    const s: SpeechSound = { ready, decode: () => Promise.resolve(buffer()), speak: (parts) => (spoken.push(parts.length), parts.length), stopSpeech: () => {} };
    return { s, spoken };
  };
  const files = (have: string[]) => {
    const asked: string[] = [];
    const fetchBytes = (url: string): Promise<ArrayBuffer> => {
      asked.push(url);
      if (url.endsWith('manifest.json')) return Promise.resolve(new TextEncoder().encode(JSON.stringify({ clips: have })).buffer as ArrayBuffer);
      return have.some((k) => url.endsWith(`${k}.mp3`)) ? Promise.resolve(new ArrayBuffer(8)) : Promise.reject(new Error('404'));
    };
    return { fetchBytes, asked };
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  test('the decoded clips are kept up to CLIP_BYTES_KEPT, the one heard longest ago dropped first, and fetched again if asked', async () => {
    // Each clip decodes to a third of the cap: three fit, a fourth drops the oldest.
    const third = Math.floor(CLIP_BYTES_KEPT / 3 / 4);
    const big = (): AudioBuffer => {
      const d = new Float32Array(100).fill(0.5);
      return { getChannelData: () => d, sampleRate: 100, duration: 1, length: third, numberOfChannels: 1 } as unknown as AudioBuffer;
    };
    const s: SpeechSound = { ready: true, decode: () => Promise.resolve(big()), speak: (parts) => parts.length, stopSpeech: () => {} };
    const lines = ['One.', 'Two.', 'Three.', 'Four.'];
    const f = files(lines.map((l) => textKey(l)));
    const sp = new DevSpeech(s, '/v/', () => false, f.fetchBytes);
    const sayNow = async (line: string): Promise<number> => {
      const u = sp.prepare(line, {});
      await settle();
      await settle();
      return sp.say(u);
    };
    for (const l of lines.slice(0, 3)) expect(await sayNow(l)).toBe(1);
    expect(sp.keptBytes).toBe(third * 4 * 3);
    expect(await sayNow('One.')).toBe(1); // heard again: now the newest, so Two is the oldest
    expect(await sayNow('Four.')).toBe(1);
    expect(sp.keptBytes).toBeLessThanOrEqual(CLIP_BYTES_KEPT);
    const asked = (l: string): number => f.asked.filter((u) => u.endsWith(`${textKey(l)}.mp3`)).length;
    expect(asked('One.')).toBe(1);
    expect(await sayNow('Two.')).toBe(1); // dropped, so fetched again
    expect(asked('Two.')).toBe(2);
  });

  test("a line's clips load once, then it is said", async () => {
    const { s, spoken } = sound();
    const f = files([textKey('Caught by'), fillKey('Ivo'), textKey('Rolling back.')]);
    const sp = new DevSpeech(s, '/v/', () => false, f.fetchBytes);
    const u = sp.prepare('Caught by {husk}. Rolling back.', { husk: 'Ivo' });
    expect(u.state).toBe('loading');
    await settle();
    await settle();
    expect(u.state).toBe('ready');
    expect(sp.say(u)).toBe(3);
    expect(spoken).toEqual([3]);
    sp.prepare('Caught by {husk}. Rolling back.', { husk: 'Ivo' });
    await settle();
    expect(f.asked.filter((u) => u.endsWith('.mp3'))).toHaveLength(3);
  });

  test('none with a clip never made, or before the sound is up', async () => {
    const f = files([textKey('Caught by')]);
    const sp = new DevSpeech(sound().s, '/v/', () => false, f.fetchBytes);
    const u = sp.prepare('Caught by {husk}. Rolling back.', { husk: 'Ivo' });
    await settle();
    expect(u.state).toBe('none');
    expect(sp.say(u)).toBe(0);
    expect(new DevSpeech(sound(false).s, '/v/', () => false, f.fetchBytes).prepare('Back to work.', {}).state).toBe('none');
  });
});

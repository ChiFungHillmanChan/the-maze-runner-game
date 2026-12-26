import { describe, expect, test } from 'vitest';
import { tpAt } from '../../src/core/hours';
import type { Utterance } from '../../src/audio/devSpeech';
import { DevVoice, SPEECH_WAIT, type SpeechPort, type VoiceHost } from '../../src/game/devVoice';
import { appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { Heard } from '../../src/story/heard';

// The dev's spoken lines in DevVoice (a test, owner 2026-12-05): a line is asked for as it is queued, said as it starts
// typing, waits a moment for clips still loading, and keeps its caption up till the voice ends.

function rig() {
  const dev = newDev();
  const st = { caption: null as string | null };
  const asked: { template: string; fills: object }[] = [];
  const said: string[] = [];
  const utter = new Map<string, { state: Utterance['state'] }>();
  const speech: SpeechPort & { length: number } = {
    length: 0,
    prepare: (template, fills) => {
      asked.push({ template, fills });
      const u = { state: 'ready' as Utterance['state'] };
      utter.set(template, u);
      return u;
    },
    say: (u) => {
      const t = [...utter].find(([, v]) => v === u)?.[0];
      if (t !== undefined && u.state === 'ready') said.push(t);
      return u.state === 'ready' ? speech.length : 0;
    },
    stop: () => {},
  };
  const host: VoiceHost = {
    seed: 1, timePoint: () => tpAt(1, '12:00'), heard: new Heard(),
    log: { dev, logEvent: (kind, subject, place) => void appendEntry(dev, entryAt(dev, tpAt(1, '12:00'), kind, subject, place)), stage: () => 'b', onBuild: null },
    caption: { show: (text) => void (st.caption = text), hide: () => void (st.caption = null), showSystem: () => {}, hideSystem: () => {}, dispose: () => {} },
    slip: { show: () => {}, step: () => {}, dispose: () => {} },
    speech, instantText: () => false, veiled: () => false, captioning: () => false, test: () => 1, waited: () => null,
  };
  const voice = new DevVoice(host);
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) voice.draw(1 / 60, 1 / 60);
  };
  return { voice, st, asked, said, utter, speech, run };
}

describe('the dev voice', () => {
  test('a queued line is asked for with its English markup and fills, and said as it starts', () => {
    const r = rig();
    r.voice.sayCue('x', 'Caught by {husk}. Rolling back.', { husk: 'Ivo' });
    expect(r.asked).toEqual([{ template: 'Caught by {husk}. Rolling back.', fills: { husk: 'Ivo' } }]);
    r.run(0.05);
    expect(r.said).toEqual(['Caught by {husk}. Rolling back.']);
  });

  test('a line whose clips are loading waits for them, then is typed silent after SPEECH_WAIT', () => {
    const r = rig();
    r.voice.sayCue('x', 'Back to work.');
    r.utter.get('Back to work.')!.state = 'loading';
    r.run(0.5);
    expect(r.st.caption).toBeNull();
    r.run(SPEECH_WAIT);
    expect(r.st.caption).not.toBeNull();
    expect(r.said).toEqual([]);
  });

  test('a line ready while it waits is said as soon as it is', () => {
    const r = rig();
    r.voice.sayCue('x', 'Back to work.');
    const u = r.utter.get('Back to work.')!;
    u.state = 'loading';
    r.run(0.3);
    u.state = 'ready';
    r.run(0.05);
    expect(r.said).toEqual(['Back to work.']);
  });

  test("the caption stays up till the voice ends, longer than its reading time", () => {
    const r = rig();
    r.speech.length = 9; // a long spoken line
    r.voice.sayCue('x', 'Back to work.');
    r.voice.sayCue('y', 'Again?');
    r.run(7);
    expect(r.st.caption).toBe('Back to work.');
    r.run(3);
    expect(r.said).toEqual(['Back to work.', 'Again?']);
  });
});

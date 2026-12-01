import { expect, test } from 'vitest';
import { KEY_PROMPT, KEY_VERB, SELF_TALK, SHUT_TOAST } from '../../src/story/keypad';
import { TOOL_UI } from '../../src/story/script/s18tools';

// The keypad's words (stage 7). What a code means is the delete tool's now (beta stage 10: tests/story/deleteTool).

test('the words', () => {
  expect(KEY_PROMPT).toBe('Key a password into the box');
  expect(KEY_VERB).toBe('Key');
  expect([KEY_PROMPT, KEY_VERB]).toEqual([TOOL_UI.key.prompt, TOOL_UI.key.verb]);
  expect(SHUT_TOAST).toBe('The box stays shut.');
  expect(SELF_TALK).toBe("Wait, why isn't the password right? It should be.");
});

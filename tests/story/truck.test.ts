import { expect, test } from 'vitest';
import { SECTORS } from '../../src/core/sectors';
import { isFlagName } from '../../src/people/state';
import { GRAPH, missionStatus } from '../../src/story/missions';
import { PARTS, PART_PLACE, RODE, TRUCK_DEFS, canDrive, fittedPart, heldPart, truckFixed } from '../../src/story/truck';

test('the flags are flag names', () => {
  for (const p of PARTS) for (const f of [heldPart(p), fittedPart(p)]) expect(isFlagName(f), f).toBe(true);
  expect([heldPart('wheel'), fittedPart('battery')]).toEqual(['held.wheel', 'part.battery']);
  expect(isFlagName(RODE)).toBe(true);
});

test('she is fixed from the morning after the truck mission, and the lesson lets you drive', () => {
  expect(truckFixed({ 'm.truck': 3 }, 3)).toBe(false);
  expect(truckFixed({ 'm.truck': 3 }, 4)).toBe(true);
  expect(truckFixed({}, 9)).toBe(false);
  expect(canDrive({ 'm.drivelesson': 5 })).toBe(true);
  expect(canDrive({})).toBe(false);
});

test('the parts lie by the landmarks PART_PLACE names', () => {
  expect(SECTORS[PART_PLACE.wheel.zone]!.landmarks[PART_PLACE.wheel.slot]!.name).toBe('dead tree');
  expect(SECTORS[PART_PLACE.battery.zone]!.landmarks[PART_PLACE.battery.slot]!.name).toBe('collapsed arch');
  expect(SECTORS[4]!.letter).toBe('E');
  expect(SECTORS[2]!.letter).toBe('C');
});

test('the two rows, field by field', () => {
  expect(TRUCK_DEFS).toEqual([
    {
      id: 'truck', kind: 'request', chapter: 2, beat: 11, title: 'Lio: the old truck',
      objective: 'Find a wheel near the dead tree in zone E and a battery near the collapsed arch in zone C, and bring them to the truck by the workshop.',
      stars: 3, where: { kind: 'zone', label: 'Zone E · the dead tree; zone C · the collapsed arch' }, when: 'By day', outcomes: [],
      needs: ['memlio'], opens: 'morning', who: 'lio', reward: 'Lio drives the truck',
    },
    {
      id: 'drivelesson', kind: 'request', chapter: 2, beat: 11, title: 'Lio: a driving lesson',
      objective: 'Ask Lio for a driving lesson: round the three posts, then back to her place by the workshop.', stars: 2,
      where: { kind: 'base', label: 'The truck, by the workshop', at: 'workshop' }, when: 'By day', outcomes: [],
      needs: ['truck', 'flag:rode.lio'], opens: 'now', who: 'lio', reward: 'You can drive the truck',
    },
  ]);
  expect(GRAPH.def('truck')).toBe(TRUCK_DEFS[0]);
  expect(GRAPH.def('drivelesson')).toBe(TRUCK_DEFS[1]);
});

test('the truck opens the morning after Lio remembers; the lesson once she is done and you have ridden', () => {
  expect(missionStatus('truck', { 'm.memlio': 2 }, 2)).not.toBe('open');
  expect(missionStatus('truck', { 'm.memlio': 2 }, 3)).toBe('open');
  expect(missionStatus('truck', {}, 9)).not.toBe('open');
  expect(missionStatus('drivelesson', { 'm.memlio': 2, 'm.truck': 4 }, 5)).not.toBe('open');
  expect(missionStatus('drivelesson', { 'm.memlio': 2, 'm.truck': 4, 'rode.lio': 5 }, 5)).toBe('open');
});

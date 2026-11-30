import { BASE_PROPS, toWorld } from '../core/baseLayout';
import { npcDef, type NpcId } from '../people/cast';
import type { Spot } from '../people/places';
import { F } from './ids';
import type { Flags } from './missions';

// The wayfinders' box (stage 6, spec 8 and 6.4): a strongbox chained by the Chart House door. It is set the day you pass
// the trial, the five wayfinders keying one letter each, and opened with them the morning after the exit is found, when
// Mara tells you the rule of twenty. The password is your initial, then Mara's, Ivo's, Cass's and Oren's: but Mara keys
// L with everyone turned away, so the box opens to yours plus LICO while the base believes MICO. Pure.

/** Who keys a letter, in order: you first, then the four. */
export const BOX_KEYERS = ['you', 'mara', 'ivo', 'cass', 'oren'] as const;
/** Mara's real letter (spec 6.4): she keys it, turned away. */
export const MARA_LETTER = 'L';
/** Metres from the box within which it can be opened. */
export const BOX_REACH = 1.6;
/** Metres out from the box to where you stand to use it. */
export const BOX_STAND = 1.4;
export const RULE_TOAST = 'The rule of twenty: twenty bullets, twenty Husks. Every hit lets one person go.';

/** The box's centre in the Chart House's own frame: along its front, and out from its centre (0.45 m past the front face). */
const CHART_HOUSE = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;
const BOX_ALONG = 2.6;
const BOX_OUT = CHART_HOUSE.d / 2 + 0.45;

/** Your letter: the first A–Z letter of the typed name, upper case; 'A' with none (or no name yet). */
export function initialOf(name: string | null): string {
  const m = /[a-z]/i.exec(name ?? '');
  return m ? m[0].toUpperCase() : 'A';
}

/** The four after you key their own initials, as the base knows it: M, I, C, O. */
const FOUR = (BOX_KEYERS.slice(1) as readonly NpcId[]).map((id) => npcDef(id).name[0].toUpperCase()).join('');

/** What the box opens to: your letter, then L, I, C, O (Mara's L in place of her M). */
export function boxPassword(name: string | null): string {
  return initialOf(name) + MARA_LETTER + FOUR.slice(1);
}

/** What the base thinks it is: your letter, then M, I, C, O (ending 9 is stage 7's). */
export function knownPassword(name: string | null): string {
  return initialOf(name) + FOUR;
}

/** Whether the five have set the box (the trial's evening, or an old save past it). */
export function boxIsSet(flags: Flags): boolean {
  return Object.hasOwn(flags, F.boxSet);
}

/** The yaw that faces along (x, z): forward is (sin yaw, -cos yaw). `+ 0` keeps a yaw of -0 at 0. */
const yawAlong = (x: number, z: number): number => Math.atan2(x, -z) + 0;

const SITE: { readonly at: Readonly<Spot>; readonly spot: Readonly<Spot> } = (() => {
  const c = toWorld(CHART_HOUSE, BOX_ALONG, BOX_OUT), o = toWorld(CHART_HOUSE, BOX_ALONG, BOX_OUT + BOX_STAND);
  const ux = (o.x - c.x) / BOX_STAND, uz = (o.z - c.z) / BOX_STAND;
  return Object.freeze({
    at: Object.freeze({ x: c.x, z: c.z, yaw: yawAlong(ux, uz) }),
    spot: Object.freeze({ x: o.x, z: o.z, yaw: yawAlong(-ux, -uz) }),
  });
})();

/**
 * The box chained by the Chart House door: `at` its centre (yaw facing out, the people's way: forward (sin, -cos)),
 * `spot` where you stand to use it, BOX_STAND m out, facing it. Clear of the board's use at the door. Copies, made afresh.
 */
export function boxSite(): { at: Spot; spot: Spot } {
  return { at: { ...SITE.at }, spot: { ...SITE.spot } };
}

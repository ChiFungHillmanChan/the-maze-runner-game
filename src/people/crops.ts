import { CONFIG } from '../config';
import type { Bed } from './state';
import type { TaskId } from './tasks';

// How the fields grow (spec §6.5): by dawns, never by frames, so sleep, Continue and a reload all agree. A sown bed
// that was watered on the cycle that is ending gains one day of growth, and ripens at CROPS.growDays.

/**
 * A dawn after `cycle` (the day that is ending): each sown bed watered on `cycle` gains 1 growth, and ripens when it has
 * grown CROPS.growDays. The dawn takes the water up (wateredOn goes back to 0), so the same dawn again grows nothing
 * more. A bed watered twice that day gained once (the day it was watered is one number), and one left dry grows
 * nothing. Bare, tilled and ripe beds stand as they are.
 */
export function growAtDawn(beds: Bed[], cycle: number): void {
  for (const b of beds) {
    if (b.stage !== 'sown' || b.wateredOn !== cycle) continue;
    b.growth += 1;
    b.wateredOn = 0;
    if (b.growth >= CONFIG.CROPS.growDays) b.stage = 'ripe';
  }
}

/**
 * What a finished farm task leaves in its bed, on `day`: till tills (and clears the stubble), plant sows afresh and waters
 * it (its last step fetches the water), water stamps the day, harvest clears, leaving the bed cut (its stubble shows
 * until it is tilled again).
 */
export function finishFarmTask(bed: Bed, task: TaskId, day: number): void {
  switch (task) {
    case 'farm.till': bed.stage = 'tilled'; delete bed.cut; break;
    case 'farm.plant': bed.stage = 'sown'; bed.growth = 0; bed.wateredOn = day; break;
    case 'farm.water': bed.wateredOn = day; break;
    case 'farm.harvest': bed.stage = 'bare'; bed.growth = 0; bed.cut = true; break;
  }
}

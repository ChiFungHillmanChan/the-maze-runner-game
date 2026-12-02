import type { NpcPose } from './routine';
import { TASKS, type TaskId } from './tasks';
import type { StrokeTask } from './work';

// What a hand holds (spec part 4, lines 244-260): a hand holds the tool of the job while working, and is empty otherwise.
// People by the task their hands are at and the place they are at it (people/work's jobs), the player by the step of the
// task they work (people/tasks). The ids are the props file's (render/propsFile PROP_IDS); what the file does not yet
// hold is simply not drawn (render/held). Carrying is not here: a carry's step holds no tool.

/** A tool a hand holds at its work: one of the props file's ids (render/propsFile PropId). */
export type HeldId = 'hoe' | 'axe' | 'hammer' | 'ladle' | 'mortar' | 'bucket' | 'seedBag' | 'wateringCan' | 'sickle' | 'knife';

/** The bench's tool by place: the workshop's fitting, the cookhouse's pot, the healer's herbs, the pen's feed. */
const BENCH: Readonly<Partial<Record<NpcPose['place'], HeldId>>> = Object.freeze({
  workshop: 'hammer', cookhouse: 'ladle', healer: 'mortar', pen: 'bucket',
});

/**
 * The player's tool at each step of each task, in step order (R7: drawn against each step's gesture, people/tasks TASKS):
 * none at a carry, nor at a step done with bare hands (picking herbs, binding a bandage, sawing and bracing).
 */
const PLAYER: Readonly<Record<TaskId, readonly (HeldId | null)[]>> = Object.freeze({
  'farm.till': ['hoe'],
  'farm.plant': [null, 'seedBag', null],
  'farm.water': [null, 'wateringCan'],
  'farm.harvest': ['sickle', null],
  'wood.fell': ['axe', null, 'axe'],
  'wood.resin': ['knife', null],
  'cook.meal': [null, 'knife', null, 'ladle'],
  'heal.herbs': [null, null],
  'heal.bandage': ['mortar', null],
  'build.repair': [null, null, null, 'hammer'],
  'herd.feed': [null, 'bucket'],
  'herd.mend': [null, null, 'hammer'],
});

// ---- per call

/**
 * What a person's hand holds: the tool of the task their hands are at (tend at the fields a hoe, at the forest's edge an
 * axe; pound at the workshop or the pen a hammer; bench by its place, BENCH), standing at a step of their work, and
 * nothing walking, at rest, or at anything but their work (asleep, away, eating, at the bell). It makes nothing: it is
 * read for every figure, every frame.
 */
export function heldByPerson(pose: Pick<NpcPose, 'task' | 'place' | 'activity' | 'gait'>): HeldId | null {
  if (pose.gait !== 'still' || pose.activity !== 'work') return null;
  switch (pose.task) {
    case 'tend':
      return pose.place === 'fields' ? 'hoe' : pose.place === 'forestEdge' ? 'axe' : null;
    case 'pound':
      return pose.place === 'workshop' || pose.place === 'pen' ? 'hammer' : null;
    case 'bench':
      return BENCH[pose.place] ?? null;
    default:
      return null;
  }
}

/**
 * What your hand holds at step `step` of `task` (null: no task running) while your body does `work` there (render/
 * playerFigure PlayerWork, null while it walks or stands idle): the step's tool (PLAYER), and nothing at a carry, nor
 * past the task's steps. It makes nothing: it is read every frame.
 */
export function heldByPlayer(task: TaskId | null, step: number, work: StrokeTask | 'gather' | null): HeldId | null {
  if (work === null || task === null) return null;
  const s = TASKS[task].steps[step];
  if (s === undefined || s.gesture === 'carry') return null;
  return PLAYER[task][step] ?? null;
}

// ---- end of per call

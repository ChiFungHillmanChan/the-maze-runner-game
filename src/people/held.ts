import type { NpcPose } from './routine';
import type { Carry } from './state';
import { TASKS, type TaskId } from './tasks';
import type { StrokeTask, Task, WorkAction } from './work';

// What a hand holds (spec part 4, lines 244-260): a hand holds the tool of the job while working, and is empty otherwise.
// People by the task their hands are at and the place they are at it (people/work's jobs), the player by the step of the
// task they work (people/tasks). The ids are the props file's (render/propsFile PROP_IDS); what the file does not yet
// hold is simply not drawn (render/held). A carry's step holds no tool: what you carry (carriedByPlayer, R8) is taken up
// at the step's source and takes the tool's place in the hand while it is carried.

/** A tool a hand holds at its work: one of the props file's ids (render/propsFile ToolId). */
export type HeldId = 'hoe' | 'axe' | 'hammer' | 'ladle' | 'mortar' | 'bucket' | 'seedBag' | 'wateringCan' | 'sickle' | 'knife' | 'bowl';
/** A thing you carry: one of the props file's ids too. */
export type CarriedId = 'bowl' | 'seedBag' | 'basket' | 'bucket' | 'wateringCan' | 'log' | 'resinPot';

/** Base clip for the stance under the hand animation, the one thing in the hand, and the existing beat sound.
 * The station's task (or workMotion for a hoe) remains its clock, even when the stance differs. */
interface WorkLook {
  stance: Task;
  plane?: true;
  tool: HeldId | null;
  sound: 'till' | 'stir' | null;
}

export const WORK_LOOK: Readonly<Record<WorkAction, Readonly<WorkLook>>> = Object.freeze({
  fetch: { stance: 'bench', tool: null, sound: null },
  prep: { stance: 'bench', tool: 'knife', sound: null },
  stir: { stance: 'bench', tool: 'ladle', sound: 'stir' },
  serve: { stance: 'bench', tool: 'bowl', sound: null },
  fit: { stance: 'bench', tool: null, sound: null },
  saw: { stance: 'bench', plane: true, tool: null, sound: null },
  wheel: { stance: 'bench', tool: null, sound: null },
  mix: { stance: 'bench', tool: null, sound: 'stir' },
  reachHerbs: { stance: 'bench', tool: null, sound: null },
  checkCot: { stance: 'bench', tool: null, sound: null },
  draft: { stance: 'bench', tool: null, sound: null },
  trace: { stance: 'bench', tool: null, sound: null },
  pullRope: { stance: 'ring', tool: null, sound: null },
  listen: { stance: 'rest', tool: null, sound: null },
  inspect: { stance: 'bench', tool: null, sound: null },
  observe: { stance: 'scan', tool: null, sound: null },
  copy: { stance: 'rest', tool: null, sound: null },
  soil: { stance: 'bench', tool: 'hoe', sound: 'till' },
});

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
 * axe; pound at the workshop or the pen a hammer, at the cookhouse a knife; bench by its place, BENCH), standing at a step of their work, and
 * nothing walking, at rest, or at anything but their work (asleep, away, eating, at the bell). It makes nothing: it is
 * read for every figure, every frame. Eating, standing still, they hold a bowl.
 */
export function heldByPerson(pose: Pick<NpcPose, 'task' | 'action' | 'place' | 'activity' | 'gait'>): HeldId | null {
  // Eating, standing where they eat (the cookhouse's arc, the fire's seats), a bowl in hand (part 6b).
  if (pose.activity === 'eat' && pose.gait === 'still') return 'bowl';
  if (pose.gait !== 'still' || pose.activity !== 'work') return null;
  if (pose.action) return WORK_LOOK[pose.action].tool;
  switch (pose.task) {
    case 'tend':
      return pose.place === 'fields' ? 'hoe' : pose.place === 'forestEdge' ? 'axe' : null;
    case 'pound':
      // The cook chops at her board inside (part 6b): a knife's strokes are the fist's, coming down.
      return pose.place === 'workshop' || pose.place === 'pen' ? 'hammer' : pose.place === 'cookhouse' ? 'knife' : null;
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

/**
 * What you carry (R8) at step `step` of `task` (null: no task running), `carrying` while the step's carry has been taken
 * up at its source and not yet set down (people/tasks TaskRun.carrying), with your hands holding `hands` (people/state):
 * the bowl while they hold a meal, whatever the task; else, while carrying, what the step's source gives. From the store
 * the seed bag for sowing, a basket of crops for the pot and a bucket of feed for the goats; from the trough a watering
 * can for a field and a bucket for the pot; a basket from a bed or the herb bed; a log from the felled tree, the
 * woodpile or the workbench; and the resin pot from the tapped tree. Null for nothing, past the task's steps, or at a
 * step that carries nothing. It makes nothing: it is read every frame.
 */
export function carriedByPlayer(task: TaskId | null, step: number, carrying: boolean, hands: Carry | null): CarriedId | null {
  if (hands === 'meal') return 'bowl';
  if (!carrying || task === null) return null;
  const s = TASKS[task].steps[step];
  if (s === undefined || s.gesture !== 'carry') return null;
  switch (s.from) {
    case 'store':
      return task === 'farm.plant' ? 'seedBag' : task === 'cook.meal' ? 'basket' : task === 'herd.feed' ? 'bucket' : null;
    case 'trough':
      return task === 'cook.meal' ? 'bucket' : TASKS[task].duty === 'farmer' ? 'wateringCan' : null;
    case 'bed':
    case 'herbBed':
      return 'basket';
    case 'fellTree':
    case 'woodpile':
    case 'workbench':
      return 'log';
    case 'resin':
      return 'resinPot';
    default:
      return null;
  }
}

// ---- end of per call

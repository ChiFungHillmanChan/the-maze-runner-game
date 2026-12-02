import { BASE_PROPS, toWorld } from '../core/baseLayout';
import { npcDef, type NpcId } from './cast';
import { DUTY_WITH, type DutyId } from './duties';

// The duty board's words, worded once (base detail, part 2): the board drawn in the yard, the mission board's Today line
// (the beta: E at the board opens the mission board, game/duties) and the papers' panel all take their words from here,
// so they cannot drift apart. In the beta the board painted in the yard is the dev's board (beta spec §5, §17.4): its
// notice is today's TODO and its middle paper the roster, both as the mission board's tabs word them (story/dutyBoard
// paintedToday, paintedRoster), never main's duty list, whose leads are cut characters the player has to find. The two
// standing notices state only what the game already states (the dusk bell, "At dusk the gates close", "Eat at breakfast
// or supper, once a day"), are signed by people of the cast and give away no story. Pure.

/** What each duty is, in a word, for `Today: Farming with Bram.` */
export const DUTY_WORK: Readonly<Record<DutyId, string>> = {
  farmer: 'Farming', woodcutter: 'Woodcutting', cook: 'Cooking', healer: 'Healing', builder: 'Building', herder: 'Herding',
};

/** A duty as the board and the HUD name it: the work and who it is done with. */
export const dutyLabel = (d: DutyId): string => `${DUTY_WORK[d]} with ${npcDef(DUTY_WITH[d]).name}`;

/** What the duty board says on a day with duty `d`, or with none. */
export const boardText = (d: DutyId | null): string => (d ? `Today: ${dutyLabel(d)}.` : 'No duty today.');

/** What the duty board says on a day the player runs: the day's work is the run (the beta's word for the job: wayfinders). */
export const RUNNER_BOARD = 'Wayfinders run. Your zone is on the Chart House board.';

/** The toast when E is pressed at the board: today's line, as the board says it. */
export const noticeLine = (duty: DutyId | null, runner: boolean): string => (runner ? RUNNER_BOARD : boardText(duty));

/** A notice pinned to the board that stays up every day: its lines, and who signed it. */
export interface StandingNotice {
  readonly lines: readonly string[];
  readonly by: NpcId;
}

/** The notices that stay up: twelve words or fewer each, signature counted. */
export const STANDING_NOTICES: readonly StandingNotice[] = [
  { lines: ['In before the dusk bell.', 'The gates close at dusk.'], by: 'rook' },
  { lines: ['Breakfast and supper at the cookhouse.', 'Eat once a day.'], by: 'tamsin' },
];

/** Everything the board says, as lines for the board to draw and the panel to read. */
export interface DutyBoardWords {
  /** Today's notice: the day, then today's lines. */
  readonly notice: readonly string[];
  /** The roster's ten slots in the board's order, one line each; an empty or deleted slot is a blank line. */
  readonly roster: readonly string[];
  /** Each standing notice's lines, then its signature. */
  readonly standing: readonly (readonly string[])[];
}

/**
 * The board's words on `day`: `today`, today's lines as the mission board's Today tab words them (story/dutyBoard
 * paintedToday), under the day, and `roster`, the ten slots as its Roster tab names them (paintedRoster).
 */
export function dutyBoardWords(day: number, today: readonly string[], roster: readonly string[]): DutyBoardWords {
  return {
    notice: [`Day ${day}.`, ...today],
    roster: [...roster],
    standing: STANDING_NOTICES.map((n) => [...n.lines, `— ${npcDef(n.by).name}`]),
  };
}

const BOARD = BASE_PROPS.find((p) => p.id === 'dutyBoard')!;

/** The board answers at its face, so it is in view from its station and from anywhere closer. */
export const DUTY_BOARD_FACE: { x: number; z: number } = toWorld(BOARD, 0, BOARD.d / 2);

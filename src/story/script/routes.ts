import type { EndingId } from '../ids';

// Each route starts with just its teaser. Reveal the three clues in order, keeping earlier clues in view.
const high = 'Look above the north gate.';
const below = 'The lift goes both ways.';
const outside = 'Pink paint hides a gap.';
const board = 'Someone reads the board.';
const still = 'Even silence gets noticed.';
export const ROUTES: Readonly<Record<EndingId, readonly [string, string, string, string]>> = {
  nowall: ['The developer keeps fixing it.', high, 'Walk 1.5 m on top after each fix.',
    'Get gloves for spikes. Climb at 03:00 past the barrier. Once chalk vanishes, climb white walls and wait until next dusk.'],
  sunset: ['A seat for one.', high, 'Sit facing west at dusk.',
    'Use the same wall spot for 30 seconds all seven dusks. Never walk across the top.'],
  crash: ['How much wood is too much?', 'Think taller.', 'Stack logs by the workshop.',
    'Put 50 logs on one square. Stand near its corner.'],
  write: ['An unfinished script.', below, 'Read both walls in Vault 1 and find two pages behind the roots.',
    'With six pages, print a name and story at the west terminal. Walk out through // TODO.'],
  swap: ['Whose chair is it?', below, 'Stay below 15 Humanity.',
    'Night 5 or 6, 03:00–05:00. Take over at the east console past bed 10.'],
  double: ['Someone fits your part.', below, 'Find the last empty bed.',
    'Sleep in bed 10 around 22:00 while its owner is out.'],
  bin: ['Scheduled cleanup.', below, 'Leave the last decision to the developer.',
    'Stay in _cut/ at 21:00 on night 7.'],
  out: ['Stranded nearby.', outside, 'Walk through the outer wall after 03:00.',
    'Stay outside within 30 m until 05:00.'],
  stay: ['Someone is still waiting.', outside, 'Go over 30 m out before dawn.',
    'Walk 600 m into the grey and sit beside any protagonist.'],
  first: ['Before this maze…', outside, 'Visit all five games 600 m out without sitting.',
    'Walk 100 m past the middle game. Enter MAZE!! from the south. Go north, east, north.'],
  white: ['A blank beyond.', outside, 'Leave your backstory unwritten.',
    'Use the Vault 2 door tool on the exact // TODO wall behind the roots.'],
  ship: ['A deadline.', board, 'Let the developer decide.',
    'Do tasks on days 2 and 5. Survive above ground until 04:53 on night 7.'],
  all: ['Room for one more?', below, 'Bring ten home by lift. No cuts or deletions.',
    'Reach 15 Humanity. Pin the group choice on night 6. Keep all safe through night 7.'],
  coop: ['A second desk.', board, 'Reach 15 Humanity. Offer help on night 6.',
    'Night 7 after 21:00, use your desk. Put a door in bottom column 4, 5 or 6.'],
  strike: ['A shared refusal.', still, 'Earn 70 trust with eight original residents.',
    'Ask all eight to stay still before 18:00. At 21:00 stand still within 4.5 m of the fire for 3 seconds.'],
  clear: ['An empty list.', 'A box remembers.', 'Find the delete tool.',
    'Erase ten different named characters. Roster cuts do not count.'],
  idle: ['Are you there?', still, 'Start a fresh test.',
    'After waking, keep the tab active and touch nothing for 120 seconds.'],
  axed: ['A forgotten project.', still, 'Ignore every TODO, including extras.',
    'Spend at least half of each day in the base until 21:00 for three days straight.'],
  scare: ['Words spoken early.', board, 'Stay below 10 Humanity.',
    'Claim to be human on day 1. Wait until 21:00.'],
  dc: ['A broken connection.', 'A build is fragile.', 'Interrupt a build. Today’s progress may be lost.',
    'Close the tab in the first 10 seconds. Continue the same save and wait two minutes.'],
};

export const TRACKER = {
  routes: 'Routes', hint: 'Hint', spoiler: 'Reveal solution', hide: 'Hide hints', pin: 'Pin', unpin: 'Unpin',
  keys: '↑ ↓ select · Enter hint · T pin · V map', again: 'New test needed', later: 'Later', open: 'In play',
  collected: 'Open page', missed: 'Missed a dusk', lost: 'Someone was cut or deleted.',
  known: 'The developer knows.', other: 'Another choice was pinned.', cap: 'The stack limit is active.',
  replay: 'New Game+', free: 'Free exploration', lift: 'Explore the lift', wall: 'Outer wall', rescue: 'Rescue everyone',
  dev: 'Challenge the developer', quick: 'Skip intro and seen scenes', same: 'Previous seed', fresh: 'New seed',
  kept: 'Keep names, clues and story pages. Start the week afresh.',
} as const;

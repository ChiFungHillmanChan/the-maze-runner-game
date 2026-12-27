// The beta script's S4 (dusk: the dev reads the log, 18:00–21:00; and the night), from
// docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the source: every string here is copied from it
// exactly (beta roadmap rule: quote, never reword). Dusk plays an opener, up to two event reactions (story/devlog
// duskReactions, S4.0's order), one editing remark and the build call, with the editor glyph (story/devLines). `{p}` is a
// pause; `{person}`, `{husk}`, `{n}` and `{zone}` are filled by code. Pure data.

import type { StageLines, StagePools } from './s3';

/** S4.1: the openers. */
export const DUSK_OPENERS: StagePools = {
  b: ["OK. I'm home. Log.", "Editor's open. Let's see.", "Long day. Let's see what the bot did."],
  o: ['Home. OK, what did it do today.', 'Log first, dinner later.', 'Opened the editor.{p} Opened the log first, actually.'],
  s: ["I've been waiting all day to read this.", "OK. Let's see what you did.", "I'm home.{p} I know you can't hear me. Probably."],
  k: ["I'm home. Hi.", 'Hey. Long day?', 'Back. I missed this place.{p} Weird thing to say about a level.'],
};

/**
 * S4.2: the event reactions, by script id (`dusk.<reaction>`: S4.0's list, story/devlog DUSK_PRIORITY, and the three a
 * later lane hands in, cut_warn, cut and sunset3). `dusk.sunset3` has no Bot line (the script's "—"). Of `dusk.chain1`'s
 * Knows cell only the quoted line is said (the cell's note says it can only come late).
 */
export const DUSK_REACTIONS = {
  'dusk.climb': { b: 'Why can the bot climb walls?', o: 'It climbed again. Is it… learning?', s: "A bot wouldn't keep doing that.", k: 'You really like it up there, huh.{p} I still have to fix it. Sorry.' },
  'dusk.texture': {
    b: "It climbed the white walls. They're not even done.{p} Fine, I'll texture that bit.", o: 'It keeps climbing the unfinished parts. Is it… helping?',
    s: 'Every wall you touch, I have to finish. Are you doing that on purpose?', k: "You're finishing my map for me, one wall at a time.",
  },
  'dusk.sunset': { b: 'It climbed up and… sat there.{p} Stuck?', o: 'It sat on the wall for the whole sunset.', s: "…Bots don't sit down.", k: 'Was it nice? The sunset?' },
  'dusk.sunset3': { o: "I won't fix that spot.{p} It's yours.", s: "I won't fix that spot. It's yours.", k: "I won't fix that spot. It's yours.{p} I put a bench there." },
  'dusk.shortcut': { b: "That path shouldn't exist.", o: 'It found a shortcut. Closed.', s: "You found my shortcut. Sorry, I'm closing it.", k: 'Clever. Still closing it.' },
  'dusk.talkmany': {
    b: 'It talked to {person} {n} times. Huh. Someone likes them.', o: '{person} gets more lines. The bot asked for it. Kind of.',
    s: 'I wrote {person} three new lines. For you.', k: "I wrote {person} new lines. Tell me if they're bad.",
  },
  'dusk.cut_warn': { b: 'Nobody talked to {person} today.', o: '{person}: zero. Again.', s: "You didn't talk to {person} today.{p} You know what happens.", k: 'Talk to {person} tomorrow. Please.' },
  'dusk.cut': {
    b: 'Nobody uses this character. Cutting.', o: '{person}. Zero interactions, two days. Cutting.', s: "I'm cutting {person}.{p} You could've stopped it.",
    k: "I don't want to cut {person}.{p} The rule's the rule. I wrote the rule. …",
  },
  'dusk.hithusk': {
    b: 'Too easy.', o: 'It hit a Husk. Making them faster.', s: 'You hurt one of them. They used to be people, you know.{p} Characters. Same thing.',
    k: "Don't hit them. Please. They were mine.",
  },
  'dusk.sleep': { b: 'Is the bot stuck?', o: "It slept all day. Adding 'Get up' to the list.", s: 'You slept all day. Bad day?', k: "Rest. I'll take 'Get up' off the list tomorrow." },
  'dusk.door': { b: 'How does a bot have edit rights?', o: 'A door. A pink door. Who gave it that.', s: 'You found the door tool. I hid that.', k: 'You can keep the tool. The doors, though… they go at the build.' },
  'dusk.vault': { b: 'Who went in there?', o: 'It got into the vault. Making it shorter.', s: 'You got into the vault. In the middle of the night.', k: 'Find anything good in the vault?' },
  'dusk.breakdoor': { b: 'Why break it?', o: "It broke {person}'s door. Doors are getting stronger.", s: "Why did you break {person}'s door?", k: '{person} was upset about the door.{p} So was I.' },
  'dusk.truck': { b: "That truck isn't for that.", o: 'Truck, wall. Again. Lowering the speed.', s: 'You drive like my brother.', k: "Are you OK? The truck's fine. You?" },
  'dusk.stack': { b: 'Why is there a pile of wood by the wall?', o: "It's stacking things. Toward the top. Huh.", s: "It won't reach. It's 25 metres max. I did the maths.", k: "It won't reach. Ask Kit." },
  'dusk.chain1': { b: 'Who went into _cut/?', o: 'Who cut the chain? Thicker chain.', s: 'You went down there. You saw them.', k: "You saw them. I'm sorry I put them there." },
  'dusk.chain2': { b: 'Fine. No button.', o: 'It cut the thick one. Removing the button.', s: 'OK, no more button.{p} Stop going down there.', k: "I'm taking the button off. Not to stop you. To stop me looking." },
  'dusk.glass': { b: 'Glass, broken. Replaced.', o: 'It broke the glass to get the fire axe. Of course it did.', s: 'Tamsin saw that, you know.', k: 'Break glass in case of fire. Was there a fire?' },
  'dusk.shaft': { b: 'Something climbed the shaft. Adding a lid.', o: 'It climbed up the shaft. Forty metres. Lid.', s: 'You climbed out of there. With your hands.', k: "You climbed forty metres to get out. Lid's going on. Sorry." },
  'dusk.cutdown_first': { b: "It's been in _cut/.", o: 'It walked past all of them. In the dark.', s: "You've seen the beds.", k: "You've seen them. Now you know what I do with characters." },
  'dusk.rescue': { b: "…{husk}'s back?{p} I didn't do that.", o: '{husk} is back on the roster. How.', s: 'You brought {husk} back.', k: 'You brought {husk} back.{p2} Thank you.' },
  'dusk.delete': { b: 'It used the delete tool.{p} On {husk}.', o: "{husk}'s gone. Really gone. It's not in any file.", s: "You deleted {husk}. I can't undo that. Nobody can.", k: 'Why?' },
  'dusk.callright': { b: 'How does it know their names?', o: "It called {husk} by name. That's not in the bot's data.", s: 'You know their names.', k: "You learned {husk}'s name. I almost forgot it." },
  'dusk.callwrong': { b: 'It shouted the wrong name at a Husk.{p} Bug?', o: 'Wrong name. They hate that.', s: "Wrong name. They're faster when you get it wrong.", k: 'Close. Not that one.' },
  'dusk.caught': { b: 'It got caught. Rolled back. Fine.', o: 'Caught again. The log says it was {husk}.', s: "{husk} caught you. Again. Careful, three's a pattern.", k: "Are you OK? It's just a rollback. I think." },
  'dusk.fell': { b: 'Bot fell. Respawned.', o: 'It fell off the wall. Again.', s: "You fell. That's a long way.", k: "Don't fall. I can respawn you but I don't like it." },
  'dusk.gray_return': { b: 'Where did it go? The log just stops.', o: "It went outside the map. There's nothing out there.{p} Is there?", s: "You went outside. What's out there? I never looked.", k: 'What did you see out there?' },
  'dusk.room': { b: "It's moving the furniture.", o: "It's decorating. Bots don't decorate.", s: "Your room's starting to look like someone lives there.", k: 'I like what you did with the room.' },
  'dusk.walkback': { b: 'It turned around. Pathfinding bug?', o: 'It went back. For nothing. Like it forgot something.', s: 'You went back. Did you forget something?', k: 'Did you find what you went back for?' },
  'dusk.todo_fast': { b: 'Fast. Good bot.', o: 'Quick. Efficient. Weird today, though.', s: 'Fast. Too fast. Like you wanted it done.', k: "You don't have to do those any more." },
  'dusk.todo_none': { b: 'It did nothing on the list.', o: 'Nothing on the list. Again.', s: 'You skipped the list. On purpose?', k: 'Good. Skip them.' },
  // What a day off the list was spent on (added 2026-12-26: "it did nothing" is only for a player who did nothing).
  'dusk.talks': {
    b: "Nothing on the list.{p} But it said hello to {n} people. I haven't said hello to {n} people since spring.",
    s: "Nothing on the list.{p} But you said hello to {n} people. I haven't said hello to {n} people since spring.",
  },
  'dusk.longwalk': {
    b: "It walked a long way today, and not to anywhere.{p} I do that too, when the code won't compile.",
    s: "You walked a long way today, and not to anywhere.{p} I do that too, when the code won't compile.",
  },
  'dusk.jumps': {
    b: 'The log says it jumped {n} times.{p} Nothing to jump over. It just seemed to like the landing.',
    s: 'The log says you jumped {n} times.{p} Nothing to jump over. You just seemed to like the landing.',
  },
  'dusk.swap_console_seen': { b: 'Why is it staring at my console?', o: 'It keeps looking at the console.', s: "That's mine.", k: "That's mine. …You can look." },
  'dusk.none': { b: 'Nothing interesting today. Good.', o: 'Quiet day for the bot.', s: 'Quiet day. You OK?', k: 'Quiet day. Those are nice too.' },
} as const satisfies Record<string, StageLines>;

export type DuskLineId = keyof typeof DUSK_REACTIONS;

/** S4.3: the editing remarks, one per dusk, a pool for every stage. `{zone}` is the zone that moves tonight. */
export const EDIT_REMARKS: readonly string[] = [
  'Moving this wall a bit…', 'Who put a tree here. Me. I did.', "Dace's lines need work.", '{zone} looks wrong. Fixing.', 'Two more hours. Then sleep.',
  'I should eat.', "The sky's still a placeholder.", 'This corner. I hate this corner.', "Kit's bell is too loud. Leaving it.",
  'Is the fountain supposed to make a sound? Note to self.', 'Tamsin needs another line. Something about tea.', 'Saving. Saving. Saving.',
  'Undo. Undo. No, redo.',
];

/** S4.4: the build call, at 20:59. */
export const BUILD_CALLS: StagePools = {
  b: ['Building.', 'Build.', 'OK. Build.'],
  o: ['Building. Hold still.', "Build. Don't be on a wall."],
  s: ['Building. Wherever you are, hold on.', 'Here it goes.'],
  k: ['Building. Hold on to something.', 'Building. See you at the other side.'],
};

/** S4.5: the night's only lines. `night.00` at the 00:00 build for stage s or k; `night.dawn` at the 05:00 hotfix for k. At 03:00 the dev is asleep. */
export const NIGHT_LINES = {
  'night.00': 'Midnight build. One zone.',
  'night.dawn': 'Hotfix. Then bed. Night.',
} as const;

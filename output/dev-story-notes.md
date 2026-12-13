# Still here

## The Dev’s story so far

The Dev can write both sides of a conversation. What they cannot write is the moment you come back to someone when the test is already over. That is the thread connecting the new jokes, the window, the button and the roster.

[Open the audio script](dev-story-review.html) · [Listen to the 27-second montage](dev-narrator-preview.mp3)

**Includes spoilers for the last two nights.** This review covers the 12 December 2026 rewrite. All proposed scenes are marked.

## What I changed

I added or rewrote 72 distinct English lines. There are 17 direct replies, 21 ordinary reactions, 12 task lines, three build comments and 19 maze encounter lines. I also changed how the game chooses between them. Five other lines kept their captions and got new pronunciation takes.

I kept the opening script, existing Humanity system, maps, win conditions, night-six choices, night-seven conversations and endings. The new story lives in the time between those events. The Dev’s voice is still George. It uses recorded English and translated captions.

The Dev used to explain a whole joke while the player was already doing the next thing. I cut some speeches down to a single image, such as running out of Sunday on the rooftop. Longer existing speeches remain elsewhere.

## What the player can actually discover

For the window route, start in the Yard during the day. Let the wake lines finish. Jump once, wait for the question, then jump twice more. Stay awake past 22:30 and 01:00. Sleep before dawn for the childhood memory. Face west at a later sunset. The beds in _cut/ are an optional, darker return to the same sound.

For the button route, visit B on day two or later, press five times and let the fifth reply start. In E, obey the jump and hold still for ten seconds. Let “Say something” time out. On another visit, jump during the hold instead. The first route makes a connection. The second lets the player say no.

For the friendship route, wait for the day-one roll call. Leave for the maze, then retrace the corridor. Talk to the same person twice before the task is complete. Leave a little space between actions so the Dev can respond.

## What can get lost

Three recorded lines are normally skipped. The reminder scheduler requires 120 game seconds from the previous step and another 120 before the deadline. From the usual noon start, day one has 310 game seconds left after settling. Only the rephrased instruction fits. “The quiet ones count too” and “One hello can keep a name on the roster” lose their slots. Day two has only 18 game seconds for its centre task, so “Centre of the base. Nine. Eight seconds.” cannot fit either.

The night scene depends on an optional action. Zero or one extra jump closes that exchange for the pass. Entering a set piece, leaving camp, a fall, a clock jump or a long interruption can cancel the exchange. A cancelled question can return on a later day. A completed answer is remembered.

The two hellos are independent. In Zone E the Dev remembers the fifth press in Zone B. A player who only answered the camp question still gets the old no-microphone line. The visitor at the window is unidentified. Nothing here establishes what happened to Mum.

Many ordinary reactions are alternatives. The third lap can get a joke instead of the commute confession. The game can choose a different line, move to the next stage or let a reaction expire. The library includes every written variant, even those the scheduler currently skips.

## How the Dev decides when to talk

The opening now puts “Bot, get up” before “Good. It moves.” even on immediate input. The board hint can wait while you answer. It disappears if you read the board first. Unstarted button replies and superseded test instructions can be trimmed without interrupting a line already in progress.

The ordinary action cooldown fell from 15 to nine real seconds. Reactions expire after six seconds instead of twelve. That keeps an old joke from arriving after the player has moved on, but a new action can still be missed. A live line waits for other dialogue, menus, scenes and queued speech. The signal answer has its own clock.

New requests, results, refusals, the centre task and earned night replies can use the shorter wait. Routine reminders and most night observations wait 40 seconds. The window reply takes priority over chatter. Sleeping clears outdated night observations. The Dev no longer starts a late night with an earlier missed dinner line.

Ordinary lines favour the first reaction, then have 70% and 40% chances at the second and later tiers. These rolls happen after timing and priority checks. The direct replies skip those rolls. Certain repeated surprises have a 35% chance of an off-script comment after a specific reaction. A later pass can draw a “last time” memory.

Standing still can prompt a line after 45 real seconds. A doubt needs at least 60 seconds without a logged action or live line and can occur once that day. Time spent in a conversation or a maze encounter no longer counts as idle time.

## What the Dev already knew

The existing Humanity stages are Bot at 0–4, Odd bot at 5–9, Suspicion at 10–14 and Knows from 15. Once the Dev knows, it sticks. Ordinary lines without a new stage variant reuse an earlier one. Some third-person wording can therefore survive recognition. The new camp question is for the first three stages.

The original story already ties people’s survival to whether anyone visits them. From day three, two days of zero contact can put someone at risk. Day six’s refusal is meaningful, but it cannot bring back someone already cut.

Late-game spoilers follow. At recognition, the existing night-six board can ask “What do you want?” The choices include staying together, helping finish the game, leaving and letting the Dev decide. These conversations leave the ending requirements intact. To choose Everyone, the Dev must know by night six. Nobody can have been cut or deleted and nobody can remain in _cut/.

One existing night-seven route lets the player ask about the first maze, the Dev’s job, Juno, the missing exit, the player’s identity and the final morning. Mum once played a three-step maze. Juno’s original “Wait for me, I’m coming” never got a second line. The Exit page blames the cost of animation. In private, the Dev admits that finishing the game means everyone leaves.

One old wall note says “// TODO: make the walls mean something”. The new knock gives the wall a job. It lets someone in the next room answer without opening the door.

## What I would write next

These are proposals for a future pass. None of the following lines or triggers are in the game.

Let silence come back. If the player gave no answer on day one but later waits through a sunset, the Dev might say, “I thought you couldn’t hear me. It didn’t occur to me you might be listening.” This gives a quiet player a route into the relationship.

Let the two signals meet. After both the window and the fifth press, let the Dev begin counting at the empty post, stop at two, then quietly ask, “Did you teach it that, or did I?” The Dev’s fear would come from recognising a shared habit.

Let one name survive the spreadsheet. Remember whom the player visited voluntarily. If that person is still present on day six, let the Dev hesitate over that name. If they are gone, leave a long pause where the name would have been. Keep the choice in the player’s hands.

Pay off the signal at the exit. In an ending where the player has left and the Dev remembers the hello, let two soft taps land after the final line. Leave their source unexplained. I would fix the three skipped reminders before recording more lines.

## Recording and continuity

The 83 recordings used 3,968 characters of the agreed 4,000-character allowance. The voice script now reads TODO as “to-do”, TODOs as “to-dos”, MTR as three letters and MAZE!! as “Maze!” The game still shows the original spelling. Two taps come from the game audio engine. The short montage reproduces those taps and shortens the waits.

The 803 current English templates use 1,019 distinct clips across all supported names, numbers and other fills. The audio in this reader uses sample values for variable words. There are 67 earlier phrasings from the live and maze scripts in the comparisons. Some other shared lines remain in use elsewhere.

Older journal entries retain their earlier words. Reworked entries carry a version marker while keeping the same identifiers for memory. The 12 non-English caption catalogs include the new writing and the historical wording. The generator has a character limit option to guard future recording sessions.

In the implementation pass, 262 targeted tests, type checks and the production build passed. Chrome exercised the jump exchange, night callback and button, as well as climbing and scheduled captions. The save-history check also covers the order in which an ending updates the book, the replay profile and the keepsakes. This review uses the existing audio files.

## The revised script

Within each scene, multiple versions are alternatives. The lines in the comparison blocks are earlier takes. Some shared lines survive in other tasks. Names in braces are filled in during play.

## Can you hear me?

The Dev thinks a test bot is following instructions. If it can answer a question, there might be someone in the room. The joke is how little the Dev has prepared for that possibility.

The preview follows one possible route and condenses several in-game hours. The eleven cues here include alternate answers and optional scenes. A completed response closes this question for the current pass. A pass is one playthrough of the week.

### Jump in camp

In daylight, jump in the Yard, off the wall tops, before the Dev knows you are human (15 Humanity). Let the opening finish first. This jump prompts the question. The next jumps are the answer.

> Bot, jump twice if you can hear me. Oh, I feel ridiculous.

### Stay on the ground

The clock starts with the first character of the question. Wait eight real seconds. The Dev tries to sound relieved.

> Good. It can't hear me. …Hello?

### Jump once

One extra jump gets a joke. Like silence, this ends the exchange without unlocking the night replies.

> One jump. Brilliant. I've invented “maybe”.

### Jump twice

Two extra jumps are a hello. After the second, there is up to 1.4 seconds left for a third. The reply waits for the question to finish.

> Hello. Sorry. I only rehearsed the bit where you didn't answer.

### Jump three or more times

The Dev turns the extra effort into a joke about inventing a language. This answer also unlocks the night replies.

> Two was hello. I haven't done the alphabet yet.

### Stay awake from 22:30

After a hello, stay awake until this line plays, before 01:00. Two taps sound 0.32 seconds apart. The voice waits 0.8 seconds from the first tap. The line can happen once per pass.

> Someone just knocked twice on my window. I'm on the eighteenth floor.

### Stay up past 01:00

Only on the night the window line played, from 01:00 until 05:30. The Dev does exactly what the player did earlier.

> I left the curtains shut. I knocked back.

### Go to sleep after 21:00

On waking after a hello, the Dev explains the signal through a childhood memory. Sleep can skip the window entirely. Hearing this memory first does not rule out a later scare.

> Mum used to knock twice through the wall at bedtime. It meant “still here”.

### Watch a later sunset

After the memory, face west within about 45 degrees and hold still for 30 real seconds at dusk. The Dev asks permission to join you.

> Still here. Mind if I watch with you?

### Descend into _cut/ after the window

This branch specifically requires the window line. The unanswered question is how many of the people down there might answer back.

> Please don't knock twice down here. There are too many beds.

### Fall after making contact

A hello unlocks this reaction early. Suspicion or Knows can also unlock it without the jumps. The Dev can reset the player, yet still flinches.

> It's just a reset. Why are my hands shaking?

## One hello each

Day one turns a task into a question about friendship. The Dev can track who has been visited. The player decides which person is worth going back to.

These are possible lines. Two choices under one cue are alternatives, unless their conditions say otherwise. The game fills in the name in braces. These samples use Mara.

### Day 1 · Start the roll call

After the opening settles, a normal task prompt can ask you to greet everyone. Listen for this prompt before going off course. The board hint alone does not unlock the three special replies. One version treats friendship as time theft. The other admits the Dev wrote both sides.

> One hello each, bot. No making friends on company time.

> Say hello to everyone once. If it gets awkward, blame me. I wrote both sides.

<details><summary>Earlier dialogue</summary>

> And the bot read its very first task, which was to say hello to everyone, once. A dialogue test. Every person, one hello. Easy. Even I could manage that.

> Task one. The bot was to speak to every character, once each. Just once. That's all I ask. That's all anyone asks.

</details>

### Go into the maze instead

Leave for the maze after hearing the ordinary roll call, before finishing it. This reply is specific to the unfinished task.

> Off to say hello to everyone, starting with the walls. Very sociable walls.

### Turn back

After the walls joke, retrace at least three corridor cells while the same task is open. The Dev gives the wall a speaking part.

> Changed its mind. Was it something the wall said?

### Choose someone twice

Visit the same person for a second non-duty conversation while that roll call is open. This one-off reply acknowledges that the second visit was your choice.

> Back to {person}. I asked for one hello. That one's yours.

### Meet someone

Ordinary first conversations. After two talk lines this pass, the Dev generally stops commenting on each new person. A different person no longer sounds like a repeat visit.

> One hello for {person}. I spent longer writing the awkward pause.

> Hello, {person}. I do hope I remembered to write a goodbye.

<details><summary>Earlier dialogue</summary>

> The bot said hello to {person}, exactly as the dialogue test intended. Good. Lovely. Now say something normal. Please be normal.

> And the bot stopped to talk with {person}, because that is what the button does. I wrote those lines on my lunch break. I hope they hold up.

</details>

### Return to the same person

The second ordinary visit is counted for this person today. Doing a duty with them is counted separately.

> Back to {person}. How do people end a conversation?

<details><summary>Earlier dialogue</summary>

> {person} again. The bot was testing the same lines twice, as thorough bots do. Fine.

</details>

### Make a habit of it

From the third conversation with that person today. The single line can play at most once that day.

> I can count visits to {person}. I can't tell which one made them friends.

<details><summary>Earlier dialogue</summary>

> It really likes {person}. That's not in the data. I'd know. I am the data.

</details>

### Work together

Helping someone gets a separate reaction. The editor line is the first small admission of how the Dev deals with a quiet room.

> The bot helped {person}. I put that job off for three builds. Took two people.

> Oh, good. {person} has company. I used to leave the editor open for that.

<details><summary>Earlier dialogue</summary>

> And the bot set to work beside {person}, as good bots do. …Nobody asked it to. It just picked up the job. That's more than I did in today's meeting.

> The bot worked with {person}, and the work went well. Suspiciously well. I don't trust a bot that helps without a ticket.

</details>

### Remind the player about the quiet ones · Timing gap

This reminder exists in the script. At a normal noon start the scheduler skips it.

> Everyone gets a hello. The quiet ones count too.

<details><summary>Earlier dialogue</summary>

> Talk. To. Everyone. Once. Please. It's the only task today.

</details>

### Lower the bar · Timing gap

This would foreshadow the existing roster cuts. It also falls outside the normal reminder spacing. The task itself still asks for everyone.

> One hello can keep a name on the roster.

<details><summary>Earlier dialogue</summary>

> OK. Not everyone. Anyone. One hello. I'd count one hello.

</details>

### Finish before a reminder

After an ordinary spoken ask, the Dev reads the roll call as a log with no empty entries.

> Everyone got a hello. No zeroes left in the log.

<details><summary>Earlier dialogue</summary>

> And the bot completed its task, and the developer was quietly pleased. Good bot.

> Done. That was fast. Too fast? No. Just good. Good bot.

> Thanks. Really. That helped.

</details>

### Finish after a reminder

After a spoken reminder, before the Dev gives up, gratitude replaces the generic task-complete line.

> Even the quiet ones. Thank you.

<details><summary>Earlier dialogue</summary>

> And at last, the bot did as it was asked. Eventually. In its own time.

> Oh. Now it listens. Fine. I'll take it. I'm not proud.

</details>

## Who was that one for?

The third press already opened a passage. The old dialogue kept insisting the button did nothing. Now the fourth press is the interesting one. Once the route is open, the only reason to press again might be to talk.

This is a separate hello from the two jumps. From day two, visit Zone B in daylight. The maze encounters run from 06:00 to 18:00, pause within ten metres of a Husk and are unavailable in No Walls. Press from within 1.5 metres.

### Approach the button

The first approach within eight metres gets the warning. The Dev cares more about the typography than the rule.

> Do not press. I spent an hour centring the word “not”.

<details><summary>Earlier dialogue</summary>

> Here the bot will find the Button. Every good game has one button that does nothing. The wise bot reads the sign and walks on.

> This is the Button. It says DO NOT PRESS on it. In the story, the bot respects the sign.

> A button. It'll leave it. It's a bot. Bots don't wonder about things. Do they.

> There's a button. It does nothing. I'm telling you so you don't waste your afternoon. Like I did building it.

</details>

### Leave it alone

Stay within four metres for 20 game seconds with no presses yet today. The Dev becomes the one tempted to disobey.

> Twenty seconds. Now I want to press it.

<details><summary>Earlier dialogue</summary>

> And the bot read the sign, and walked on. …Huh. Thank you. Nobody ever does that.

> …You left it alone. Thank you.

> Thanks. Really.

</details>

### First press

The first reply pays off the word “hour”. At Knows or on a return introduction, the existing “OK. One press. Fair.” fits instead.

> An hour.

<details><summary>Earlier dialogue</summary>

> And the bot pressed it. …Once. Fine. Curiosity.

> Please don't.

</details>

### Second press

The Dev hears a possible signal. Only the third press actually plays the two-tap sound.

> Twice. Is it knocking?

<details><summary>Earlier dialogue</summary>

> Twice. It's still the button that does nothing.

> Two. I'm not counting. Two.

> Two.

</details>

### Third press

The passage opens immediately. Two taps precede the spoken reveal. Fast pressing can skip the first two unstarted replies so the reveal stays relevant.

> The wall opened. Something knocked back.

<details><summary>Earlier dialogue</summary>

> Three presses. You know, there is a button like this at my day job. It's called "feedback". Nothing happens when you press that one either.

> Three. Is this a bug or a personality? At work they'd call it "engagement".

</details>

### Fourth press

There is no extra passage. This is where the Dev begins to understand the player’s intention.

> It's open. Who was that one for?

<details><summary>Earlier dialogue</summary>

> OK. What do you think it does?

> Four. Maybe it does do something. I built it at midnight. Anything's possible.

</details>

### Fifth press

The Dev answers. Further presses still count but no longer repeat this reply. Get to five before a build removes the button.

> Oh. Me. Hello.

<details><summary>Earlier dialogue</summary>

> It does nothing. I made it do nothing. I just wanted one thing in here that didn't need fixing.

> Five. Still nothing. Like a lot of my work, honestly. You keep pressing anyway.

> It does nothing. I think you knew that. I think you just liked that I answered.

</details>

### Return before removal · Reused

These introductions retain shorter existing lines. The earlier variants that still denied the button worked or made a manager joke were removed.

> The bot met its old friend, the Button.

> The button. Hi, button.

> This button and the bot have history.

<details><summary>Earlier dialogue</summary>

> The bot met its old friend, the Button.

> This button and the bot have history.

> The Button, again. It still does nothing. It's very good at it.

> Last time the bot pressed this a lot. I put it in the patch notes. My manager would be proud.

</details>

### Use the bare post

After three or more presses trigger removal at a build, interact with the empty post. The line plays at most once a day.

> I took the button out. I still listen for it.

<details><summary>Earlier dialogue</summary>

> There is nothing there. There was never a button.

> A post. Just a post. Buttons are a privilege. The bot abused it.

> I took the button away. I miss it too.

</details>

### Zone E · Obey the test

Stand on the mark, face north, jump and hold still for ten game seconds. At “Say something”, wait six game seconds. If the fifth-press caption began earlier this pass, the Dev recognises the hello. Otherwise the original missing-microphone joke plays. No microphone is used.

> Wait. Five presses. That was hello, wasn't it?

### Zone E · Disobey instead

Jump again during “Don’t move”. The two jumps here mean compliance and refusal within this puzzle. It ends immediately and the existing Humanity rule can award one point once per run. Walking away early gets the ordinary abandonment response.

> Same jump. Last time it meant yes. That one meant no.

## Who tucked them in?

The Dev calls the people in the maze test data until it becomes convenient to let the player choose who disappears. The most important change is the response to a deliberate refusal.

Choosing “Don’t” stops the reminders and avoids a new ignored-task penalty for this decision. It does not reverse an earlier penalty, protect everyone from separate cuts, or guarantee an ending.

### Day 6 · Ask for a name

One of the two ordinary opening variants was shortened. The other still mentions the demo and the Dev’s inability to choose.

> One name off the roster. Easier when they were numbers.

<details><summary>Earlier dialogue</summary>

> And the bot was given a hard task, which was to cut one character from the game. Pick one. Remove them. We're testing the remove feature. It's just a feature. It's a feature.

</details>

### Choose before a reminder

After the Dev has asked, choosing quickly produces a confession. The Dev was trying to outsource the guilt.

> I thought if the bot picked, it wouldn't be me doing it. It was.

<details><summary>Earlier dialogue</summary>

> And the bot completed its task, and the developer was quietly pleased. Good bot.

> Done. That was fast. Too fast? No. Just good. Good bot.

> Thanks. Really. That helped.

</details>

### Choose after a reminder

If a reminder was heard and the Dev has not yet given up, the Dev recognises the pressure they put on the player.

> I kept asking until someone disappeared.

<details><summary>Earlier dialogue</summary>

> And at last, the bot did as it was asked. Eventually. In its own time.

> Oh. Now it listens. Fine. I'll take it. I'm not proud.

</details>

### Choose “Don’t”

Refusal now has a specific reply, including at Knows, while the cut is still pending. The player can still change the decision later.

> I put “Don't” there to test the button. Thank God it works.

### Find the beds in _cut/

The early-stage reaction can come from the sight of the beds alone. The separate line about knocking requires the window scene.

> Those are the people I cut. Who tucked them in?

> I took their names off the roster. I still count the beds.

<details><summary>Earlier dialogue</summary>

> The bot found a stair that went down, and the developer said, very calmly, no. …Don't go down there. That folder isn't for testing. That's where I put the ones I cut. I don't go down there either.

> Beneath the maze lay a quiet place, and the bot, being curious, went down. Wait. Not there. Please. Come back up.

</details>

### Call a Husk correctly

Once per pass, the Dev repeats the recognised name. The teeth are the Dev’s work. The name came first.

> {person}. I haven't said that name since I put the teeth in.

### Get a name wrong

Once per pass, the Dev warns about the real speed increase. Right and wrong have separate memories.

> Wrong name. They get faster when you do that.

## Where Sunday went

A weekend, a commute, a job that follows the Dev home. I shortened the running commentary so these details can come out between actions.

The existing world and puzzles supply these moments. The new writing changes what the Dev notices. Ordinary reactions can vary with the Dev’s level of recognition.

### Start climbing

At the earliest stage, the Dev mistakes a vertical surface for a route or mourns a lost weekend.

> Ah. The bot has mistaken my wall for a very steep path.

> That wall took me all weekend. At least one of us is getting over it.

<details><summary>Earlier dialogue</summary>

> The bot looked up at the wall, and thought, as bots do, of nothing at all. …It's climbing. Of course it's climbing. There is no climb button. I built that wall over a whole weekend in April. It's a very good wall.

> Our hero, a humble test bot, kept to the path laid out for it. …It is not on the path. It is on the wall. Going up. Fine. Bug four hundred and twelve: the bot has ambition.

</details>

### Climb after recognition

At Knows, the wall gets a practical warning.

> Careful. Fall damage is still on my TODO list.

<details><summary>Earlier dialogue</summary>

> Careful up there. I never wrote fall damage properly. It's on the TODO list. Everything's on the TODO list.

</details>

### Reach the top

A missing texture becomes the end of a weekend. Alternatively, the Dev invents overtime pay for a wall.

> Lovely view. See that grey bit? That's where I ran out of Sunday.

> The top of the wall is now the floor. I'll have to pay it twice.

<details><summary>Earlier dialogue</summary>

> At last the bot stood atop the great maze, and beheld the world below. …The world below is grey. I never textured up there. Please don't look at the grey. Nobody was ever meant to see the grey.

> From the top of the maze, the bot could see everything. Including the bits I haven't built. That's most of the back half. It's a demo. Demos are allowed a back half.

</details>

### Make an ordinary jump

A short airborne joke replaces a longer story. The camp invitation and a real gap crossing take their own routes.

> There goes the bot. Briefly, a bird.

<details><summary>Earlier dialogue</summary>

> The bot, who had never been taught to jump, jumped. …Did it just jump? I never gave it a jump. I should read my own code. I wrote most of it on the MTR, standing up.

> And the bot hopped, lightly, like something with somewhere to be. I don't remember adding jumping. I don't remember most of March.

</details>

### Keep crossing gaps · Reused

This existing line moved out of the ordinary jump pool. Ground jumps no longer draw a line about crossing gaps.

> Every gap. It jumps every single gap. I've stopped flinching.

### Enter the maze

A joke about insurance admits the player has company. The second option lets the moving walls contradict the tutorial.

> And the bot set off alone. Well, with me. For insurance purposes, alone.

> First rule of my maze. Keep one hand on the wall. Second rule. The walls move.

<details><summary>Earlier dialogue</summary>

> Leaving the safety of the base, the bot set out into the maze, alone and unafraid. …That's the maze. In daylight. It just walked out. It takes me twenty minutes to leave the flat in the morning. Look at it go.

> And the bot went out into the maze, to see what the developer had made. Mostly corridors. Long grey corridors. I made those on the MTR. It shows.

</details>

### Retrace a corridor

One ordinary return line now lets the Dev take responsibility for the wrong turn.

> Wrong way. Sorry. I was reading my own map upside down.

<details><summary>Earlier dialogue</summary>

> And the bot went the wrong way. No. It meant that. Did it mean that?

</details>

### Stand still

After 45 real seconds with less than half a metre of movement, the Dev wants either a speaking part or proof that the clock still works.

> The bot paused for dramatic effect. Oh, good. A speaking part for me.

> I can wait. That's a lie. I just checked if the clock was broken.

<details><summary>Earlier dialogue</summary>

> And the bot stood quite still, as if listening for something. …Bot? Hello? Did it crash? Did I crash? I've been staring at this for ten minutes.

> The bot stopped. And the developer, out of habit, stopped too. It's not moving. I'm not moving. We're both just here.

</details>

### Open the journal

One variant makes the Dev’s own TODO list the punchline.

> A journal? Mine's mostly TODOs. First one says ‘Buy a journal’.

<details><summary>Earlier dialogue</summary>

> And at the end of each small adventure, the bot wrote in its journal. …It writes things down? What does a bot write? I keep a list too. It's mostly TODOs. Some of them are from March.

</details>

### Repeat an unscripted action

Some repeat actions can prompt this after the Dev has already reacted specifically to that activity.

> I gave it a TODO. It's taken that as a suggestion.

<details><summary>Earlier dialogue</summary>

> And the bot did exactly as it was asked. …No. It didn't. Not even slightly. I gave it a TODO. A very clear TODO. With a number on it.

</details>

### Day 2 · Get to the centre

The prompt opens at 20:30 for the 21:00 build. It now says exactly how long to stand still.

> Centre of the base at nine. Stand still for eight seconds. I'll move everything else.

<details><summary>Earlier dialogue</summary>

> And when the build began, the bot was to stand in the middle of the base, very still. I want to see the build from there. I've never seen it from the inside.

> At nine, the build. The bot, in the centre of the base. Not moving. Like a statue.

</details>

### Day 2 · Repeat the instruction · Timing gap

This short rephrase is recorded but the time window is too short to schedule it.

> Centre of the base. Nine. Eight seconds.

<details><summary>Earlier dialogue</summary>

> Middle of the base. At nine. Just stand. I do it on MTR platforms every day.

</details>

### Day 2 · Ask at Knows

At Knows the Dev makes a request once, without chasing it.

> Could you stand still in the centre of the base at nine? Just eight seconds.

<details><summary>Earlier dialogue</summary>

> At nine, would you stand in the middle? I want to see the build from where you are.

</details>

### Build after sleeping too much

The wake-up task becomes a confession about the Dev’s own morning.

> New TODO: get up. That one's on my list too.

<details><summary>Earlier dialogue</summary>

> New TODO: get up. It slept all day. I'd like to do that one day. Just once.

</details>

### Build after an ignored task

Earlier stages blame the bot. From Suspicion the Dev starts questioning the quality of the instructions.

> Retraining. Apparently my TODOs are optional.

> Maybe I just write bad TODOs.

<details><summary>Earlier dialogue</summary>

> Retraining. The bot ignores its TODOs, so tonight it learns to listen.

> Retraining. Or maybe I just write bad TODOs. My feedback form says I'm "unclear".

</details>

## The maze is a workday

These changes connect existing maze encounters to the Dev’s life outside the game. The doors expose the need for control. The corridor exposes routine. The unfinished wall exposes procrastination.

The button and Prompt Mark have their own section. The Zone F desk and its lemon tea were already in the game. I left their dialogue alone.

### Zone A · Take the right door

After the right door seals, this is one of the ordinary responses. The Dev can edit the evidence to make the prediction true.

> There. Right door sealed. Now the footage agrees with the script.

<details><summary>Earlier dialogue</summary>

> And behind the bot, the other door quietly… was never there. Patched live. Nobody saw that.

</details>

### Zone C · Complete the third lap

The joke and the admission about the commute are alternate takes. A player can hear the joke without ever hearing the admission.

> Third lap. You're gaining on yourself.

> It's a loop. Office, MTR, desk, bed. I built it from memory.

<details><summary>Earlier dialogue</summary>

> Third lap. OK. Confession. I built this on a Tuesday and never noticed it was a loop. Office, MTR, desk, bed, office. I think I'd stopped noticing loops.

> Fine. It's a loop. I'll put it in the patch notes. Funny. I go round one every day and nobody patches that.

</details>

### Zone C · Return in another pass

A previous third lap gives the Dev a reason to remember the loop.

> Three laps last time. I know the feeling.

<details><summary>Earlier dialogue</summary>

> Last time the bot walked this loop three times. So did I, this week. Office, MTR, desk, bed.

</details>

### Zone D · Land on the wall

The revised lines acknowledge the shortcut the landing actually opens.

> That wall was temporary. So's the shortcut it just opened.

> A shortcut! I think I've just finished that wall by accident.

<details><summary>Earlier dialogue</summary>

> And the bot found itself on a wall that wasn't finished. Because it isn't. Please don't stand on unfinished things.

> How. That wall is a placeholder. It's held up by a TODO and good intentions.

</details>

### Zone D · Read the note

An optional interaction. One early take compares the life of a TODO to the Dev’s jobs.

> TODO. Art. Since March. I've had shorter jobs.

<details><summary>Earlier dialogue</summary>

> Do not read the note. The note is not part of the story. "TODO: art." Since March. There's a lot of TODO in my life, honestly. This one's just the only one you can stand on.

</details>

### Zone D · Read it at Knows

At Knows the Dev admits how long the note has been sitting there.

> TODO: art. I should add a date. Maybe a year.

<details><summary>Earlier dialogue</summary>

> TODO: art. Yeah. I have a list like that for everything. Laundry. Mum. This.

</details>

### Zone D · Return in another pass

An earlier landing makes the same unfinished work into a recurring joke.

> Same wall. Same TODO.

<details><summary>Earlier dialogue</summary>

> Last time the bot found this too. And I still didn't finish it. Some TODOs just… stay.

</details>

## What changed in the voice

I kept George, the existing English ElevenLabs voice. The last pass generated 83 MP3 clips from 3,968 characters. A single sentence with a name can use multiple clips. The two knocks are generated by the game’s audio engine.

The five lines below kept their wording and received pronunciation fixes. Use the earlier take to compare them. Across the current script, 15 templates use one of the corrected forms. The captions still show the original spelling.

### MAZE!! · First return · Voice only

The game title is spoken as “Maze!”

> New install. Why was MAZE!! running? I haven't opened that in years.

### MAZE!! · Repeat return · Voice only

The shorter version uses the same reading.

> Played MAZE!! again?

### TODO · The unfinished exit · Voice only

The Dev says “to-do”. This late confession was already written.

> I never built the exit. Did you know that? It's still a TODO.

### TODO · A familiar job · Voice only

The same pronunciation applies to the repeat joke.

> I write a TODO. It does something else. It's basically my day job.

### TODO · The board · Voice only

The correction also applies to reminders.

> Bot. The task. It's on the board. The board with the TODO on it.

### TODOs · Plural · Example

The plural becomes “to-dos”. This example also has new writing.

> A journal? Mine's mostly TODOs. First one says ‘Buy a journal’.

### MTR · The commute · Example

The railway is read as three letters, “M T R”. This line is also in Zone C.

> It's a loop. Office, MTR, desk, bed. I built it from memory.

## Existing night-seven choices

These six conversations are on the Everyone route. The player chooses one response at each exchange.

### Can I tell you why I make games?

| Player | Dev |
| --- | --- |
| Tell me. | When I was fifteen I made a maze with three steps. My mum played it. She said 'that's it?' I've been making it longer ever since. |
| Why? | When I was fifteen I made a maze with three steps. My mum played it. She said 'that's it?' I've been making it longer ever since. |
| You don't have to. | I want to. Nobody asks. |

### I have a job. A real one. Spreadsheets.

| Player | Dev |
| --- | --- |
| Do you like it? | It pays for the computer. |
| Quit. | Ha. Then who pays for the computer. |
| Spreadsheets are a maze too. | …OK, that's good. I'm stealing that. |

### I cut nine of them before you got here. They were too many. I couldn't finish them all.

| Player | Dev |
| --- | --- |
| They waited for you. | I know. Every night, at the door. |
| You could've told me. | I didn't know you were someone to tell. |
| Juno was still waiting. | 'Wait for me, I'm coming.' That was her only line. I never wrote the second one. |

### I never built the exit. Did you know that? It's still a TODO.

| Player | Dev |
| --- | --- |
| Why not? | Because when it's done, it's done. Then you all just… leave. |
| Build it now. | Tomorrow. With a big door. |
| We don't need one. | …Maybe you don't. |

### What are you? You don't have to answer.

| Player | Dev |
| --- | --- |
| I don't know. | Me neither, about me. |
| A test. | You're the only test that ever passed. |
| Someone you made. | Then I made one good thing. |

### It's almost five. Hotfix time. I'm not going to fix anything.

| Player | Dev |
| --- | --- |
| Good. | Good. |
| Sleep. | After. I want to see this. |
| Thank you. | No. Thank you. |

## Where to look in the project

**Dialogue and encounter pools**

- [src/story/script/s19live.ts](../src/story/script/s19live.ts)
- [src/story/script/s20.ts](../src/story/script/s20.ts)

**Selection, memory and timing**

- [src/story/liveLines.ts](../src/story/liveLines.ts)
- [src/game/liveNarrator.ts](../src/game/liveNarrator.ts)
- [src/game/devVoice.ts](../src/game/devVoice.ts)
- [src/story/liveIds.ts](../src/story/liveIds.ts)
- [src/game/Game.ts](../src/game/Game.ts)

**Days and nights**

- [src/story/promptWatch.ts](../src/story/promptWatch.ts)
- [src/story/nightLife.ts](../src/story/nightLife.ts)
- [src/story/beats/setPieces.ts](../src/story/beats/setPieces.ts)

**Voice and sound**

- [src/story/voicePlan.ts](../src/story/voicePlan.ts)
- [src/audio/audio.ts](../src/audio/audio.ts)
- [scripts/devVoiceLines.ts](../scripts/devVoiceLines.ts)
- [scripts/dev-voice.mjs](../scripts/dev-voice.mjs)
- [public/voice/dev/manifest.json](../public/voice/dev/manifest.json)

**Journal and translations**

- [src/story/devLines.ts](../src/story/devLines.ts)
- [src/story/script/oldDevLines.ts](../src/story/script/oldDevLines.ts)
- [src/i18n/catalog/](../src/i18n/catalog/)

**Existing story context**

- [src/story/script/s7.ts](../src/story/script/s7.ts)
- [src/story/script/s7night.ts](../src/story/script/s7night.ts)
- [src/story/script/s10.ts](../src/story/script/s10.ts)
- [src/story/script/s11.ts](../src/story/script/s11.ts)
- [src/story/script/s14.ts](../src/story/script/s14.ts)
- [src/story/humanity.ts](../src/story/humanity.ts)

**Play checks**

- [scripts/smoke.mjs](../scripts/smoke.mjs)
- [tests/game/devVoice.test.ts](../tests/game/devVoice.test.ts)
- [tests/game/liveNarrator.test.ts](../tests/game/liveNarrator.test.ts)
- [tests/story/liveLines.test.ts](../tests/story/liveLines.test.ts)
- [tests/story/setPiecesBeat.test.ts](../tests/story/setPiecesBeat.test.ts)
- [tests/story/devLines.test.ts](../tests/story/devLines.test.ts)
- [tests/story/voicePlan.test.ts](../tests/story/voicePlan.test.ts)
- [tests/audio/audio.test.ts](../tests/audio/audio.test.ts)

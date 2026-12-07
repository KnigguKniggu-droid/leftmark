---
status: approved
---

# Design brief: Leftmark

Working name: Leftmark. For a person with mild to moderate left-sided spatial neglect after a stroke, at home, who has been taught the lighthouse strategy (turn the head fully to the left). A carer sets it up. Without the Lens, someone else has to say "look left" (an assumption). The Lens adds a reminder that comes only when the head has not turned to the mark within the wait that the carer chose.

## The one spatial moment
The wearer stands still about 1 m from a shelf, looking for a belonging. Their head stays on the right part of the shelf; the belonging sits at the left end. After 10 s without a head turn to the left edge, a soft chime sounds from the left, a small bead of light leaves the centre of their view and slides left, and a thin mark at the left end of the shelf glows. They turn their head, see the mark and the belonging next to it, and everything fades.

Second moment, same mechanism: seated at a table, the mark stands at the left edge of the place setting (not the plate rim).

## Why it belongs on glasses
- Uses: shares your view (the rule that starts the cue needs only head position and direction); draws in the world (the mark stands on the real left edge of the task); leaves your body free (both hands stay free to reach and eat).
- Why it's better than the phone or laptop version: the glasses know where the head points, so a cue can start in the centre of the wearer's view and lead to the real left edge of the task.

## Product or overlay
- Type: overlay: it responds to the wearer's head direction in a real room.
- What the real version would sense: head pose and position only. It does not recognise the plate, the shelf, a person or the eyes. The carer says where the left edge is by placing the mark.
- Stand-in for the preview: the preview room stands in for the home (its shelf and table). If a place setting or a belonging is needed on screen, it is a simple, clearly named stand-in object in the scene.

## Where things live
- Where the user is looking during the main task: the centre and right part of the shelf (standing, 1.0 to 1.5 m away), or the plate (seated, about 1.1 m from mark B, measured along the floor, in the preview pose: 78 cm above the table top; the distance in a real home is UNKNOWN).
- Geometry rule: every mark sits at least 20 degrees to the left of where the wearer looks during the task, so it starts outside the view. Passes: the left end of an 80 cm shelf from 1 m (about 21 degrees); the left edge of a place setting (21 to 27 degrees). Fails, do not use: a plate rim, a page margin, a doorway.
- Mark (anchor): a thin bar of light: a near-white core 1.75 cm wide inside a cyan shell 3.25 cm wide. On the shelf: about 30 cm tall, upright, standing on the shelf's left end, 1.0 to 1.5 m from the wearer, a little below eye level. At the table: about 24 cm long (markBLengthCm 24), upright (markBUpright), left of the place setting (32 cm from the mat), about 1.1 m from the seated wearer in the preview pose, measured along the floor. Idle, hover and held brightness: core 0.6 / 0.8 / 1.0; shell 0.5 / 0.75 / 1.0 (hoverIntensity 0.75). Hover and held never light the glow layers.
- Bead: one small dot, 3.5 cm (about 2 degrees), that starts at the centre of the view about 1 m ahead and travels in a straight line toward the mark for 0.8 s, ending 12 degrees off axis (beadEndAngleDeg 12) (inside the edge of the view), repeating every 2 s while the cue is active. It is the only thing ever drawn in front of the face, and only during a cue.
- Guiding light (added Dec 7): during a cue, two soft cyan strips of light on the real surface, at the height of the mark's base. They start 6 degrees left of the gaze, up to 18 cm on each side of the line from there to the mark, and meet at the foot of the mark; at most 80 cm long, each a soft strip about 5 cm across with a bright core of about 2 cm, at 85 percent of the bead's brightness, with a faint glow (15 percent of the strips) between them. They show, in the room, where to turn and look. They are a cue; they do not give back sight or attention. Most things on the table are framed, not covered; the effect on search has not been tested. World-locked; not drawn in front of the face, not on the floor. An earlier version, a filled sheet of light, covered what lay in it.
- Chime: a short, soft sound that the Lens pans itself from the head-relative direction of the mark (equal-power law; two copies, left-only and right-only). Lens Studio's own spatial audio measured left = right in the preview (`devpost/test-results/audio/chime-left-right.txt`); the Lens pan measured 18.4 dB louder in the near ear at 67 degrees. Not measured on glasses.
- No panels, cards, counters, sliders or floor content during normal use. A small ring of light at the foot of the mark shows only during a cue (option `keepRing`, off: also for up to 3 s after a cued look). The hand pointer shows only during setup or while it is on a mark. The only UI is the carer's setup (four buttons, or three buttons and one hint line at the first run), shown only while a mark is being set up. A fifth button, Show me, was added on Dec 7; in the preview a start card offers it too.

## Hands and input
- Normal use: no hands at all.
- Setup (carer): pinch and drag a mark to move it; it stays upright where it is dropped. While setup is closed, a pinch on a mark counts only after it has moved the mark 3 cm or lasted 0.5 s; a shorter one puts the mark back and does not open setup or stop a cue.
- "Add mark" button: spawns a new mark 85 cm in front of the wearer, which the carer then drags. At most 4 marks exist (the two default marks count); then the button is greyed out. If a mark already stands at that spot (within 12 cm), the new one goes 14 cm to the wearer's left. A drag does not move a mark in depth (enableStretchZ is off). A mark that is dropped or added settles onto the surface under it (a World Query hit test straight down; in Lens Studio only, a fallback list of the preview room's two measured tops: sideboard y -96.0, coffee table y -144.4).
- "Wait 10 s" button: each pinch picks the next wait: 5, 10, 15, 20, 30, 45, 60 s, then 5 s again. One wait for the wearer, not one per mark. A new wait starts the count and the fading again. While a test setting is on, the button reads "TEST" and the test value. Off in first-run setup until a mark exists.
- "Remove" button (added Dec 6): takes away the mark being set up. The panel stays in place and Remove turns grey until another mark is touched or added. With no mark left, first-run setup opens. Off in first-run setup. It is the last button, away from "Done".
- Memory (added Dec 6): on a start as on glasses the Lens keeps the wait and the marks for the next start. Marks are saved 1 s after setup ends. At the next start it looks for them for 30 s and shows nothing; if none is found, first-run setup opens, and it closes by itself after 20 s without a touch. On glasses this uses spatial anchors (written from the API reference, not run on glasses). In Lens Studio a stand-in keeps the places, only with `simulateDevice` on; the normal preview start keeps nothing.
- "Done" button: ends setup. Setup also ends by itself 20 s after the last touch. The buttons appear next to a mark only while it is being set up. The setup text is size 62 on the buttons and in the hint; icons are 2 cm; the buttons are 16 x 5.5 cm, 7.5 cm from centre to centre (five buttons: 35.5 cm high), with a slate fill. The panel turns to face the head (yaw and pitch). It sits 14k cm to the right of the mark (to the left when the mark is more than 3 degrees right of the view centre, so the whole panel stays in view), 4k cm toward the wearer and 24.5 cm up, so that the lowest button clears the table from up to about 1.6 m, and its size scales with k, where k = clamp(head-to-mark distance, 40 to 200 cm) / 100 (reference distance 100 cm).
- Two default marks exist at first run (shelf left end, table left edge; mark B upright, 24 cm), standing on the measured tops (sideboard y -96.0, coffee table y -144.4), so the first run in the Lens Studio preview needs no setup. On a device the Lens starts with no marks and opens a first-run setup panel 70 cm ahead with one hint line; setup stays open until a mark exists, and the panel comes back in front of the wearer after 1 s out of view or out of reach (LEAF scenario c10, run in the preview; not run on glasses).
- Targets are big and highlight when aimed at.
- Voice: none. Only standard pinch and drag; no custom gestures.

## When things show
- All is well: no cue shows. The mark is always drawn, but while the wearer faces the task it is outside the view.
- Look rule: the head "reaches" a mark (called a look in this brief) when the 3D angle between head direction and the mark is 10 degrees or less for 0.25 s (it releases at 12 degrees). Head direction only: an eyes-only glance does not count, and the Lens cannot tell whether the eyes or the attention arrived.
- Timer N = 10 s at the start (placeholder). The carer can set 5 to 60 s; the Wait button shows the value. It runs only while all are true: the nearest mark is within 1.5 m; the wearer has been still for 1 s (moving slower than 30 cm/s); the head points inside the task zone (from 5 degrees left of the mark to 75 degrees right of it, within 35 degrees up or down; a level gaze from standing height is about 29 to 32 degrees above the marks). Outside the zone the timer pauses; after 10 s outside it starts again from zero. Walking more than 1.5 m away resets it. One mark is armed: the nearest one. Another mark takes over only when it is more than 10 cm nearer, or when the armed mark is removed or more than 1.5 m away.
- Cue (timer reaches N): chime from the mark, bead from view centre toward the mark, mark glows with one ripple. A second ripple plays once per cue when the mark first comes within the smaller of 20 degrees (arrivalRippleDeg) and its start angle minus 5 degrees of the look direction, so the ripple is seen on arrival. With each ripple the mark itself swells once, up to 1.5 times as thick, and eases back. The chime repeats every 3 s, at most 3 times; then the Lens goes quiet and N starts again.
- Not during a look on its way (added Dec 6): when the timer reaches N while the head already turns to the mark (about 8 degrees per second or faster), the cue is held back, for at most 1 s. If the head arrives, it is the wearer's own look. Placeholder numbers.
- Guiding light: at the cue start 23 World Query rays measure the surface beside the gaze (0.4 s depth warm-up, given up at 0.7 s). Near an edge or a wall a strip is straight and starts 3 cm inside; with 21 cm of room or more it bows out. Then they run to the mark in 0.8 s, stay in place while the head turns, and fade as a whole with the cue (0.15 s). Not shown when the surface is less than 25 cm below the eyes or the mark is more than 55 degrees left of the gaze. Placeholder numbers.
- Clear: when the head reaches the mark (0.25 s look hold plus 0.15 s fade), bead, chime, guiding light and glow are gone within 0.5 s (measured 0.425 s and 0.444 s) and N restarts. With the option `keepRing` only the ring stays: it goes after 3 s, or when the head has been more than 20 degrees from the mark for 0.3 s. It gives time to look; it does not show what the eyes did. These numbers are placeholders.
- Fading (lowest priority; cut first if time is short): after 3 looks in a row without a cue, N doubles (10, 20, 40 s cap; from another chosen wait the cap is four times that wait, never above 60 s). A look counts here only after the head rested on the mark for 0.5 s: a sweep past it restarts the timer but earns no longer wait (added Dec 6). The first look after setup does not count. After a cue was needed, N halves (not below the chosen wait). Only the chosen wait is remembered, so the fading starts again at each start of the Lens. Placeholder numbers.
- If something needs attention out of view: the chime from the mark's side plus the travelling bead; the bead is the visible partner of the chime for viewers with sound off.
- Look: one accent colour, a cool cyan, bright enough for an additive display. No amber, no red. The bead uses the accent without its red part (0, 0.9, 1.0), so it stays cyan over a white plate.

## Done criteria
Each one can be checked in Lens Studio's preview.
1. All is well: face the shelf centre and turn the head to the mark at least once every 10 s for 30 s. Nothing appears and no sound plays.
2. Cue: face the shelf centre and stay still. 10 s (plus or minus 0.5 s) after the last look at the mark, the chime plays from the left, the bead leaves the view centre toward the mark, the guiding light runs over the surface to the mark, and the mark glows.
3. Clear: turn the head to within 10 degrees of the mark. Bead, chime, guiding light and glow are gone within 0.5 s and the count restarts.
4. Silent on purpose: turn more than 75 degrees right of the mark, or walk more than 1.5 m away, or keep moving. No cue for 30 s. On return the count starts fresh.
5. Placing (priority, most likely to fail): drag a mark to a new spot with one pinch-and-drag; it stays upright there, and the cue then leads to the new spot. "Add mark" makes a second mark; only the nearest one is armed.
6. (Optional) Fading: after 3 looks in a row without a cue, the next cue comes after 20 s, not 10 s.
7. The carer sets the wait (added Dec 6, after the build): in setup, each pinch on the Wait button shows the next wait. After "Done" the cue comes after the chosen wait (plus or minus 0.5 s).
8. Remove (added Dec 6, after the build): in setup, a pinch on Remove takes away the mark being set up and no other mark. With no mark left, first-run setup opens.

## Out of scope
- Detecting or diagnosing neglect; seeing the plate, the shelf, people or the eyes; knowing what was missed.
- Eye tracking (an eyes-only glance does not count).
- Proof on glasses that marks come back after a restart (the preview has no spatial anchors; the code is written but not run).
- Any card, score, counter or floor content, and any panel outside the carer's setup.
- Recording or identifying anyone. Head pose and position only.

## Risks and open questions
- Placing by drag: PASSED with LEAF's simulated hand (pinch-drag and buttons). Mouse placing in Interactive Preview is not proven by a test; far-field pinch at 1.2 m not tested.
- The preview camera's horizontal field of view measured about 37 degrees (panel capture only); the nominal 32 x 37 was too narrow. The 20-degree rule holds: mark A is about 40 degrees off the task; mark B (upright, centre 12 cm above the table) is about 25 degrees off the gaze from the seated pose (24, -66, -190) facing the place setting, outside the 18.5-degree half-view (a preview capture shows it out of view). Over 405 seated head positions (40 cm each way, 20 cm up and down) mark B is inside the half-view at 2 % and at 20 degrees or more at 87 %; the shelf mark is never inside it (`tests/LeftmarkAngleSweep.test.mjs`).
- The chime's side in a recording: measured (see Chime). The built-in spatial path carried no side in the preview.
- LEAF cannot turn the head: the Lens publishes a labelled test-hook object, always present for LEAF; its pose override and shortened test N are off by default.
- N, the 10-degree look rule, the task zone and the wait changes are placeholders. No published value was found for a head-turn reminder in daily tasks (found on Dec 7: a VR eye-movement training prompts after 10 s without a look at a target; Belger et al. 2025).
- Fit: mild to moderate, viewer-centred neglect of near space, in a person taught the lighthouse strategy. It cannot help neglect of the body's own left side, object-centred neglect, or severe neglect with unawareness.
- Limits to state on the page and in the film: built from the published lighthouse and anchoring strategies; not tested with patients; claims no benefit; not a medical device; a Cochrane review rates neglect-rehabilitation evidence as very low certainty; reads head direction only; the code that brings marks back after a restart has not run on glasses; the room is a stand-in for a home. Do not say it treats, reduces or diagnoses neglect, or prevents falls.
- Feel unproven: comfort over time, whether cues lose effect when repeated.

## Build notes for CLAD
- Build for SPECS so it runs and can be demonstrated in Lens Studio's preview. No SPECS device is available.
- Use Spectacles Interaction Kit (SIK) and UI Kit for all interactions, so they work with the mouse in Interactive Preview and with LEAF.
- In this Lens Studio 5.25 project these packages are named `InteractionKit` and `UIKit` (already installed). Do not install the legacy `SpectaclesInteractionKit` or `SpectaclesUIKit` beside them.
- Build any stand-in exactly as described above, and keep it obvious in the scene.
- Use real-world scale in centimeters. Keep content inside the user's view during the main task.
- The display is additive: black renders as transparent. Don't rely on black or very dark content to be seen; keep text light and readable from where the user stands.
- Get the basic flow working first, then add detail. Build order if time runs short: timer and cue with the two default marks; then the silent rules; then clear-on-look; then drag placing; then fading; then look polish.
- Test hooks: a read-only state readout for tests (armed mark, seconds since last look, cue active, current N) and a clearly labelled test setting that shortens N. Never shorten N silently in the demo.
- Write LEAF scenarios for each done criterion, run them in preview, and report which pass. Say which criteria have no test.
- Don't record, identify, or follow people.

## After the build: judge it
This part is for you, after CLAD finishes.

1. **Does it work?** Ask your agent which LEAF tests passed and which done criteria have no test.
2. **Walk around it.** Open the preview in Interactive Preview. Hold the right mouse button, then use WASD to move, Q and E to go down and up, and drag to look around. Clicking acts as a pinch. Stand where a user would and look at the task.
3. **Ask the three questions.**
   - Does it use what I'm looking at?
   - Does it put something in my space, where it belongs?
   - Does it free my hands or let me keep my eyes up?
   - Would it be just as good on a phone? If so, what would make it need the glasses?
4. **Check comfort.**
   - Everything I need is in view while I do the task. Nothing sits at the edges, behind me, or stuck to my face.
   - Every control is within reach of someone standing there.
   - Text reads easily from where I stand. No dark UI disappearing.
   - Things show when needed and get out of the way.
5. **Label what you know.** Write "logic proven" next to anything the tests and preview show working, and "feel unproven" next to anything only real glasses could tell you (comfort over time, real hand tracking, real recognition).
6. **Fix with design notes, not code.** Tell your agent what to change in design terms, for example: "Move the step card 15 cm lower and next to the pan. Make the Next button twice as big. Re-run the tests." If a fix takes under a minute, like nudging a panel, do it yourself in the scene.
7. **Submit.** Record a video under 3 minutes of your Lens in the preview, public on YouTube. Make your repo public with your Lens Studio project and this `devpost/` folder. Details are on the hackathon site: https://learn-specs.devpost.com/resources

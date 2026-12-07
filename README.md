# Leftmark

**A look-left reminder for SPECS.** For a person with left-sided spatial neglect after a stroke: a thin mark of light stands on the left edge of the task, and the glasses stay silent until the wearer has gone too long without turning their head to it.

Film (under 3 minutes): link follows.
Design brief (written before the build, updated to match it): [`devpost/design-brief.md`](devpost/design-brief.md)

## The moment it is for
Someone stands at a sideboard and looks for their mug. Their head stays on the right half. The mug is at the left end. After 10 seconds without a head turn to the left edge, a soft chime sounds on the left, a small bead of light slides from the centre of their view toward the left, and the mark at the left end glows. They turn their head, find the mark and the mug beside it, and everything fades.

## What it does
- **Nothing, most of the time.** While the wearer looks left on their own, nothing is drawn and no sound plays.
- **One rule.** Has the head pointed within 10 degrees of the mark in the last N seconds? The count runs only while the wearer is within 1.5 m of the mark, standing or sitting still, and facing the task. Looking away from the task pauses the count; after 10 s away it starts again from zero. Leaving the 1.5 m range sets it to zero at once.
- **One cue.** A chime panned to the mark's side, a bead that leads from the view centre toward the mark, and a glow on the mark. The chime plays at most three times (at 0, 3 and 6 s), then the Lens goes quiet.
- **Clears by itself.** When the head reaches the mark, bead, chime and glow are gone within half a second (LEAF runs in the preview: 0.398 to 0.444 s in sixteen runs).
- **Silent on purpose.** Turn far right to talk to someone (more than 75 degrees right of the mark), leave the task, or keep moving: no cue.
- **Set up by a carer.** Pinch and drag a mark to the left edge of a task. "Add mark" makes another one (four at most). "Wait 10 s" sets how long the glasses wait before a cue: each pinch picks the next of 5, 10, 15, 20, 30, 45 and 60 s, then 5 s again. It is one wait for the wearer, not one per mark. "Done" ends setup; it also ends by itself after 20 s without a touch. A short accidental pinch on a mark (under half a second and under 3 cm) does nothing. Two marks are placed by default in the preview room, so the first run there needs no setup. In a real home a carer places them; with no marks yet, the first-run panel shows one hint line, and the Wait button appears after the first mark.
- **Backs off.** After three looks in a row that needed no cue, the wait doubles (10, 20, 40 s; from another chosen wait up to four times that wait, never above 60 s); the first look after setup is the carer's and does not count. Refresh the preview to start again at 10 s. After a cue was needed, it halves, but never below the wait the carer chose.

## Why glasses
The only input the cue needs is where the head points, and the glasses already know it. The mark stands on the real left edge of the task. The cue starts in the centre of the view and leads to that edge. Both hands stay free to reach and eat.

## Where the idea comes from
Leftmark borrows the idea of two published rehabilitation practices. It is not a therapy.
- **The lighthouse strategy**: patients are cued to imagine being a lighthouse and to turn the head left and right during tasks (a visual imagery cue). Niemeier, Cifu and Kishore, *Topics in Stroke Rehabilitation* 2001;8(2):10-18 (ten treated patients against wait-list controls; PubMed 14523742).
- **Anchoring**: a bright line or tape at the left edge of the task, which the person finds first (described in therapy guides).
- Spatial neglect follows roughly 3 in 10 strokes on one side of the brain: 38% after right-brain damage, 18% after left-brain damage (systematic review of 41 studies and 6,324 patients: Esposito, Shekhtman and Chen 2021, PubMed 33246185).

## Limits (read this)
- One mark is armed: the nearest one. Another mark takes over only when it is more than 10 cm nearer, or when the armed mark is removed or more than 1.5 m away.
- Below 30 frames per second the stillness check is less strict (frame rate not measured on glasses).
- Built from published practice. **Not tested with patients. It claims no benefit.** A Cochrane review found that no rehabilitation approach for neglect is supported or refuted by current trial evidence, and rates that evidence as very low certainty (PMC8247630).
- Not a medical device. It does not detect, diagnose, treat or reduce neglect, and it does not prevent falls.
- It reads head position and head direction only. It has no eye tracking: a glance with the eyes alone does not count. A look means that the head pointed at the mark for a quarter of a second; it does not show that the person noticed anything there. It recognises no object and no person and records nothing. It does not check the head-tracking state.
- N (10 s at the start, 5 to 60 s by the carer), the 10 degree look rule, the task zone and the wait changes (doubling up to 60 s, halving) are placeholders. The 35 degree up-down limit of the zone depends on eye height; only one standing and one seated height were run in the preview. No published value was found for them.
- Designed for: mild to moderate neglect of near space, in a person who was taught the head-turn strategy. Not designed for neglect of the body's own left side or for severe neglect with no awareness of the problem.
- Everything was built and shown in Lens Studio's preview. No SPECS device was used. The preview room stands in for a home; a mug (on the sideboard) and a place setting (on the coffee table) are added stand-in objects. Marks and the chosen wait last one session: on glasses the carer sets them again at every start.
- The chime's side is a stereo gain computed by the Lens. It was measured in a recording of the preview. How it sounds on the glasses' own speakers is not known. The bead and the glow carry the cue if the chime is not heard.
- Frame rate was not measured, in the preview or on glasses. Below 10 frames per second the wait runs slower than a clock.
- The display adds light. On a white cloth or a bright wall the mark, the bead and the setup text are weak; on a darker surface they are clearer (calculated from preview frames, not tested on glasses).
- Surface settling (a dropped or added mark settles onto the surface under it) was run in the Lens Studio preview only. On glasses, a low drop can settle on the floor: the world hit test cannot tell the floor from a table. "Add mark" from the start pose cannot settle: its base is too far above the sideboard top and outside its edge. Show "Add mark" from the shelf pose.

## Run it
1. Lens Studio **5.25.1** or later. **Clone or unzip into a short folder such as `C:\leftmark`, or run `git config --global core.longpaths true` before cloning.** The LEAF plugin under `Plugins/` has paths up to 147 characters, and a deep folder fails on Windows with "Filename too long".
2. Open `specs-r2.esproj`. Preview panel: Interactive Preview, device SPECS, environment **Sunlit Room**. Turn the preview's sound on and wear headphones: the chime's side is part of the cue.
3. Controls: hold the right mouse button, then WASD to move and Q and E to go down and up; drag with it held to look around. A left click is a pinch. (Keys without the right button did not move the preview in our check on Dec 6.)
4. Sideboard moment: walk forward about 100 cm (to about z -90), turn around to face the sideboard, and look down at the laptop (from standing height a level gaze may not start the wait). Stay still. The mark is at the left end, out of view. To show "Add mark", press it from this pose, not from the start pose. By the rule engine this pose gives the cue at 10.0 s from z -60 to z -120. In film take 1 the cue came 11.4 s after the walk stopped (the Lens first waits for the head to be still).
5. Coffee-table moment: move the camera to about x 24, y -66, z -190 (seated on the sofa, facing -z, about 78 cm above the table top) and face the place setting. Hold Q to go down. The mark stands to the left of the setting. With the preview camera set to this pose the cue came after 9.995 s (Dec 6, real clock, no test setting).
6. Tests of the rules, no Lens Studio needed: `npm test` (run here on Node 24.19; the loader uses Node's `module.stripTypeScriptTypes`; nothing to install). 161 tests, 158 pass, 3 skipped on purpose (about 20 s).
7. After a LEAF run, refresh the preview before you try the Lens by hand.

## Done criteria and results
Each criterion comes from the brief. The column "How it was driven" says what moved the wearer in the test: a real simulated hand, or a labelled test hook.

| # | Criterion | Result | How it was driven | Evidence |
|---|---|---|---|---|
| 1 | All is well: regular looks give no cue | PASS. 4 looks in 9.5 s, no cue, chime, bead or glow | LEAF, head-pose override, **test N = 3 s** | `devpost/test-results/leaf/regression-after-fix3.txt`; newer run in Sunlit Room: `leaf/regression-dec6-sunlit-room.txt` |
| 2 | Cue N s after the last look: chime, bead, glow | PASS. Cue at 2.99 s (test N 3 s); chimes at 0, 3, 6 s, then quiet. **At the demo N = 10 s: cue 9.98 s and 9.97 s after arming** | LEAF with pose override; the 10 s figures from the preview log with a still camera | same file; `devpost/test-results/preview-cue-timing.txt` |
| 3 | Clear within 0.5 s of the head reaching the mark | PASS. **0.425 s** | LEAF, head-pose override, test N = 3 s | `regression-after-fix3.txt`; Dec 6 runs: 0.444, 0.415, 0.426, 0.423, 0.407, 0.401, 0.400, 0.403, 0.399 and 0.398 s; evening builds 0.421, 0.419, 0.421, 0.430 and 0.423 s (`regression-dec6-sunlit-room.txt`) |
| 4 | Silent on purpose: turned right, walked away, moving | PASS. No cue for 11 s, 9.5 s and 11 s; the count starts fresh on return | LEAF, head-pose override, test N = 3 s ("walked away" is a pose jump). The brief's full 30 s at N = 10 s runs in the Node tests only | `regression-after-fix3.txt` |
| 5 | Placing: drag a mark, it stays upright, the cue leads to the new spot, Add mark, one armed mark | PASS. Mark dragged 37.6 cm; Done 3.3 s later; cue on the moved mark; a look at the OLD spot did not clear it, a look at the new spot cleared it in 0.27 s | **LEAF's simulated hand: real pinch-drag and pinches on the buttons**; test N = 3 s, head-pose override for the looks | `regression-after-fix3.txt`, `leaf/c5-placing.txt`; Dec 6 run: 30.80 cm, Done 3.29 s, new spot cleared in 0.25 s (`regression-dec6-sunlit-room.txt`) |
| 6 | Fading: after 3 unprompted looks the wait doubles | PASS. 10 -> 20 s (run at test N: 3 -> 6 s; no cue at 3.5 s, next cue at 6.00 s) | LEAF, head-pose override | `regression-after-fix3.txt` |
| 7 | The carer sets the wait: each pinch on the Wait button picks the next one, and the cue then comes after that wait | PASS. Six pinches (15, 20, 30, 45, 60, 5 s), then a cue at 5.02 s for a 5 s wait (5.01 s in the run before) | **LEAF's simulated hand** on the buttons; **test setting off, real clock**; head-pose override to face the task | `leaf/regression-dec6-sunlit-room.txt`, Steps 14 and 15 |
| extra | Device start (not a brief criterion): with no marks, setup opens in front of the wearer and stays open until a mark exists | PASS | LEAF with test hooks, in the preview; not run on glasses | `leaf/regression-dec6-sunlit-room.txt`, Steps 11 to 15 |

- Node tests: 161 in 12 files: 158 pass, 0 fail, 3 skipped on purpose (`devpost/test-results/node-cue-logic.txt`; the three skipped ones record two known limits, frame rates below 30 per second and the 10 to 12 degree look band). They cover the rule engine with a simulated clock (including 200 random 3-minute sessions that keep every invariant), the chime pan law, the surface settling and the bead's trail. The random-session test allows the clear 0.6 s (0.5 s plus one long frame); its worst case was 0.571 s.
- LEAF cannot turn the wearer's head or shorten a wait. The Lens therefore publishes labelled test hooks (`global.leftmark`: head-pose override, test N). No test setting is on by default; the log prints `TEST SETTING ACTIVE` when the shortened wait is on. The film takes use neither: real 10 s wait, real preview camera (`devpost/test-results/film-takes-log.txt`).
- **Not covered by a LEAF scenario, shown in the film takes:** turns and walks of the real preview camera, the coffee-table mark from the seated pose, placing with the mouse, the chime's side and the direction of the bead. An agent drove these takes with scripted key and mouse input. Not done: a walk through the preview by a person, and the full 30 s of silence in the preview (film take 1 holds 13.9 s turned right; the film shows 5 s of it and says so). The surface settling was run in the preview only.

### The chime's side, measured
A sound cue cannot be seen in a screen recording, so it was recorded and measured (`devpost/test-results/audio/chime-left-right.txt`).
- Lens Studio's built-in spatial audio gave identical left and right channels in the preview (0.0 dB difference for a source 67 degrees to either side, with a listener authored in the scene; the same for a source 83 degrees to the side with a listener made by script).
- The Lens therefore pans the chime itself from the head-relative direction (equal-power law, unit-tested). Measured: a mark 67 degrees to one side is **18.4 dB louder in that ear**, a point straight ahead is centred, and the two channels start with no measurable offset.
- Not measured on glasses.

## How it was built
1. **Plan.** The hackathon's `plan-lens` skill produced `devpost/design-brief.md` before any build. The brief does the geometry first: a mark must sit at least 20 degrees left of where the wearer looks during the task, so it starts outside the view; a plate rim or a page margin fails that rule and is not used.
2. **Build.** Claude Code with Snap's CLAD plugin and the Lens Studio MCP built the scene and scripts in Lens Studio 5.25.1. Decisions are logged in [`devpost/build-log.md`](devpost/build-log.md).
3. **Rule engine.** All timing and gating rules live in one file with no Lens Studio types (`Assets/Scripts/LeftmarkCueLogic.ts`), so they run under plain Node with a simulated clock. The side of the mark is derived from the head's own right vector, not from an assumed handedness.
4. **Check.** Node tests, LEAF scenarios, an independent code review (`devpost/test-results/code-review.md`, 7 findings: 6 fixed, 1 kept on purpose because LEAF drives the Lens through the test hooks), a measured recording of the chime, and a pointer check in the live preview by an agent. Fixes that checking forced: the clear took 0.510 s against a 0.5 s limit, so the look dwell and fade were shortened (now 0.425 s); the chime had no side in a recording, so the Lens now pans it; a level gaze from standing height fell outside the "at the task" zone and paused the timer, so the zone's up-down limit went from 25 to 35 degrees; after a drag to the right the setup panel left the view, so it now opens on the other side of the mark; three setups in a row doubled the wait, so the first look after setup no longer counts.

## Structure
- `Assets/Scripts/` : `LeftmarkCueLogic.ts` (rules), `LeftmarkGeometry.ts` (math), `LeftmarkMain.ts` (per-frame wiring), `LeftmarkMarkController.ts` (marks, drag, glow), `LeftmarkCueView.ts` (bead), `LeftmarkAudioController.ts` (chime), `LeftmarkStereoPan.ts` (pan law), `LeftmarkSetupUI.ts` (Add mark, Done, Wait), `LeftmarkGrabGuard.ts` (accidental pinches), `LeftmarkPointerGuard.ts` (no pointer disc outside setup), `LeftmarkHeadSource.ts` (head pose), `LeftmarkSceneContracts.ts` (calibrated poses, shared constants), `LeftmarkMarkSettler.ts` + `LeftmarkSurfaceProbe.ts` + `LeftmarkSurfaceSnap.ts` (a dropped or added mark settles onto the surface under it), `LeftmarkTestHooks.ts` (labelled test hooks).
- `Assets/Tests/Leaf/` : one LEAF scenario per done criterion. `tests/` : Node tests of the rule engine, the pan law, the surface settling, the accidental pinches, the pointer and the bead trail (12 files, 161 tests). `devpost/` : brief, build log, test results, screenshots.

## Credits and disclosures
- Started from Snap's **SPECS Base Template 5.25.0**, with Snap's `InteractionKit`, `UIKit`, `Motion` and `Icons` packages. These existed before the hackathon period and are unmodified. Added during the build: the LEAF test package (`Packages/Leaf.lspkg` 4.0.1, with its Bitmoji 3D dependency) and the LEAF plugin under `Plugins/`.
- Planned with the Devpost Learn skill `plan-lens`. Built by an AI coding agent (Claude Code) with Snap's **CLAD** plugin and the **Lens Studio MCP**. A second agent session did research, code review, and the audio measurement; its recorder (`devpost/test-results/audio/LoopbackRecorder.cs`) and analysis script were written for this project. The idea was chosen by comparing several candidates against published rehabilitation practice with AI assistance; it does not come from clinical or personal experience.
- Sounds: synthesized with CLAD's sound tool (`CueChime` and its left and right copies, `MarkPlaced`, `ButtonClick`); no samples. Stand-in objects: simple shapes made for this project: the mug (`StandIn_Belonging`) and the place setting (`StandIn_PlaceSetting`) come from `tools/make_stand_ins.py`. Icons: Material icons imported with CLAD's icon tool. The room in the film and its furniture, with the laptop and the items on the coffee table other than the place setting, are Lens Studio's own preview environment "Sunlit Room"; they are not part of this repo.
- No one was recorded or identified.

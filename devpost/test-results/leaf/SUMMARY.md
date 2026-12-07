# LEAF results: Leftmark (Lens Studio preview)

Latest full run: 2026-12-07, 09:55 to 09:59 CST, with the two lines fitted to the surface: all nine scenarios (c1 to c8 and c10) PASSED, clear 0.420 s (`fitted-lines-dec7.txt`; the first c1 call timed out on the caller side, the rerun passed).

Run 9, 2026-12-07, 08:31 to 08:35 CST, with the earlier filled light: all nine scenarios (c1 to c8 and c10) PASSED, clear 0.424 s (`regression-dec6-sunlit-room.txt`, section "Step 16", run 9; run 8, 08:18 to 08:22, an earlier version of the light: all PASSED, clear 0.424 s). Run 7, 07:45 to 07:48 CST, one rule update per frame: all nine scenarios (c1 to c8 and c10) PASSED, clear 0.423 s (`regression-dec6-sunlit-room.txt`, section "Step 16", run 7). Run 6, 00:44 to 00:47: all PASSED, clear 0.404 s. Run 5, 00:17 to 00:25, the build of the film takes: all PASSED, clear 0.412 s. Run 4, 00:00 to 00:03: all PASSED, clear 0.408 s. Run 3, 23:47 to 23:50: all PASSED, clear 0.409 s. In run 2 (23:27 to 23:30) c6 failed once: the PC stalled and the scenario's own 1 s limit was too short; it is 3 s now.

Run of 2026-12-06, 19:08 to 19:11 CST, evening build: c1 to c7 and c10 all PASSED, clear 0.423 s (`regression-dec6-sunlit-room.txt`, section "Step 15"). The run before it, 18:43 to 18:48: all PASSED, clear 0.419 to 0.421 s ("Step 14").
- One failure before it, 18:17: c3-clear checked for the bead 0.858 s after the cue start, after its 0.8 s pulse (the PC was at 96 percent CPU; the check is meant to run at 0.6 s). The scenario now waits until bead and glow are on together. The 0.5 s limit is unchanged.
- One c7 call timed out on the caller side before the scenario started; the rerun passed.
- Every scenario now ends with the test setting off, no pose override and the engine at its start state.

Run before that: 2026-12-06, 15:42 to 15:45 CST: c1 to c6 and c10 all PASSED, clear 0.398 s (`regression-dec6-sunlit-room.txt`, section "Step 13"; one c6 call timed out before the scenario started, the rerun passed). One c10 call at 14:54 gave no result: LEAF started it during a preview reset. The second run passed.

The table below describes the run of 2026-12-06, 08:57 to 09:00 CST. Lens Studio 5.25.1, Leaf 4.0.1, panel "Preview 1", SPECS 27, Interactive scene **Sunlit Room**.
Build: commit b0532e8 (Dec 6 wave: panned chime, grounded marks, surface settling, mark touch feedback, arrival ripple, upright 24 cm table mark, setup panel scaling).
Raw log lines: `regression-dec6-sunlit-room.txt`, section "Step 4". Earlier sections in that file hold steps 1 to 3 of the same morning.

- Each scenario ran through MCP `run_leaf_scenario`. LEAF resets the Lens before each run.
- "Result" is the scenario-manager line `DefaultLeafScenarioManager ... PASSED: <id>`.
- **TEST SETTING:** criteria 1, 2, 3, 4, 6 and the cue step of criterion 5 run with N = 3 s (`setTestSetting(true, 3)`). The demo value is 10 s.
- The exact 10 s timing was measured separately, with the real preview camera and no test setting: `../preview-cue-timing-dec6.txt` (cue at +10.001 s, chimes at +0 / +3.0 / +6.0 s, quiet end at +9.0 s).
- Node unit and stress tests: `../node-cue-logic.txt` (203 tests in 15 files: 202 pass, 0 fail, 1 skipped on purpose).

| Criterion | Scenario file | Result (Dec 6) | Time | How it was driven |
|---|---|---|---|---|
| 5. Placing (priority) | `Assets/Tests/Leaf/LeftmarkC5PlacingScenario.ts` | PASSED | 18.63 s | **Real hand input.** LEAF's simulated right hand pinch-dragged `Mark_A` and `Mark_M3` and pinched the UIKit `DoneButton` and `AddMarkButton`. The pose override only aimed the head. |
| 1. All is well | `LeftmarkC1AllWellScenario.ts` | PASSED | 9.83 s | Pose override. 3 x N with looks: no cue, chime, bead or glow. |
| 2. Cue | `LeftmarkC2CueScenario.ts` | PASSED | 12.32 s | Pose override. Cue at N; chimes at 0, 3, 6 s; quiet end at 9 s. |
| 3. Clear | `LeftmarkC3ClearScenario.ts` | PASSED | 5.37 s | Pose override. **Cleared 0.426 s** after the head turned to the mark (brief: under 0.5 s, no tolerance). Earlier runs: 0.425 s (Dec 5) and 0.444 s (Dec 6). |
| 4. Silent on purpose | `LeftmarkC4SilentScenario.ts` | PASSED | 38.72 s | Pose override. Turned right, walked away, small sway: no cue, chime or bead. |
| 6. Fading (optional) | `LeftmarkC6FadingScenario.ts` | PASSED | 11.14 s | Pose override. After 3 unprompted looks the wait doubles. |
| 7. The carer sets the wait (added Dec 6, evening) | `LeftmarkC7WaitScenario.ts` | PASSED (18:43 to 18:48 run) | 24.92 s | **Real hand input.** LEAF's simulated right hand drags `Mark_A`, pinches `WaitButton` six times and `DoneButton`. First a short pinch on `Mark_A`: setup stays closed and the mark goes back. Test setting OFF, real clock: cue at 5.01 s for a 5 s wait. |
| 8. Remove (added Dec 6, late evening) | `LeftmarkC8RemoveScenario.ts` | PASSED (23:47 to 23:50 run) | 15.56 s | **Real hand input.** LEAF's simulated right hand drags a mark and pinches `RemoveButton`, `DoneButton` and `AddMarkButton`. Both marks removed, first-run setup opens, a new mark is added. |
| Device start (added later, not a brief criterion) | `LeftmarkC10DeviceStartScenario.ts` | PASSED (15:13 run) | 17.99 s | Test hooks remove the marks and open first-run setup. Checks the hint, the panel place, and that setup stays open until a mark exists. Not run on glasses. |

## Criterion 5 sub-results (Dec 6 run)
- 5a: the hand drag moved mark A 44.55 cm, with `enableStretchZ` now off. A stayed upright where it was dropped 1 s later.
- 5c: the cue fired on the moved A; a look at the NEW spot cleared it in 0.26 s.
- Add mark: M3 was created 85 cm in front and **settled 45.0 cm down onto the sideboard** (fallback list of measured tops; Lens Studio only).
- A drop onto an object on the sideboard was refused by the surface check: `SurfaceProbe: hit refused (not a top): hit (-14.9, -91.8, 6.4) normal (-0.45, 0.65, 0.61) base y -96.0` (49 degrees of tilt). The mark stayed where it was dropped, as designed.

## History
- 2026-12-05, scene "Evening Outdoor", before fix cycle 3: all six passed, but criterion 3 measured **0.510 s** (over the brief's 0.5 s). Fix cycle 3 shortened hold + fade to 0.25 + 0.15 s. Kept as `c3-clear-before-fix3.txt`; after the fix: `regression-after-fix3.txt`.

## Not proven by LEAF
- The chime heard from the left: the audio listener is the real preview camera, not the pose override. Measured separately with the real camera: 18.4 dB louder in the near ear at 67 degrees (`../audio/`). Not measured on glasses.
- The bead's travel direction (the bead is head-locked to the real camera). Shown by screenshot `devpost/screenshots/v5-01-shelf-cue-bead.png` with the real camera at the shelf pose.
- Real head turns and real 30 s durations (criteria 1 and 4 ran 3 x N). "Walked away" was a pose jump.
- The table moment: no scenario drives mark B. Live check with the preview camera (Step 11): cue on mark B after 9.995 s, cleared by turning to it. Older note, before the mark moved: Screenshot `devpost/screenshots/v5-02-table-markB-upright.png` shows the upright 24 cm mark B on the coffee table from the seated pose; that pose logged `looked:B` at once (B is in view there).
- Surface settling by the device's world hit test: in the preview the moves came from the fallback list. No run has yet moved a mark by a world hit.
- Placing with the mouse in Interactive Preview: a person must click through it.

Long run in the preview (no LEAF, no input), 2026-12-07, 01:02 to 04:11 CST, build a559721, wait 10 s: the head stayed on the task for 3 h 9 min. 597 cues and 1,791 chimes (three for each cue). Time from cue to cue: mean 19.03 s, shortest 19.00 s, longest 19.95 s (expected: 9 s of cue plus the 10 s wait). No script error in the log.

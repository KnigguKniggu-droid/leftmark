# LEAF results: Leftmark (Lens Studio preview)

Date: 2026-12-05. Lens Studio 5.25.1. Leaf 4.0.1. Panel "Preview 1", SPECS 27, Interactive scene "Evening Outdoor".
Written by the live-lens-tester agent; copied here by the build session from its report (the tester was not allowed to write report files).

- Each scenario ran alone through MCP `run_leaf_scenario`; LEAF resets the Lens before each run.
- "Result" is the scenario-manager line `DefaultLeafScenarioManager ... PASSED: <id>`, quoted in each output file.
- **TEST SETTING:** criteria 1, 2, 3, 4, 6 and the cue step of criterion 5 ran with N = 3 s (`setTestSetting(true, 3)`). The demo value is 10 s.
- Real-time clock; the stepped clock was not used. Exact 10 s timing: `tests/LeftmarkCueLogic.test.mjs` (Node) and `devpost/test-results/preview-cue-timing.txt` (preview log).
- Build at test time: before fix cycle 3 (lookHoldS 0.3, clearFadeS 0.2).

| Criterion | Scenario file -> output | Result | How it was driven |
|---|---|---|---|
| 5. Placing (priority) | `Assets/Tests/Leaf/LeftmarkC5PlacingScenario.ts` -> `c5-placing.txt` | PASSED | **Real hand input.** LEAF's simulated right hand pinch-dragged the `Mark_A` and `Mark_M3` Interactables and pinched the UIKit `DoneButton` and `AddMarkButton`. LEAF put the hand directly at each target, so the far-field pinch at ~1.2 m was not tested. The pose override only aimed the head. `moveMark()` / `done()` were never called. |
| 1. All is well | `LeftmarkC1AllWellScenario.ts` -> `c1-all-well.txt` | PASSED | Pose override. 9.5 s (3 x N), 4 looks: no cue, chime, bead or glow on any frame. Fading raised N 3 -> 6 s after the third look. |
| 2. Cue | `LeftmarkC2CueScenario.ts` -> `c2-cue.txt` | PASSED | Pose override. Cue at 2.99 s (N = 3 s). First chime for A, bead visible within 0.3 s, `Mark_A/Glow1` on. Chimes at 0, 3, 6 s; quiet end at 9 s. |
| 3. Clear | `LeftmarkC3ClearScenario.ts` -> `c3-clear.txt` | PASSED at a 0.57 s threshold. **The brief's 0.5 s was not met: measured 0.510 s.** | Pose override. Cue, bead and glow gone 0.510 s after the head turned to the mark (per-frame sampling). Count restarted from 0. Fix cycle 3 shortens hold + fade to 0.25 + 0.15 s; to re-run. |
| 4. Silent on purpose | `LeftmarkC4SilentScenario.ts` -> `c4-silent.txt` | PASSED | Pose override. Turned right of the zone 11 s, >= 1.5 m away 9.5 s, 20 cm sway at 1 Hz 11 s: no cue, chime or bead. Count restarted on return. |
| 6. Fading (optional) | `LeftmarkC6FadingScenario.ts` -> `c6-fading.txt` | PASSED | Pose override. After 3 unprompted looks fadedN 10 -> 20 (effective 3 -> 6 s). No cue at 3.5 s; next cue at 5.99 s. |

## Criterion 5 sub-results (final run)
- 5a: the hand drag moved A 44.47 cm; `gateState` = `setup` during the drag; A upright after the drop and still in place 1 s later.
- 5b: Done ended setup 3.32 s after the drop (not the 10 s idle timeout).
- 5c: the cue fired on the moved A. A 0.6 s look at the OLD spot (18.5 degrees away) did not clear it; a look at the NEW spot cleared it in 0.31 s.
- 5d: a second drag re-entered setup; Add mark created M3 upright; M3 dragged 16.09 cm, stayed upright; Done ended setup.
- 5e: one mark armed at a time (nearest).

## Not proven by LEAF
- The chime heard from the left: the audio listener is the real preview camera, not the pose override.
- The bead's travel direction for the override pose (the bead is head-locked to the real camera). Proven separately by screenshot `devpost/screenshots/v1-05-shelf-cue-bead.png` with the real camera.
- Real head turns and real 30 s durations (criteria 1 and 4 ran 3 x N). "Walked away" was a pose jump.
- Mark B and the seated table pose.
- Placing with the mouse in Interactive Preview: a person must click through it.

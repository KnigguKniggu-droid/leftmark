# Code review: Leftmark scripts (static, against devpost/design-brief.md)

**Status (Dec 6):** this is the first review, of the Dec 5 build (24 tests at that time). Items 1, 2, 3, 5, 6 and 7 were fixed in fix cycle 3. Item 4 (test hooks) is kept on purpose. Reasons: `devpost/build-log.md`.

Scope: the ten scripts in Assets/Scripts. Accepted deviations in devpost/build-log.md are not repeated.
Test run: `node --test tests/LeftmarkCueLogic.test.mjs` gives 24 tests, 24 pass, 0 fail.
API names checked in Support/StudioLib.d.ts and the InteractionKit and UIKit package source: isManipulating, setNewInteractable, setCanTranslate, onManipulationStart/End, getInvertedWorldTransform, Transform.back, positionEffect, Button.onTriggerUp all exist.
No null-reference crash, NaN path or event leak was found. Zero vectors, coincident positions and dt = 0 are guarded (normalize, isFiniteVec, the yaw fallbacks). All handlers are added once and never need removing.

## Confirmed defects (most severe first)

### 1. Medium: Main's sub-stepping defeats the engine's dt clamp for real frames
- File: Assets/Scripts/LeftmarkMain.ts:181 and 189-197. The clamp is at LeftmarkCueLogic.ts:238-239.
- Defect: `dt = consumeDt(getDeltaTime())` is split into 1/30 s sub-steps (up to 20000). Each sub-step is below `maxDtS` (0.5), so the clamp never acts. This applies to real time too, not only the stepped test clock.
- Scenario: the preview stalls for 12 s (Lens Studio loses focus, a compile, a debugger pause) while the wearer is still facing the task. The next frame gets `getDeltaTime()` = 12 s. The engine then runs 360 sub-steps, cueStart fires, N halves/fading changes, and chimes and the quiet end can all be routed in one frame. The cue is not shown at its real time, and the timer was effectively shortened by a stall.
- Whether Lens Studio caps `getDeltaTime()` itself: UNKNOWN.
- Fix: clamp the real value before sub-stepping, for example `consumeDt(Math.min(getDeltaTime(), 0.1))`. A stepped dt stays unclamped.

### 2. Medium: criterion 3 (clear within 0.5 s) has zero margin
- Files: LeftmarkCueLogic.ts:325 (look hold 0.3 s, evaluated per frame); LeftmarkMain.ts:232-235 (fade 0.2 s). Defaults: lookHoldS 0.3 plus clearFadeS 0.2 = 0.5 s.
- Defect: the clear starts only after 0.3 s inside the 10 degree cone. Fades then run 0.2 s. Frame quantisation adds up to one frame at each end.
- Scenario: the head enters the cone at t = 0. Latch happens on the first frame with hold at least 0.3 s, which is t = 0.30 to 0.32 s. The fade ends at 0.50 to 0.55 s. A tester who times from "within 10 degrees" sees a clear that fails the 0.5 s limit by one or two frames.
- Fix: start the visual and sound fade when the cone is entered, or set the defaults to lookHoldS 0.25 and clearFadeS 0.15. The Inspector hint on clearFadeS already says the sum must stay at or below 0.5.

### 3. Low: the ripple outlasts the clear
- File: LeftmarkMarkController.ts:177-181, 177 and 405-413. `setCueGlow(id, false, ...)` (line 169) does not cancel `rippleT`. The ripple runs 0.8 s from cue start with gain 0.6 * (1 - p).
- Scenario: the cue starts while the head is already entering the cone. This is allowed, because the timer runs until the look latches, which takes 0.3 s. The look latches at about t0 + 0.3 s and the glow fades in 0.2 s, but the Glow2 ripple stays visible until t0 + 0.8 s. A cyan ring is still drawn up to 0.3 s after the cue "cleared", so it is more than 0.5 s after cone entry.
- Fix: in `setCueGlow` with `on == false`, set `m.rippleT = -1`, or scale the ripple by `glowLevel`.

### 4. Low: test hooks are exposed by default
- File: LeftmarkTestHooks.ts:49 (`publishGlobal: boolean = true`) and 59-76.
- Defect: `global.leftmark` (setPoseOverride, setSteppedClock, addMark, moveMark, done, resetEngine) is created on every run, so these hooks are on by default. The N-shortening setting is correctly off (testSettingEnabled = false), but the pose override and the stepped clock are reachable without any labelled switch.
- Scenario: a build uploaded as-is exposes pose and clock control. Nothing in the Lens calls it, but this breaks "test hooks must be off by default".
- Fix: default `publishGlobal` to false and let the LEAF scenarios switch it on.

### 5. Low: a mark cannot be removed and Add mark has no limit
- File: LeftmarkMarkController.ts:138-160 and 216-284 (no remove path); LeftmarkMain.ts:273-284.
- Defect: every Add mark creates a mark (4 mesh layers and 4 cloned materials) and it lives for the session.
- Scenario A: an accidental pinch on Add mark leaves a stray mark 85 cm ahead. It is dragged nowhere, becomes the nearest mark whenever the wearer is near it, and gives cues pointing at nothing.
- Scenario B: pressing Add mark repeatedly without moving puts several marks at the same coordinates. Their colliders overlap, so a drag picks an arbitrary one.
- Fix: cap the count (for example 6) and make Add mark reuse or move an unmoved spare, or add a remove path. This is not in the brief, so it is a product choice.

### 6. Low: an Inspector value can shorten N silently
- File: LeftmarkMain.ts:51 (slider 5 to 60) and 93 (`nCapSeconds` 40) against LeftmarkCueLogic.ts:424.
- Defect: `next = Math.min(nCapSeconds, fadedN * 2)`. With baseNSeconds above 40 (for example 50), "doubling" gives 40, which is shorter than the current 50, and the engine accepts it (`next !== this.fadedN`).
- Scenario: base N 50, three unprompted looks, N silently becomes 40. This breaks "nothing may shorten a timer silently".
- Fix: pass `nCapSeconds: Math.max(this.nCapSeconds, this.baseNSeconds)` from Main, or cap the slider at 40.

### 7. Low: `engine.reset()` through the hook leaves a cue's visuals lit
- File: LeftmarkCueLogic.ts:191-214 and LeftmarkMain.ts:168.
- Defect: `reset()` sets `cueActive = false` without emitting `cueEnd`, so Main's `cueOn`, the mark glow, the bead and the chime keep running.
- Scenario: LEAF calls `leftmark.resetEngine()` during a cue. The state readout says cueActive false, but the glow stays on and the bead may be mid-travel. The test result and the screen disagree.
- Fix: in the `resetEngine` action, route a `cueEnd` (reason "reset") if the engine reports `cueActive`, or have `reset()` return the events.

## Not confirmed (do not treat as defects)
- Device versus preview: default marks come from hard-coded preview-room world coordinates (LeftmarkMarkController.ts:77-79, SceneContracts.ts:43-46). The Specs world origin and start pose are UNKNOWN, so on a device the defaults may land at meaningless spots. The carer drags them, so this affects the first-run claim only.
- LeftmarkAudioController.ts:14-16: `requireAsset` at module top level. LeftmarkSetupUI.ts:158 says icons must not load at module level. The preview log shows audio working, so the module-level load is accepted there; device behaviour UNKNOWN.
- Armed-mark thrash: two marks at almost equal horizontal distance have no hysteresis (LeftmarkCueLogic.ts:287). Each flip resets the timer and ends any cue. The default layout is far from this (105 cm against 205 cm), so it is PLAUSIBLE only for user-placed marks.
- A drag that never reports `onManipulationEnd` would keep `paused` true (LeftmarkMain.ts:187). I found no path in the InteractionKit source that skips the end event, so this is UNKNOWN.
- Criterion 1: sounds and the setup panel appear outside a cue only in setup (grab, drop, Add mark, Done). That is by the brief. The idle mark is drawn at brightness 0.45 to 0.6 whenever it is in view, which the brief's "the mark stands at the edge" allows.

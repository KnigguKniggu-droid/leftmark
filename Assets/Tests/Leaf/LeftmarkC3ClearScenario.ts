// Criterion 3 - clear. Head pose override, TEST N = 3 s.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK, V3,
  log, api, state, dump, nowS, fail, check, freshStart, waitFor, watch, markById, lookAt, sleep, nextFrame, markChildEnabled, teardown
} from "./LeftmarkLeafHelpers"
import {TOL_S, markA, faceTaskRunning, glanceAtA, markIsLeftOfShelfPose, silentCase} from "./LeftmarkPoseCommon"

@component
export class LeftmarkC3ClearScenario extends Scenario {
  async run(): Promise<void> {
    log("C3 START clear (driven by: head pose override; TEST N = " + TEST_N_S + " s)")
    await freshStart()
    await faceTaskRunning()
    await waitFor((s) => s.cueActive === true, TEST_N_S + 3, "cue start")
    await waitFor((s) => s.litSideCm > 10, 1.5, "lines of light on the surface")
    // The bead shows for 0.8 s of every 2 s: turn the head while it is on, also on a slow PC.
    await waitFor((s) => s.beadVisible === true && markChildEnabled("A", "Glow1"), 2.5, "bead and glow on together")
    check(state().beadVisible && markChildEnabled("A", "Glow1") && state().litSideCm > 10, "C3 cue fully on (bead, glow, lit side " + state().litSideCm.toFixed(0) + " cm) before the head turn")
    const t0 = nowS()
    lookAt(SHELF_HEAD, markA())
    await waitFor((s) => s.cueActive === false && s.beadVisible === false && s.litSideCm === 0 && !markChildEnabled("A", "Glow1") && !markChildEnabled("A", "Glow2"),
      2, "cue, bead, glow and lit side all gone")
    const clearS = nowS() - t0
    log("C3 all cue output gone " + clearS.toFixed(3) + " s after the head turned to the mark (frame-sampled)")
    check(clearS <= 0.5, "C3 cleared within 0.5 s (brief, no tolerance): " + clearS.toFixed(3) + " s")
    check(state().secondsSinceLastLook === 0, "C3 count reset to 0 while looking at the mark")
    lookAt(SHELF_HEAD, SHELF_TASK)
    await waitFor((s) => s.gateState === "running", 2, "timer running again at the task")
    const since0 = state().secondsSinceLastLook
    await sleep(1000)
    const since1 = state().secondsSinceLastLook
    check(since0 < 0.3 && since1 > 0.7 && since1 < 1.5 && !state().cueActive,
      "C3 count restarted from 0 (" + since0.toFixed(2) + " s -> " + since1.toFixed(2) + " s after 1 s)")
    teardown()
    log("C3 PASS")
  }
}


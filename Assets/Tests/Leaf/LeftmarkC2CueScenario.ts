// Criterion 2 - cue. Head pose override, TEST N = 3 s.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK, V3,
  log, api, state, dump, nowS, fail, check, freshStart, waitFor, watch, markById, lookAt, sleep, nextFrame, markChildEnabled, teardown
} from "./LeftmarkLeafHelpers"
import {TOL_S, markA, faceTaskRunning, glanceAtA, markIsLeftOfShelfPose, silentCase} from "./LeftmarkPoseCommon"

@component
export class LeftmarkC2CueScenario extends Scenario {
  async run(): Promise<void> {
    log("C2 START cue (driven by: head pose override; TEST N = " + TEST_N_S + " s)")
    await freshStart()
    const left = markIsLeftOfShelfPose()
    check(left < 0, "C2 mark A lies on the wearer's left for the shelf pose (lateral " + left.toFixed(1) + " cm)")
    const tRun = await faceTaskRunning()
    const chimes0 = state().totalChimes
    let lastSince = 0
    await waitFor((s) => {
      if (!s.cueActive) lastSince = s.secondsSinceLastLook
      return s.cueActive === true
    }, TEST_N_S + 3, "cue start")
    const elapsed = nowS() - tRun
    const s = state()
    log("C2 cue after " + elapsed.toFixed(3) + " s wall clock from timer start; engine secondsSinceLastLook before cue " + lastSince.toFixed(3) + "; currentN " + s.currentN)
    check(Math.abs(elapsed - TEST_N_S) <= TOL_S, "C2 cue at " + elapsed.toFixed(2) + " s = test N " + TEST_N_S + " +/- " + TOL_S + " s")
    check(s.armedMarkId === "A" && s.totalChimes === chimes0 + 1, "C2 first chime played for mark A (totalChimes +1)")
    await waitFor((x) => x.beadVisible === true, 0.3, "bead visible")
    log("OK C2 bead visible within 0.3 s of cue start")
    await sleep(300)
    check(markChildEnabled("A", "Glow1"), "C2 mark A glow (Glow1) on")
    const tCue = nowS() - 0.3
    // The lines wait for the surface measurement (0.4 to 0.7 s).
    await waitFor((x) => x.litSideCm > 10, 1.2, "lines of light on the surface")
    log("OK C2 lines of light on the surface left of the gaze " + (nowS() - tCue).toFixed(2) + " s after the cue start")
    // Chime schedule: 3 chimes 3 s apart, then quiet.
    const chimeTimes: number[] = [0]
    let prev = state().totalChimes
    while (state().cueActive && nowS() - tCue < 12) {
      const c = state().totalChimes
      if (c !== prev) {
        chimeTimes.push(nowS() - tCue)
        prev = c
      }
      await nextFrame()
    }
    const sEnd = state()
    log("C2 chime times (s after cue start, frame-sampled): " + chimeTimes.map((t) => t.toFixed(2)).join(", ") + "; cue ended after " + (nowS() - tCue).toFixed(2) + " s")
    check(chimeTimes.length === 3 && !sEnd.cueActive, "C2 three chimes then quiet")
    await waitFor((x) => x.litSideCm === 0, 0.5, "lit side gone after the cue")
    log("C2 NOTE: chime is positioned at the mark centre and the listener is the real preview camera (LeftmarkAudioController); the bead is head-locked to the real camera. LEAF proves the cue fired for the left-side mark; it does not prove audible left placement or bead direction relative to the override pose.")
    teardown()
    log("C2 PASS")
  }
}


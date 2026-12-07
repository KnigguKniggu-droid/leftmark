// Criterion 1 - all is well. Head pose override, TEST N = 3 s.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK, V3,
  log, api, state, dump, nowS, fail, check, freshStart, waitFor, watch, markById, lookAt, sleep, nextFrame, markChildEnabled, teardown
} from "./LeftmarkLeafHelpers"
import {TOL_S, markA, faceTaskRunning, glanceAtA, markIsLeftOfShelfPose, silentCase} from "./LeftmarkPoseCommon"

@component
export class LeftmarkC1AllWellScenario extends Scenario {
  async run(): Promise<void> {
    log("C1 START all is well (driven by: head pose override; TEST N = " + TEST_N_S + " s)")
    await freshStart()
    await faceTaskRunning()
    const chimes0 = state().totalChimes
    const durS = 3 * TEST_N_S + 0.5 // brief: 30 s at N = 10 -> 3 N
    const t0 = nowS()
    let looks = 0
    let wasLooking = false
    let runningFrames = 0
    let maxSince = 0
    const nSeen: number[] = []
    let phaseStart = nowS()
    let atMark = false
    while (nowS() - t0 < durS) {
      // Pattern: task for (N - 1.2) s, then a glance until the look latches + 0.2 s.
      const s = state()
      if (!atMark && nowS() - phaseStart >= TEST_N_S - 1.2) {
        lookAt(SHELF_HEAD, markA())
        atMark = true
        phaseStart = nowS()
      } else if (atMark && s.lookingAtMark && nowS() - phaseStart >= 0.5) {
        lookAt(SHELF_HEAD, SHELF_TASK)
        atMark = false
        phaseStart = nowS()
      }
      if (s.lookingAtMark && !wasLooking) looks++
      wasLooking = s.lookingAtMark
      if (s.gateState === "running") runningFrames++
      if (s.secondsSinceLastLook > maxSince) maxSince = s.secondsSinceLastLook
      if (nSeen.indexOf(s.currentN) < 0) nSeen.push(s.currentN)
      if (s.cueActive) fail("cue became active at " + (nowS() - t0).toFixed(2) + " s")
      if (s.totalChimes !== chimes0) fail("a chime played at " + (nowS() - t0).toFixed(2) + " s")
      if (s.beadVisible) fail("bead visible at " + (nowS() - t0).toFixed(2) + " s")
      if (s.litSideCm > 0) fail("lit side visible at " + (nowS() - t0).toFixed(2) + " s")
      if (markChildEnabled("A", "Glow1") || markChildEnabled("A", "Glow2")) fail("mark A glow on at " + (nowS() - t0).toFixed(2) + " s")
      await nextFrame()
    }
    lookAt(SHELF_HEAD, SHELF_TASK)
    log("C1 looks=" + looks + " runningFrames=" + runningFrames + " maxSecondsSinceLastLook=" + maxSince.toFixed(2) + " currentN seen=" + JSON.stringify(nSeen))
    check(looks >= 3, "C1 at least 3 looks at mark A in " + durS + " s (" + looks + ")")
    check(runningFrames > 0 && maxSince > 1, "C1 timer really ran between looks (max seconds since look " + maxSince.toFixed(2) + ")")
    check(true, "C1 no cue, no chime, no bead, no glow for " + durS + " s (= 3 x test N)")
    teardown()
    log("C1 PASS")
  }
}


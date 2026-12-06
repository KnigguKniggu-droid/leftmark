// Criterion 6 - fading. Head pose override, TEST N = 3 s.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK, V3,
  log, api, state, dump, nowS, fail, check, freshStart, waitFor, watch, markById, lookAt, sleep, nextFrame, markChildEnabled
} from "./LeftmarkLeafHelpers"
import {TOL_S, markA, faceTaskRunning, glanceAtA, markIsLeftOfShelfPose, silentCase} from "./LeftmarkPoseCommon"

@component
export class LeftmarkC6FadingScenario extends Scenario {
  async run(): Promise<void> {
    log("C6 START fading (driven by: head pose override; TEST N = " + TEST_N_S + " s; effective N = testN x fadedN / 10)")
    await freshStart()
    await faceTaskRunning()
    const n0 = state().currentN
    for (let i = 0; i < 3; i++) {
      await sleep(1000)
      await glanceAtA(0.6)
      await waitFor((s) => s.lookingAtMark === false, 1, "look released")
      log("C6 look " + (i + 1) + " done: lookStreak=" + state().lookStreak + " currentN=" + state().currentN + " fadedN=" + state().fadedN)
    }
    const s = state()
    check(s.fadedN === 20 && Math.abs(s.currentN - 2 * n0) < 1e-6,
      "C6 after 3 unprompted looks N doubled: fadedN 10 -> 20 (test N " + n0 + " -> " + s.currentN + " s)")
    const tRun = await faceTaskRunning()
    await sleep((TEST_N_S + 0.5) * 1000)
    check(!state().cueActive, "C6 no cue at the old N (" + TEST_N_S + " s) + 0.5 s")
    await waitFor((x) => x.cueActive === true, 2 * TEST_N_S, "cue at doubled N")
    const el = nowS() - tRun
    check(Math.abs(el - 2 * TEST_N_S) <= TOL_S, "C6 next cue at " + el.toFixed(2) + " s = doubled test N " + 2 * TEST_N_S + " +/- " + TOL_S + " s (demo equivalent: 20 s)")
    dump("after C6 cue")
    api().clearPoseOverride()
    log("C6 PASS")
  }
}

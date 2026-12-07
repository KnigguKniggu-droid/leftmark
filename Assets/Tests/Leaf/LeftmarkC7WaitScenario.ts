// Criterion 7 - the carer sets the wait. LEAF right hand: real pinches on the setup buttons.
// The cue is timed on the real clock at the shortest wait (5 s) with the TEST SETTING OFF.
// The head pose override aims the head only.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {LeafHandInteractor} from "Leaf.lspkg/Interactors/interactor/LeafTwoHandInteractor"
import {SHELF_HEAD, SHELF_TASK, log, api, state, nowS, fail, check, freshStart, waitFor, lookAt, sleep, nextFrame} from "./LeftmarkLeafHelpers"
import {TOL_S} from "./LeftmarkPoseCommon"

const STEPS = [15, 20, 30, 45, 60, 5]

@component
export class LeftmarkC7WaitScenario extends Scenario {
  async run(): Promise<void> {
    log("C7 START wait (driven by: LEAF right-hand drag and pinches; head pose override)")
    await freshStart()
    api().setTestSetting(false)
    await nextFrame()
    check(state().testNActive === false && state().currentN === 10, "C7 test setting off, wait 10 s at start")
    lookAt(SHELF_HEAD, SHELF_TASK)
    await sleep(300)
    const hand = LeafHandInteractor.get("right")
    await hand.drag(findInteractableByName("Mark_A"), new vec3(0, 0, -0.2), 300)
    await sleep(100)
    check(state().setupActive === true && api().getSetupInfo().waitText === "Wait 10 s", "C7 setup open, button reads Wait 10 s")
    for (const n of STEPS) {
      const b = findInteractableByName("WaitButton", undefined, true)
      if (!b) fail("WaitButton interactable not found / not enabled while setup is active")
      await hand.trigger(b)
      await waitFor(() => api().getSetupInfo().baseN === n, 1, "wait " + n + " s after a pinch")
      check(api().getSetupInfo().waitText === "Wait " + n + " s" && state().setupActive === true, "C7 pinch: button reads Wait " + n + " s, setup still open")
    }
    const done = findInteractableByName("DoneButton", undefined, true)
    if (!done) fail("DoneButton interactable not found / not enabled while setup is active")
    await hand.trigger(done)
    await waitFor((s) => s.setupActive === false, 0.5, "setupActive false after Done")
    lookAt(SHELF_HEAD, SHELF_TASK)
    await waitFor((s) => s.armedMarkId === "A" && s.gateState === "running", 3, "armed A + timer running at shelf pose")
    const t0 = nowS() - state().secondsSinceLastLook
    await waitFor((s) => s.cueActive === true, 8, "cue at the chosen wait")
    const t = nowS() - t0
    check(state().testNActive === false && Math.abs(t - 5) <= TOL_S, "C7 real clock: cue at " + t.toFixed(2) + " s = chosen wait 5 +/- " + TOL_S + " s")
    api().clearPoseOverride()
    log("C7 PASS")
  }
}

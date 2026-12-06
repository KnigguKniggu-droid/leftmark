// Criterion 4 - silent on purpose. Head pose override, TEST N = 3 s.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK, V3,
  log, api, state, dump, nowS, fail, check, freshStart, waitFor, watch, markById, lookAt, sleep, nextFrame, markChildEnabled
} from "./LeftmarkLeafHelpers"
import {TOL_S, markA, faceTaskRunning, glanceAtA, markIsLeftOfShelfPose, silentCase} from "./LeftmarkPoseCommon"

@component
export class LeftmarkC4SilentScenario extends Scenario {
  async run(): Promise<void> {
    log("C4 START silent on purpose (driven by: head pose override; TEST N = " + TEST_N_S + " s; hold >= 3 x N and > pauseResetS 10 s where it applies)")
    // a) turned > 75 deg right of the mark: look along -X (wearer's right, facing +Z).
    await silentCase("turnedRight", 11, "turnedRight", () =>
      lookAt(SHELF_HEAD, {x: SHELF_HEAD.x - 200, y: SHELF_HEAD.y, z: SHELF_HEAD.z}))
    // b) walked > 1.5 m away (pose jump; outOfRange resets immediately).
    const far: V3 = {x: 400, y: -21, z: 300}
    await silentCase("walkedAway", 3 * TEST_N_S + 0.5, "outOfRange", () =>
      lookAt(far, {x: far.x, y: far.y - 40, z: far.z + 100}))
    // c) keeps moving: head sways 20 cm sideways at 1 Hz (peak 126 cm/s, below the 300 cm/s jump filter).
    await silentCase("moving", 11, "moving", (t: number) => {
      const p: V3 = {x: SHELF_HEAD.x + 20 * Math.sin(2 * Math.PI * t), y: SHELF_HEAD.y, z: SHELF_HEAD.z}
      lookAt(p, SHELF_TASK)
    })
    api().clearPoseOverride()
    log("C4 PASS")
  }
}


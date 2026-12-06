/**
 * c10-device-start - first-run setup when the Lens starts with no marks (a start on glasses).
 *
 * Testable design: MarkController.simulateDevice is an Inspector input read once in onAwake,
 * so a LEAF scenario cannot switch it. Instead LeftmarkMain adds three test hooks to
 * global.leftmark (owned by LeftmarkTestHooks): removeAllMarks(), openFirstRunSetup() and
 * getSetupInfo(). openFirstRunSetup() is the SAME Main path the device start takes on its
 * first frame; it is refused while a mark exists. The scenario starts from the Lens Studio
 * start (presets A and B, simulateDevice off), proves the gate, removes the marks, opens
 * first-run setup and drives it with the existing addMark() / done() hooks.
 * If simulateDevice is on in the scene, step 10a instead checks that first-run setup opened
 * by itself at start (the real device-start path).
 * The head pose override (level look along +Z at the shelf head) aims the panel placement.
 * LEAF resets the Lens before each run, so the removed preset marks do not leak into c1-c6.
 * No test N is needed: setup pauses the cue engine.
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {findSceneObjectByName} from "Leaf.lspkg/Utils/common/Utils"
import {
  SHELF_HEAD, V3,
  log, api, state, fail, check, waitReady, waitFor, watch, markById, lookAt, sleep, nextFrame
} from "./LeftmarkLeafHelpers"

const HINT = "Look at the left edge of the task, then Add mark."
/** Must match LeftmarkMain defaults firstRunDistanceCm / firstRunDropCm. */
const AHEAD_CM = 70
const DROP_CM = 9
const TOL_CM = 1.5
/** Longer than the 10 s setup idle timeout. */
const EMPTY_WAIT_S = 12

function info(): any {
  const a = api()
  if (!a || typeof a.getSetupInfo !== "function") fail("global.leftmark.getSetupInfo missing (LeftmarkMain first-run hooks)")
  return a.getSetupInfo()
}

function needHooks(): void {
  const a = api()
  for (const name of ["removeAllMarks", "openFirstRunSetup", "getSetupInfo", "addMark", "done"]) {
    if (!a || typeof a[name] !== "function") fail("global.leftmark." + name + " missing")
  }
}

function panelPos(): vec3 {
  const o = findSceneObjectByName("LeftmarkSetupUI")
  if (!o) fail("SceneObject LeftmarkSetupUI not found")
  return o.getTransform().getWorldPosition()
}

/** Angle (deg) between the panel's local +Z (its front) and the horizontal direction to the head. */
function panelFacingErrorDeg(head: V3): number {
  const o = findSceneObjectByName("LeftmarkSetupUI")
  if (!o) fail("SceneObject LeftmarkSetupUI not found")
  const t = o.getTransform()
  const front = t.getWorldRotation().multiplyVec3(new vec3(0, 0, 1))
  const p = t.getWorldPosition()
  const fx = front.x
  const fz = front.z
  const hx = head.x - p.x
  const hz = head.z - p.z
  const c = (fx * hx + fz * hz) / (Math.sqrt(fx * fx + fz * fz) * Math.sqrt(hx * hx + hz * hz))
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI
}

@component
export class LeftmarkC10DeviceStartScenario extends Scenario {
  async run(): Promise<void> {
    log("C10 START device start (driven by: first-run hooks removeAllMarks/openFirstRunSetup + addMark/done; head pose override)")
    await waitReady()
    needHooks()

    // ---- 10a: start state ----
    const s0 = state()
    const i0 = info()
    if (s0.marks.length === 0) {
      check(s0.setupActive === true && i0.hintVisible === true,
        "10a device start (simulateDevice on): no marks, first-run setup opened by itself with the hint")
    } else {
      check(!!markById(s0, "A") && !!markById(s0, "B"),
        "10a Lens Studio start (simulateDevice off): preset marks A and B exist")
      check(s0.setupActive === false && i0.hintVisible === false,
        "10a no first-run setup while marks exist (setupActive=" + s0.setupActive + ", hint=" + i0.hintVisible + ")")
      check(api().openFirstRunSetup() === false && state().setupActive === false,
        "10a openFirstRunSetup() refused while marks exist")
    }

    // ---- 10b: no marks -> first-run setup at the head ----
    const target: V3 = {x: SHELF_HEAD.x, y: SHELF_HEAD.y, z: SHELF_HEAD.z + 100} // level look along +Z
    lookAt(SHELF_HEAD, target)
    await nextFrame()
    const removed = api().removeAllMarks()
    await waitFor((s) => s.marks.length === 0, 1, "no marks after removeAllMarks")
    log("removeAllMarks removed " + removed)
    check(api().openFirstRunSetup() === true, "10b openFirstRunSetup() accepted with zero marks")
    await waitFor((s) => s.setupActive === true && s.gateState === "setup", 1, "setup open and engine paused after openFirstRunSetup")
    const s1 = state()
    const i1 = info()
    check(s1.setupActive === true && s1.gateState === "setup" && i1.visible === true,
      "10b setup open, cue engine paused (gateState=" + s1.gateState + ")")
    check(i1.firstRun === true && i1.hintVisible === true && i1.hintText === HINT,
      "10b first-run hint shown: \"" + i1.hintText + "\"")
    const add = findInteractableByName("AddMarkButton", undefined, true)
    check(!!add, "10b Add mark button active (enabled interactable)")
    const p = panelPos()
    const dx = p.x - SHELF_HEAD.x
    const dz = p.z - SHELF_HEAD.z
    const ahead = Math.sqrt(dx * dx + dz * dz)
    const drop = SHELF_HEAD.y - p.y
    log("panel centre " + JSON.stringify({x: p.x, y: p.y, z: p.z}) + " ahead " + ahead.toFixed(2) + " cm, drop " + drop.toFixed(2) + " cm")
    check(Math.abs(ahead - AHEAD_CM) <= TOL_CM && dz > 0,
      "10b panel " + ahead.toFixed(1) + " cm ahead of the head along the look (" + AHEAD_CM + " +- " + TOL_CM + ")")
    check(Math.abs(drop - DROP_CM) <= TOL_CM, "10b panel " + drop.toFixed(1) + " cm below eye level (" + DROP_CM + " +- " + TOL_CM + ")")
    const faceErr = panelFacingErrorDeg(SHELF_HEAD)
    check(faceErr < 5, "10b panel faces the wearer (front vs head direction " + faceErr.toFixed(1) + " deg)")

    // ---- 10c: the idle timeout does not close an empty setup ----
    await watch(EMPTY_WAIT_S, (s) => {
      if (!s.setupActive) return "setup closed"
      if (s.marks.length !== 0) return "a mark appeared"
      if (!info().hintVisible) return "hint hidden"
      return null
    }, "10c empty first-run setup stays open with the hint for " + EMPTY_WAIT_S + " s (idle timeout 10 s)")

    // ---- 10c: Done with zero marks keeps setup open (nothing to grab to reopen it) ----
    api().done()
    const iDone = info()
    check(iDone.visible === true && iDone.hintVisible === true && iDone.markCount === 0 && iDone.firstRun === true,
      "10c Done with zero marks keeps setup open with the hint (no empty Lens)")

    // ---- 10c: the only panel in the Lens is never left behind ----
    const away: V3 = {x: SHELF_HEAD.x + 100, y: SHELF_HEAD.y, z: SHELF_HEAD.z}
    const aside: V3 = {x: SHELF_HEAD.x + 100 * Math.sin(Math.PI / 9), y: SHELF_HEAD.y, z: SHELF_HEAD.z + 100 * Math.cos(Math.PI / 9)}
    const before = panelPos()
    lookAt(SHELF_HEAD, aside)
    await sleep(1500)
    check(panelPos().distance(before) < 0.1, "10c a 20 deg glance aside does not move the panel")
    lookAt(SHELF_HEAD, away)
    await sleep(1500)
    const back = panelPos()
    check(Math.abs(back.x - SHELF_HEAD.x - AHEAD_CM) <= TOL_CM && Math.abs(back.z - SHELF_HEAD.z) <= TOL_CM,
      "10c after a 90 deg turn the panel is in front again within 1.5 s (" + (back.x - SHELF_HEAD.x).toFixed(1) + " cm ahead)")
    check(panelFacingErrorDeg(SHELF_HEAD) < 5 && info().hintVisible === true, "10c it faces the wearer, hint still shown")
    lookAt(SHELF_HEAD, target)
    await sleep(1500)
    check(panelPos().distance(before) < TOL_CM, "10c turned back: the panel is in front again")

    // ---- 10d: first Add mark -> normal flow ----
    const id = api().addMark()
    if (!id) fail("addMark() returned no id")
    await waitFor((s) => s.marks.length === 1, 1, "one mark after Add mark")
    const s2 = state()
    const i2 = info()
    check(s2.marks[0].id === id && s2.marks[0].upright === true, "10d Add mark made one upright mark " + id)
    check(i2.hintVisible === false && i2.firstRun === false, "10d hint hidden once a mark exists")
    check(s2.setupActive === true && i2.visible === true, "10d setup still open after the first mark (Done / idle timeout flow)")
    await sleep(1000)
    const m = markById(state(), id)
    const q = panelPos()
    const off = Math.sqrt((q.x - m.x) * (q.x - m.x) + (q.z - m.z) * (q.z - m.z))
    check(off < 40, "10d panel follows the new mark (horizontal offset " + off.toFixed(1) + " cm < 40)")

    // ---- 10e: Done ----
    api().done()
    await waitFor((s) => s.setupActive === false, 0.5, "setupActive false after Done")
    check(info().visible === false && info().hintVisible === false, "10e Done closed setup; panel hidden")

    // ---- 10f: Done with no mark opens first-run setup when setup is closed ----
    api().removeAllMarks()
    await waitFor((s) => s.marks.length === 0, 1, "no marks after the second removeAllMarks")
    api().done()
    check(info().visible === true && info().hintVisible === true && info().firstRun === true,
      "10f Done with zero marks and setup closed opens first-run setup (no empty Lens)")
    api().clearPoseOverride()
    log("C10 PASS")
  }
}

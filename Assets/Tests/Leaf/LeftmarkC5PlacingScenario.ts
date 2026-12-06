/**
 * Criterion 5 - Placing. Driven by the LEAF simulated RIGHT HAND (real pinch-and-drag and
 * pinch triggers on the InteractionKit/UIKit interactables). The head pose override is
 * used only to aim the cue engine (head direction) and to choose which mark is nearest.
 * TEST SETTING: N = 3 s (not the demo value).
 */
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {LeafHandInteractor} from "Leaf.lspkg/Interactors/interactor/LeafTwoHandInteractor"
import {findSceneObjectByName} from "Leaf.lspkg/Utils/common/Utils"
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK, V3,
  log, api, state, dump, nowS, fail, check, freshStart, waitFor, markById, lookAt, dist, sleep, markChildEnabled
} from "./LeftmarkLeafHelpers"

function centre(m: any): V3 {
  return {x: m.x, y: m.y, z: m.z}
}

function horiz(a: V3, b: V3): number {
  const dx = a.x - b.x
  const dz = a.z - b.z
  return Math.sqrt(dx * dx + dz * dz)
}

function nearestId(s: any, head: V3): string {
  let best = ""
  let bd = 1e9
  for (const m of s.marks) {
    const d = horiz(head, centre(m))
    if (d < bd) {
      bd = d
      best = m.id
    }
  }
  return best
}

function sub3(a: V3, b: V3): V3 {
  return {x: a.x - b.x, y: a.y - b.y, z: a.z - b.z}
}

function angleDeg(a: V3, b: V3): number {
  const la = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)
  const lb = Math.sqrt(b.x * b.x + b.y * b.y + b.z * b.z)
  const c = (a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb)
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI
}

function rotationIsIdentity(name: string): boolean {
  const o = findSceneObjectByName(name)
  if (!o) return false
  const q = o.getTransform().getWorldRotation()
  // |w| close to 1 means no rotation.
  return Math.abs(Math.abs(q.w) - 1) < 1e-3
}

@component
export class LeftmarkC5PlacingScenario extends Scenario {
  async run(): Promise<void> {
    log("C5 START placing (driven by: LEAF right-hand pinch drag + pinch triggers)")
    await freshStart()
    lookAt(SHELF_HEAD, SHELF_TASK)
    await sleep(300)
    dump("before drag")

    const hand = LeafHandInteractor.get("right")

    // ---- 5a: drag mark A with a real pinch-and-drag ----
    const before = markById(state(), "A")
    if (!before) fail("mark A missing from readout")
    const markA = findInteractableByName("Mark_A")
    if (!markA) fail("Interactable on Mark_A not found")
    log("drag start: Mark_A centre " + JSON.stringify(before))
    let setupSeenDuringDrag = false
    const sub = markA.onDragUpdate.add(() => {
      const s = state()
      if (s && s.setupActive && s.gateState === "setup") setupSeenDuringDrag = true
    })
    await hand.drag(markA, new vec3(1.6, 0, -1.6), 500)
    sub()
    const tDrop = nowS()
    await sleep(100)
    const after = markById(state(), "A")
    const moved = dist(centre(before), centre(after))
    log("drag end: Mark_A centre " + JSON.stringify(after) + " moved " + moved.toFixed(2) + " cm")
    check(moved >= 2, "5a mark A moved by the hand drag (" + moved.toFixed(2) + " cm >= 2 cm)")
    check(setupSeenDuringDrag, "5a setup mode active and engine paused (gateState=setup) during the drag")
    check(after.upright === true && rotationIsIdentity("Mark_A"), "5a mark A upright after drop (world rotation identity)")
    await sleep(1000)
    const later = markById(state(), "A")
    check(dist(centre(after), centre(later)) < 0.01 && rotationIsIdentity("Mark_A"),
      "5a mark A stays where dropped and upright 1 s later")
    check(state().setupActive === true, "5a setup still active after drop (Add mark / Done shown)")

    // ---- 5b: Done (pinch trigger) ends setup ----
    const done = findInteractableByName("DoneButton", undefined, true)
    if (!done) fail("DoneButton interactable not found / not enabled while setup is active")
    await hand.trigger(done)
    const sinceDrop = nowS() - tDrop
    await waitFor((s) => s.setupActive === false, 0.5, "setupActive false after Done")
    check(sinceDrop < 10, "5b setup ended by Done at " + sinceDrop.toFixed(2) + " s after drop (< 10 s idle timeout)")
    check(state().gateState !== "setup", "5b engine no longer paused by setup (gateState=" + state().gateState + ")")

    // ---- 5c: cue then leads to the NEW spot (engine geometry uses the moved mark) ----
    lookAt(SHELF_HEAD, SHELF_TASK)
    const newA = centre(markById(state(), "A"))
    await waitFor((s) => s.armedMarkId === "A" && s.gateState === "running", 3, "armed A and timer running at shelf pose")
    check(Math.abs(state().currentN - TEST_N_S) < 1e-6, "5c currentN equals TEST N " + TEST_N_S + " s")
    const totalBefore = state().totalChimes
    const tCue = await waitFor((s) => s.cueActive === true, TEST_N_S + 2, "cue on moved mark A")
    const sc = state()
    check(sc.armedMarkId === "A" && sc.totalChimes > totalBefore, "5c cue fired on moved mark A after " + tCue.toFixed(2) + " s (chime count +" + (sc.totalChimes - totalBefore) + ")")
    await sleep(300)
    check(markChildEnabled("A", "Glow1"), "5c Mark_A glow layer on during cue")
    // Old spot vs new spot: only meaningful if the old centre is outside the 10 deg look cone of the new one.
    const oldA = centre(before)
    const sepDeg = angleDeg(sub3(oldA, SHELF_HEAD), sub3(newA, SHELF_HEAD))
    log("5c angle between old and new spot of A seen from the shelf head: " + sepDeg.toFixed(1) + " deg (look cone 10 deg)")
    if (sepDeg > 10.5) {
      lookAt(SHELF_HEAD, oldA)
      const t0 = nowS()
      while (nowS() - t0 < 0.6) {
        if (!state().cueActive) fail("cue cleared by a look at the OLD spot of A after " + (nowS() - t0).toFixed(2) + " s")
        await sleep(30)
      }
      check(true, "5c a 0.6 s look at the OLD spot did not clear the cue")
    } else {
      log("5c NOTE: old and new spots within the look cone; new vs old spot not distinguished in this run")
    }
    lookAt(SHELF_HEAD, newA)
    const tClr = await waitFor((s) => s.cueActive === false, 1.5, "cue cleared by look at the NEW spot of A")
    check(true, "5c look at the new spot of A cleared the cue after " + tClr.toFixed(2) + " s")

    // ---- 5d: Add mark (pinch trigger) makes a second movable mark ----
    lookAt(SHELF_HEAD, SHELF_TASK)
    await sleep(200)
    // Re-enter setup with a short real drag (setup UI exists only while setup is active).
    const markA2 = findInteractableByName("Mark_A")
    await hand.drag(markA2, new vec3(0, 0, -0.2), 300)
    await sleep(100)
    check(state().setupActive === true, "5d setup re-entered by a second hand drag")
    const countBefore = state().marks.length
    const add = findInteractableByName("AddMarkButton", undefined, true)
    if (!add) fail("AddMarkButton interactable not found / not enabled while setup is active")
    await hand.trigger(add)
    await waitFor((s) => s.marks.length === countBefore + 1, 1, "one more mark after Add mark")
    const s2 = state()
    const added = s2.marks[s2.marks.length - 1]
    check(added.upright === true, "5d Add mark made mark " + added.id + " (upright) at " + JSON.stringify(added))
    // Drag the NEW mark with the hand before Done.
    const addedI = findInteractableByName("Mark_" + added.id)
    if (!addedI) fail("Interactable on Mark_" + added.id + " not found")
    await hand.drag(addedI, new vec3(-0.6, 0, 0.6), 500)
    await sleep(100)
    const addedAfter = markById(state(), added.id)
    const movedNew = dist(centre(added), centre(addedAfter))
    log("5d drag of new mark: " + JSON.stringify(addedAfter) + " moved " + movedNew.toFixed(2) + " cm")
    check(movedNew >= 2 && rotationIsIdentity("Mark_" + added.id), "5d new mark " + added.id + " moved by hand drag (" + movedNew.toFixed(2) + " cm) and stays upright")
    check(state().setupActive === true, "5d setup still active after dragging the new mark")
    const done2 = findInteractableByName("DoneButton", undefined, true)
    if (!done2) fail("DoneButton not found for second Done")
    await hand.trigger(done2)
    await waitFor((s) => s.setupActive === false, 0.5, "setupActive false after second Done")
    log("OK 5d setup ended by second Done")

    // ---- 5e: only the nearest mark is armed ----
    const s3 = state()
    const expectAtShelf = nearestId(s3, SHELF_HEAD)
    lookAt(SHELF_HEAD, SHELF_TASK)
    await waitFor((s) => s.armedMarkId === expectAtShelf, 1, "armed = nearest (" + expectAtShelf + ") at shelf pose")
    log("OK 5e at shelf pose nearest=" + expectAtShelf + " armed=" + state().armedMarkId)
    const aC = centre(markById(s3, "A"))
    const nearA: V3 = {x: aC.x - 20, y: aC.y + 50, z: aC.z - 40}
    const expectNearA = nearestId(s3, nearA)
    if (expectNearA === expectAtShelf) fail("test geometry: second pose has the same nearest mark " + expectNearA)
    lookAt(nearA, SHELF_TASK)
    await waitFor((s) => s.armedMarkId === expectNearA, 1, "armed = nearest (" + expectNearA + ") at second pose")
    check(true, "5e armed mark switched to the nearest one (" + expectAtShelf + " -> " + expectNearA + "); one armedMarkId at a time")
    api().clearPoseOverride()
    log("C5 PASS")
  }
}

/**
 * Criteria 1-4 and 6. Driven by the HEAD POSE OVERRIDE in LeftmarkTestHooks (LEAF cannot turn
 * the head) with the labelled TEST SETTING N = 3 s (demo value is 10 s). Real-time clock.
 * No hand input. Assertions read global.leftmark.getState() and the
 * Mark_A child layers (Glow1/Glow2) every frame.
 */
import {
  TEST_N_S, SHELF_HEAD, SHELF_TASK, V3,
  log, state, nowS, fail, check, freshStart, waitFor, markById, lookAt, sleep, nextFrame
} from "./LeftmarkLeafHelpers"

export const TOL_S = 0.5 // brief: +/- 0.5 s on the cue time

export function markA(): V3 {
  const m = markById(state(), "A")
  if (!m) fail("mark A missing")
  return {x: m.x, y: m.y, z: m.z}
}

/** Face the shelf task and wait until mark A is armed and the timer runs at the test N. */
export async function faceTaskRunning(): Promise<number> {
  lookAt(SHELF_HEAD, SHELF_TASK)
  await waitFor((s) => s.armedMarkId === "A" && s.gateState === "running", 3, "armed A + timer running at shelf pose")
  const s = state()
  if (Math.abs(s.currentN - TEST_N_S) > 1e-6 && s.fadedN === 10) fail("currentN " + s.currentN + " != test N")
  return nowS()
}

/** Glance at mark A until the look latches (looked event), then return to the task. */
export async function glanceAtA(holdS: number): Promise<void> {
  lookAt(SHELF_HEAD, markA())
  // 3 s: a stalled PC once needed 1.0 s here. The 0.5 s clear rule is tested in c3, not here.
  await waitFor((s) => s.lookingAtMark === true, 3.0, "look latched on mark A")
  await sleep(Math.max(0, holdS * 1000 - 300))
  lookAt(SHELF_HEAD, SHELF_TASK)
}

/** Mark A must be on the wearer's LEFT for the shelf pose (geometry of the chime source). */
export function markIsLeftOfShelfPose(): number {
  const d = {x: SHELF_TASK.x - SHELF_HEAD.x, z: SHELF_TASK.z - SHELF_HEAD.z}
  const l = Math.sqrt(d.x * d.x + d.z * d.z)
  const right = {x: -d.z / l, z: d.x / l}
  const a = markA()
  const to = {x: a.x - SHELF_HEAD.x, z: a.z - SHELF_HEAD.z}
  return to.x * right.x + to.z * right.z // < 0 = left
}

export async function silentCase(name: string, holdS: number, expectReason: string, drive: (t: number) => void): Promise<void> {
  await freshStart()
  await faceTaskRunning()
  await sleep(1500)
  const before = state().secondsSinceLastLook
  check(before > 1.0, "C4-" + name + " count running before (" + before.toFixed(2) + " s)")
  const chimes0 = state().totalChimes
  const t0 = nowS()
  const reasons: string[] = []
  while (nowS() - t0 < holdS) {
    drive(nowS() - t0)
    const s = state()
    if (s.cueActive) fail("C4-" + name + " cue active at " + (nowS() - t0).toFixed(2) + " s")
    if (s.totalChimes !== chimes0) fail("C4-" + name + " chime at " + (nowS() - t0).toFixed(2) + " s")
    if (s.beadVisible) fail("C4-" + name + " bead visible")
    if (s.litSideCm > 0) fail("C4-" + name + " lit side visible")
    if (nowS() - t0 > 1.5 && s.gateState === "running") fail("C4-" + name + " timer running at " + (nowS() - t0).toFixed(2) + " s")
    if (reasons.indexOf(s.gateState) < 0) reasons.push(s.gateState)
    await nextFrame()
  }
  log("C4-" + name + " gateStates seen: " + JSON.stringify(reasons))
  check(reasons.indexOf(expectReason) >= 0, "C4-" + name + " silent for " + holdS + " s with gateState " + expectReason + " (no cue, chime or bead)")
  lookAt(SHELF_HEAD, SHELF_TASK)
  await waitFor((s) => s.gateState === "running", 3, "running after return")
  const since = state().secondsSinceLastLook
  check(since < 0.3, "C4-" + name + " on return the count starts fresh (" + since.toFixed(2) + " s)")
  await sleep(300)
}


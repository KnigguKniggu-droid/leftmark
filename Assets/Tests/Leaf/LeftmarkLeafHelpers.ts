/**
 * LeftmarkLeafHelpers.ts - shared helpers for the Leftmark LEAF scenarios (test code only).
 * Reads the Lens through global.leftmark (LeftmarkTestHooks). Never edits Lens scripts.
 * Every line printed here starts with "[LeftmarkLEAF]" so a log slice can be cut per run.
 */
import {nextFrame, sleep, findSceneObjectByName} from "Leaf.lspkg/Utils/common/Utils"

export const TAG = "[LeftmarkLEAF]"
/** TEST SETTING: shortened N for LEAF runs. Not the demo value (10 s). */
export const TEST_N_S = 3

export type V3 = {x: number; y: number; z: number}

/** Shelf wearer pose and task point, as used in devpost/test-results/preview-cue-timing.txt. */
export const SHELF_HEAD: V3 = {x: -3.5, y: -21, z: -90}
export const SHELF_TASK: V3 = {x: -3.5, y: -86, z: -8}

export function log(msg: string): void {
  print(TAG + " " + msg)
}

export function api(): any {
  return (global as any).leftmark
}

export function state(): any {
  const a = api()
  return a ? a.getState() : null
}

export function dump(label: string): void {
  const s = state()
  log("STATE " + label + " " + (s ? JSON.stringify(s) : "null"))
}

export function nowS(): number {
  return getTime()
}

/** Back to the demo setting: no head override, no test N, engine at its start state. */
export function teardown(): void {
  const a = api()
  if (!a) return
  a.clearPoseOverride()
  a.setTestSetting(false)
  a.resetEngine()
}

/** Fail with a full state dump. */
export function fail(msg: string): never {
  dump("at failure")
  log("FAIL " + msg)
  teardown()
  throw new Error(msg)
}

export function check(cond: boolean, msg: string): void {
  if (!cond) fail(msg)
  log("OK " + msg)
}

/** Wait until global.leftmark exists and Main has published a readout. */
export async function waitReady(timeoutS: number = 10): Promise<void> {
  const t0 = nowS()
  while (nowS() - t0 < timeoutS) {
    const a = api()
    if (a && a.getState && a.getState()) return
    await nextFrame()
  }
  fail("global.leftmark not ready after " + timeoutS + " s")
}

/** Wait until pred(state) is true; returns seconds waited. Fails on timeout. */
export async function waitFor(pred: (s: any) => boolean, timeoutS: number, what: string): Promise<number> {
  const t0 = nowS()
  while (nowS() - t0 < timeoutS) {
    const s = state()
    if (s && pred(s)) return nowS() - t0
    await nextFrame()
  }
  fail("timeout after " + timeoutS + " s waiting for: " + what)
  return -1
}

/** Watch every frame for durationS; check() returns an error string or null. */
export async function watch(durationS: number, checkFn: (s: any) => string | null, what: string): Promise<number> {
  const t0 = nowS()
  let frames = 0
  while (nowS() - t0 < durationS) {
    const s = state()
    if (s) {
      const err = checkFn(s)
      if (err) fail(what + " violated after " + (nowS() - t0).toFixed(2) + " s: " + err)
    }
    frames++
    await nextFrame()
  }
  log("OK " + what + " held for " + durationS + " s (" + frames + " frames)")
  return frames
}

export function markById(s: any, id: string): any {
  const ms = (s && s.marks) || []
  for (let i = 0; i < ms.length; i++) if (ms[i].id === id) return ms[i]
  return null
}

/** Head override: position + look-at target (direction only changes for head turns). */
export function lookAt(head: V3, target: V3): void {
  api().setPoseOverrideLookAt(head.x, head.y, head.z, target.x, target.y, target.z)
}

/** Reset engine + enable the labelled test N. Call while no cue is active. */
export async function freshStart(): Promise<void> {
  await waitReady()
  api().setTestSetting(true, TEST_N_S)
  api().resetEngine()
  await nextFrame()
  log("TEST SETTING: N = " + TEST_N_S + " s (not the demo value); engine reset")
}

/** Child SceneObject enabled state under Mark_<id> (e.g. Glow1). */
export function markChildEnabled(id: string, child: string): boolean {
  const root = findSceneObjectByName("Mark_" + id)
  if (!root) return false
  for (let i = 0; i < root.getChildrenCount(); i++) {
    const c = root.getChild(i)
    if (c.name === child) return c.enabled
  }
  return false
}

export function dist(a: V3, b: V3): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const dz = a.z - b.z
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

export {sleep, nextFrame}

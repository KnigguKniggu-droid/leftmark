// Node behaviour tests of LeftmarkGrabGuard.ts: when a pinch on a mark is a grab and when it is accidental.
// What this proves: the rule (3 cm or 0.5 s while setup is closed, at once while it is open) and one state per mark.
// What it cannot prove: the hand, the ray and InteractionKit (Lens Studio preview or glasses). Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync, existsSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const out = mkdtempSync(join(tmpdir(), "leftmark-guard-test-"))
const inAssets = join(here, "..", "Assets", "Scripts", "LeftmarkGrabGuard.ts")
const file = existsSync(inAssets) ? inAssets : join(here, "LeftmarkGrabGuard.ts")
writeFileSync(join(out, "LeftmarkGrabGuard.mjs"), stripTypeScriptTypes(readFileSync(file, "utf8"), {mode: "strip"}))
const {GrabGuard, GRAB_MOVE_CM, GRAB_HOLD_S} = await import(pathToFileURL(join(out, "LeftmarkGrabGuard.mjs")).href)

const DT = 1 / 60
const HOME = {x: 83, y: -79, z: -10} // centre of mark A in the preview room
const at = (dx, dy = 0, dz = 0) => ({x: HOME.x + dx, y: HOME.y + dy, z: HOME.z + dz})
/** Hold the mark at pos from t0 for some seconds. Returns the seconds after t0 at which it became a grab, or null. */
function hold(g, t0, seconds, pos = HOME, dt = DT) {
  let when = null
  for (let i = 1; i <= Math.round(seconds / dt); i++) {
    if (g.update(t0 + i * dt, pos)) {
      assert.equal(when, null, "a pinch becomes a grab only once")
      when = i * dt
    }
  }
  return when
}

test("the rule is 3 cm or 0.5 s", () => {
  assert.equal(GRAB_MOVE_CM, 3)
  assert.equal(GRAB_HOLD_S, 0.5)
})

test("setup closed: a short still pinch is accidental, the mark goes back to its exact start point", () => {
  const g = new GrabGuard()
  const pos = {...HOME}
  assert.equal(g.start(10, pos, false), false)
  pos.x += 2 // the caller's vector may change later: the start point is a copy
  assert.equal(hold(g, 10, 0.4, at(2, 0.5, -1)), null)
  assert.equal(g.isPending(), true)
  assert.equal(g.isGrabbed(), false)
  assert.equal(g.end(), "back")
  assert.deepEqual({...g.getHome()}, HOME)
  assert.equal(g.isPending(), false)
})

test("setup closed: 3 cm makes it a grab, just under 3 cm does not; every direction counts", () => {
  for (const [near, far] of [[at(2.999), at(3)], [at(0, -2.999), at(0, -3)], [at(0, 0, 2.999), at(0, 0, 3)], [at(1.7, 1.7, 1.7), at(1.8, 1.8, 1.8)]]) {
    const g = new GrabGuard()
    g.start(0, HOME, false)
    assert.equal(g.update(DT, near), false)
    assert.equal(g.update(2 * DT, far), true)
    assert.equal(g.isGrabbed(), true)
    assert.equal(g.end(), "drop")
  }
})

test("setup closed: the distance is from the start point, not the length of the path", () => {
  const g = new GrabGuard()
  g.start(0, HOME, false)
  for (let i = 1; i <= 24; i++) assert.equal(g.update(i * DT, at(i % 2 ? 2 : -2)), false)
  assert.equal(g.end(), "back")
})

test("setup closed: 0.5 s makes a still pinch a grab, not earlier, at 30, 60 and 120 frames per second", () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    const g = new GrabGuard()
    g.start(100, HOME, false)
    const when = hold(g, 100, 0.7, HOME, dt)
    assert.ok(when !== null && when >= 0.5 - 1e-6 && when <= 0.5 + dt + 1e-6, `grab after ${when} s`)
  }
  const g = new GrabGuard()
  g.start(0, HOME, false)
  for (const t of [0.125, 0.1875, 0.25, 0.3125, 0.375, 0.4375]) g.update(t, HOME)
  assert.equal(g.isPending(), true)
})

test("the time counts from the pinch, also when the first update comes in the same frame", () => {
  const g = new GrabGuard()
  g.start(5, HOME, false)
  g.update(5, HOME)
  assert.equal(hold(g, 5, 0.48), null)
})

test("a stalled frame cannot turn a short pinch into a grab", () => {
  const g = new GrabGuard()
  g.start(0, HOME, false)
  assert.equal(g.update(2, HOME), false)
  assert.equal(g.end(), "back")
})

test("setup open: a grab at once, and the end is a drop even without any move", () => {
  const g = new GrabGuard()
  assert.equal(g.start(0, HOME, true), true)
  assert.equal(g.isGrabbed(), true)
  assert.equal(g.isPending(), false)
  assert.equal(g.update(DT, at(10)), false, "no second grab")
  assert.equal(g.end(), "drop")
})

test("a grab stays a grab when the mark comes back to its start point", () => {
  const g = new GrabGuard()
  g.start(0, HOME, false)
  assert.equal(g.update(DT, at(4)), true)
  assert.equal(g.update(2 * DT, HOME), false)
  assert.equal(g.end(), "drop")
})

test("an end without a pinch does nothing (late end event after a lost hand)", () => {
  const g = new GrabGuard()
  assert.equal(g.end(), "none")
  g.start(0, HOME, false)
  assert.equal(g.end(), "back")
  assert.equal(g.end(), "none")
  assert.equal(g.update(9, at(50)), false)
})

test("short pinches do not add up", () => {
  const g = new GrabGuard()
  for (let i = 0; i < 5; i++) {
    g.start(i, HOME, false)
    assert.equal(hold(g, i, 0.3), null)
    assert.equal(g.end(), "back")
  }
})

test("two hands on one mark: a second start changes neither the start point nor the time", () => {
  const g = new GrabGuard()
  g.start(0, HOME, false)
  assert.equal(hold(g, 0, 0.3, at(2)), null)
  assert.equal(g.start(0.3, at(2), true), false)
  assert.equal(g.isPending(), true)
  const when = hold(g, 0.3, 0.3, at(2))
  assert.ok(when !== null && Math.abs(when - 0.2) <= DT + 1e-6, `grab ${when} s after the second start`)
  assert.deepEqual({...g.getHome()}, HOME)
})

test("two hands on two marks: the grab of one mark leaves the accidental pinch on the other alone", () => {
  const a = new GrabGuard()
  const b = new GrabGuard()
  a.start(0, HOME, false)
  b.start(0, {x: -22, y: -132, z: -290}, false)
  assert.equal(b.update(DT, {x: -22, y: -132, z: -280}), true) // setup opens here
  assert.equal(a.update(DT, at(1)), false)
  assert.equal(a.end(), "back")
  assert.deepEqual({...a.getHome()}, HOME)
  assert.equal(b.isGrabbed(), true)
  assert.equal(b.end(), "drop")
})

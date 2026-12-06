// Node behaviour tests of LeftmarkMarkSettler.ts + LeftmarkSurfaceProbe.ts with a FAKE world hit test.
// What this proves: the order warm-up -> one query -> move, the fallback rules, and that nothing throws.
// What it cannot prove: the real HitTestSession (Lens Studio preview or glasses). Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync, existsSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const out = mkdtempSync(join(tmpdir(), "leftmark-settler-test-"))
for (const name of ["LeftmarkSceneContracts", "LeftmarkSurfaceSnap", "LeftmarkSurfaceProbe", "LeftmarkMarkSettler"]) {
  const inAssets = join(here, "..", "Assets", "Scripts", name + ".ts")
  const file = existsSync(inAssets) ? inAssets : join(here, name + ".ts")
  let js = stripTypeScriptTypes(readFileSync(file, "utf8"), {mode: "strip"})
  js = js.replace(/from\s+"\.\/(Leftmark\w+)"/g, 'from "./$1.mjs"')
  writeFileSync(join(out, name + ".mjs"), js)
}

// ---- stand-ins for the few Lens globals these two files use ----
class V3 {
  constructor(x, y, z) { this.x = x; this.y = y; this.z = z }
  static zero() { return new V3(0, 0, 0) }
  static lerp(a, b, t) { return new V3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t) }
}
const logs = []
globalThis.vec3 = V3
globalThis.print = (s) => logs.push(String(s))
globalThis.HitTestSessionOptions = {create: () => ({filter: true})}

/** A fake World Query module. Answers arrive only when the test calls flush(). */
function fakeWorld() {
  const w = {starts: 0, stops: 0, running: false, rays: [], waiting: [], options: null}
  const session = {
    start() { w.starts++; w.running = true },
    stop() { w.stops++; w.running = false },
    hitTest(a, b, cb) { w.rays.push({a, b}); w.waiting.push(cb) }
  }
  w.module = {createHitTestSessionWithOptions: (o) => { w.options = o; return session }}
  w.flush = (hit) => { for (const cb of w.waiting.splice(0)) cb(hit) }
  globalThis.require = (name) => {
    assert.equal(name, "LensStudio:WorldQueryModule")
    return w.module
  }
  return w
}
const {MarkSettler} = await import(pathToFileURL(join(out, "LeftmarkMarkSettler.mjs")).href)

const DT = 1 / 60
function mark(x, y, z) {
  const m = {pos: new V3(x, y, z), held: false}
  m.root = {getTransform: () => ({getWorldPosition: () => m.pos, setWorldPosition: (p) => { m.pos = p }})}
  m.target = {root: m.root, halfHeight: 15, footprint: {halfX: 1.625, halfZ: 1.625}, isHeld: () => m.held}
  return m
}
function run(settler, seconds, anyHeld = false) {
  for (let i = 0; i < Math.round(seconds / DT); i++) settler.update(DT, anyHeld)
}
const hitAt = (x, y, z, n = {x: 0, y: 1, z: 0}) => ({position: {x, y, z}, normal: n})
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} not within ${eps} of ${b}`)

test("add mark: depth warm-up, ONE ray straight down, then a 0.18 s move onto the hit", () => {
  const w = fakeWorld()
  const settled = []
  const s = new MarkSettler(false, (id) => settled.push(id))
  const m = mark(83, -55, -10) // base y = -70
  s.request("M3", m.target)
  assert.equal(w.options.filter, false, "one-shot queries use no smoothing filter")
  run(s, 0.35)
  assert.equal(w.rays.length, 0, "no query before the depth warm-up (0.4 s)")
  run(s, 0.1)
  assert.equal(w.rays.length, 1)
  assert.deepEqual({...w.rays[0].a}, {x: 83, y: -62, z: -10})
  assert.deepEqual({...w.rays[0].b}, {x: 83, y: -130, z: -10})
  assert.equal(s.pendingCentre("M3"), null, "no target before the answer")
  w.flush(hitAt(83, -94, -10))
  assert.deepEqual(settled, ["M3"])
  assert.deepEqual({...s.pendingCentre("M3")}, {x: 83, y: -79, z: -10})
  run(s, 0.09)
  assert.ok(m.pos.y < -55 && m.pos.y > -79, "mid-move")
  run(s, 0.12)
  assert.deepEqual({...m.pos}, {x: 83, y: -79, z: -10})
  assert.equal(s.isBusy("M3"), false)
  run(s, 0.05)
  assert.equal(w.rays.length, 1, "exactly one query per placed mark")
  assert.equal(w.running, false, "depth stops when no mark is being placed")
  assert.deepEqual(settled, ["M3"])
})

test("drag: depth starts at the grab; the query goes out 0.3 s after the drop, when the hand has left", () => {
  const w = fakeWorld()
  const s = new MarkSettler(false, () => {})
  const m = mark(0, -60, 0)
  s.noteGrab()
  m.held = true
  run(s, 1.0, true)
  assert.equal(w.running, true, "depth stays on while a mark is held")
  m.held = false
  s.request("A", m.target)
  run(s, 0.25)
  assert.equal(w.rays.length, 0, "not while the hand is still at the mark")
  run(s, 0.1)
  assert.equal(w.rays.length, 1)
})

test("no answer from the device (surface out of view) + stand-ins allowed: the Sunlit Room list is used", () => {
  const w = fakeWorld()
  const s = new MarkSettler(true, () => {})
  const m = mark(100, -55, 16) // 5 cm past the +x end of the sideboard, 26 cm above its top
  s.request("A", m.target)
  run(s, 0.5)
  w.flush(null)
  run(s, 0.3)
  near(m.pos.x, 90.375)
  near(m.pos.y, -81)
  near(m.pos.z, 9.375)
  assert.ok(logs.some((l) => l.includes("stand-in list (sideboard)")))
})

test("the device saw a surface that is not a top (a wall): the mark stays, the list is not used for that query", () => {
  const w = fakeWorld()
  const s = new MarkSettler(true, () => {})
  const a = mark(83, -55, -10) // right above the sideboard of the list
  s.request("A", a.target)
  run(s, 0.5)
  w.flush(hitAt(83, -94, -10, {x: 1, y: 0, z: 0}))
  run(s, 0.3)
  assert.deepEqual({...a.pos}, {x: 83, y: -55, z: -10}, "stays where dropped")
  assert.ok(logs.some((l) => l.includes("not a top")))
})

test("the list still works after an earlier world hit: Add mark with the furniture below the view", () => {
  const w = fakeWorld()
  const s = new MarkSettler(true, () => {})
  const a = mark(0, -129.4, -307)
  s.request("A", a.target)
  run(s, 0.5)
  w.flush(hitAt(0, -144.4, -307)) // a drop the camera could see: already on the table
  run(s, 0.3)
  const b = mark(-3.5, -36, -5) // the LEAF c5 Add-mark spot: 45 cm above the sideboard, out of view
  s.request("M3", b.target)
  run(s, 0.5)
  w.flush(null)
  run(s, 0.3)
  near(b.pos.y, -81)
  near(b.pos.x, -3.5)
})

test("grabbed again during the wait or during the move: the hand wins", () => {
  const w = fakeWorld()
  const s = new MarkSettler(false, () => {})
  const m = mark(0, -55, 0)
  s.request("A", m.target)
  run(s, 0.2)
  m.held = true
  run(s, 0.5, true)
  assert.equal(w.rays.length, 0)
  assert.equal(s.isBusy("A"), false)
  m.held = false
  s.request("A", m.target)
  run(s, DT)
  w.flush(hitAt(0, -94, 0))
  run(s, 0.05)
  const mid = m.pos.y
  m.held = true
  run(s, 0.3, true)
  assert.equal(m.pos.y, mid, "the move stops the moment the mark is held")
})

test("an answer that comes after the timeout, or after cancel, moves nothing", () => {
  const w = fakeWorld()
  const s = new MarkSettler(false, () => {})
  const m = mark(0, -55, 0)
  s.request("A", m.target)
  run(s, 0.5)
  run(s, 0.7) // 0.6 s timeout passes
  w.flush(hitAt(0, -94, 0))
  run(s, 0.3)
  assert.deepEqual({...m.pos}, {x: 0, y: -55, z: 0})
  s.request("A", m.target)
  run(s, DT)
  s.cancel("A")
  w.flush(hitAt(0, -94, 0))
  run(s, 0.3)
  assert.deepEqual({...m.pos}, {x: 0, y: -55, z: 0})
})

test("world hit test missing (require throws): no crash; editor falls back to the list at once", () => {
  globalThis.require = () => { throw new Error("module not available") }
  const s = new MarkSettler(true, () => {})
  const m = mark(83, -55, -10)
  assert.doesNotThrow(() => s.request("A", m.target))
  run(s, 0.6)
  near(m.pos.y, -81)
  assert.equal(logs.filter((l) => l.includes("world hit test unavailable")).length >= 1, true)
  const t = new MarkSettler(false, () => {})
  const n = mark(83, -55, -10)
  t.request("A", n.target)
  run(t, 0.6)
  assert.deepEqual({...n.pos}, {x: 83, y: -55, z: -10}, "on glasses without the module: stays where dropped")
  assert.equal(t.isBusy("A"), false)
})

test("a mark that already stands on the surface does not move and fires no settled event", () => {
  const w = fakeWorld()
  const settled = []
  const s = new MarkSettler(false, (id) => settled.push(id))
  const m = mark(83, -79, -10)
  s.request("A", m.target)
  run(s, 0.5)
  w.flush(hitAt(83, -94, -10))
  run(s, 0.3)
  assert.deepEqual({...m.pos}, {x: 83, y: -79, z: -10})
  assert.deepEqual(settled, [])
})

// ---- review fixes (2026-12-06) ----
test("glasses: depth has only just started and the first answer is null: asked once more, then the mark settles (review F2)", () => {
  const w = fakeWorld()
  const s = new MarkSettler(false, () => {})
  const m = mark(0, -55, 0) // base -70
  s.request("M3", m.target)
  run(s, 0.45)
  assert.equal(w.rays.length, 1)
  w.flush(null) // depth not ready yet
  assert.equal(s.isBusy("M3"), true, "a null from young depth is not final")
  run(s, 0.45)
  assert.equal(w.rays.length, 1, "the second ray waits 0.5 s")
  run(s, 0.1)
  assert.equal(w.rays.length, 2)
  w.flush(hitAt(0, -94, 0))
  run(s, 0.3)
  near(m.pos.y, -79)
  assert.equal(w.running, false)
})

test("glasses: a second null is final, there is no third ray", () => {
  const w = fakeWorld()
  const s = new MarkSettler(false, () => {})
  const m = mark(0, -55, 0)
  s.request("M3", m.target)
  run(s, 0.45)
  w.flush(null)
  run(s, 0.55)
  w.flush(null)
  assert.equal(s.isBusy("M3"), false)
  run(s, 1.0)
  assert.equal(w.rays.length, 2)
  assert.deepEqual({...m.pos}, {x: 0, y: -55, z: 0})
})

test("depth older than 1.5 s (a long drag): a null is final at once", () => {
  const w = fakeWorld()
  const s = new MarkSettler(false, () => {})
  const m = mark(0, -55, 0)
  s.noteGrab()
  m.held = true
  run(s, 2.0, true)
  m.held = false
  s.request("A", m.target)
  run(s, 0.35)
  assert.equal(w.rays.length, 1)
  w.flush(null)
  assert.equal(s.isBusy("A"), false)
  run(s, 1.0)
  assert.equal(w.rays.length, 1)
})

test("a hand still 15 cm above the base at the drop does not lift the mark (review F3)", () => {
  const w = fakeWorld()
  const s = new MarkSettler(true, () => {})
  const m = mark(300, -55, 300) // base -70, away from the furniture of the list
  s.request("A", m.target)
  run(s, 0.45)
  w.flush(hitAt(300, -55, 300)) // the top of a hand, 15 cm above the base
  run(s, 0.3)
  assert.deepEqual({...m.pos}, {x: 300, y: -55, z: 300})
  assert.ok(logs.some((l) => l.includes("not a top")))
})

test("hitTest throws: depth is stopped, nothing moves, and a later placing still works (review F5)", () => {
  const w = fakeWorld()
  let broken = true
  const realCreate = w.module.createHitTestSessionWithOptions
  w.module.createHitTestSessionWithOptions = (o) => {
    const sess = realCreate(o)
    const realHit = sess.hitTest
    sess.hitTest = (a, b, cb) => { if (broken) throw new Error("depth lost"); realHit(a, b, cb) }
    return sess
  }
  const s = new MarkSettler(false, () => {})
  const m = mark(0, -55, 0)
  s.request("A", m.target)
  run(s, 0.6)
  assert.equal(s.isBusy("A"), false)
  assert.deepEqual({...m.pos}, {x: 0, y: -55, z: 0})
  assert.equal(w.running, false, "the depth session is stopped after the failure")
  broken = false
  s.request("A", m.target)
  run(s, 0.45)
  w.flush(hitAt(0, -94, 0))
  run(s, 0.3)
  near(m.pos.y, -79)
})

test("an error in the settled handler does not switch the hit test off (review F5)", () => {
  const w = fakeWorld()
  const before = logs.length
  const s = new MarkSettler(false, () => { throw new Error("handler bug") })
  const m = mark(0, -55, 0)
  s.request("A", m.target)
  run(s, 0.45)
  w.flush(hitAt(0, -94, 0))
  run(s, 0.3)
  near(m.pos.y, -79)
  const mine = logs.slice(before)
  assert.ok(mine.some((l) => l.includes("settle step failed")))
  assert.ok(!mine.some((l) => l.includes("world hit test unavailable")))
})

test("a late answer to the timed-out FIRST query does not end the retry; the retry's own answer settles the mark (code review 95a0747, finding 1)", () => {
  const w = fakeWorld()
  const s = new MarkSettler(false, () => {})
  const m = mark(83, -55, -10) // base y = -70, the sideboard top is at -94 in this fake world
  s.request("A", m.target)
  run(s, 0.45)
  assert.equal(w.rays.length, 1, "first query out after the warm-up")
  run(s, 0.65) // no answer: the first query times out (0.6 s) while depth is young -> one retry
  run(s, 0.55)
  assert.equal(w.rays.length, 2, "the retry asked a second query")
  assert.equal(w.waiting.length, 2, "both answers still outstanding")
  w.waiting.shift()(null, false) // the stale answer to query 1 arrives late
  assert.equal(s.isBusy("A"), true, "the stale answer must not end the job")
  w.waiting.shift()(hitAt(83, -94, -10)) // the retry's own answer: a real top
  run(s, 0.3)
  near(m.pos.y, -79)
  assert.equal(s.isBusy("A"), false)
})

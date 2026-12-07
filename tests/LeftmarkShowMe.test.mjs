// Node unit tests of the demonstration (LeftmarkShowMe.ts) through the REAL CueEngine, and of the
// pure parts of LeftmarkCueRing.ts.
// Staged: node --test .local-notes/v8/LeftmarkShowMe.test.mjs   After the copy to tests/: npm test
// Node only. Types are stripped in memory (data: URLs); no temp files.
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, existsSync} from "node:fs"
import {join, dirname} from "node:path"
import {fileURLToPath} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
let root = here
while (!existsSync(join(root, "package.json"))) {
  if (dirname(root) === root) throw new Error("project root (package.json) not found above " + here)
  root = dirname(root)
}
const scripts = join(root, "Assets", "Scripts")
const urls = {}
function load(name, dir) {
  let js = stripTypeScriptTypes(readFileSync(join(dir, name + ".ts"), "utf8"), {mode: "strip"})
  js = js.replace(/from\s+"\.\/(Leftmark\w+)"/g, (_, n) => `from "${urls[n]}"`)
  urls[name] = "data:text/javascript;base64," + Buffer.from(js).toString("base64")
  return import(urls[name])
}
const own = (name) => (existsSync(join(here, name + ".ts")) ? here : scripts)
await load("LeftmarkGeometry", scripts)
const {CueEngine} = await load("LeftmarkCueLogic", scripts)
const {ShowMe, DEMO_ID, SHOW_ME, standInCentre, startCardLeft} = await load("LeftmarkShowMe", own("LeftmarkShowMe"))

const CFG = {baseNSeconds: 10, nFloorSeconds: 10, armRangeCm: 150, stillHoldS: 1, zonePitchDeg: 35, lookAngleDeg: 10, lookReleaseDeg: 12, lookHoldS: 0.25, clearFadeS: 0.15}
const RAD = Math.PI / 180
const EYE = {x: 20, y: 150, z: -30}
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => ({x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x})
const unit = (a) => { const l = Math.hypot(a.x, a.y, a.z); return {x: a.x / l, y: a.y / l, z: a.z / l} }
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) / RAD
const to = (p) => ({x: p.x - EYE.x, y: p.y - EYE.y, z: p.z - EYE.z})
/** yaw 0 looks along -Z; a larger yaw is farther to the RIGHT. */
function headAt(yawDeg, pitchDeg = 0) {
  const y = yawDeg * RAD
  const c = Math.cos(pitchDeg * RAD)
  return {pos: {...EYE}, dir: {x: Math.sin(y) * c, y: Math.sin(pitchDeg * RAD), z: -Math.cos(y) * c}, right: {x: Math.cos(y), y: 0, z: Math.sin(y)}}
}
/** Runs the demonstration; headOf(t) gives the pose. Returns every event with its time, and the steps. */
function run(demo, target, headOf, seconds, hz = 60) {
  const log = []
  const steps = []
  for (let i = 1; i <= Math.round(seconds * hz); i++) {
    const t = i / hz
    const head = headOf(t)
    const s = demo.update(1 / hz, head, target)
    for (const e of s.events) log.push({t, ...e})
    steps.push({t, angle: angle(head.dir, to(target)), ...s})
  }
  return {log, steps, of: (type) => log.filter((e) => e.type === type)}
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b} within ${tol}`)
const MARK = {x: EYE.x, y: EYE.y - 20, z: EYE.z - 100}

test("the stand-in stands 40 degrees left of the gaze, 100 cm away, 10 cm below the eyes", () => {
  for (const pitch of [0, -45]) {
    for (let yaw = 0; yaw < 360; yaw += 45) {
      const h = headAt(yaw, pitch)
      const d = to(standInCentre(h))
      near(Math.hypot(d.x, d.z), 100, 1e-6, "distance")
      near(d.y, -10, 1e-9, "height")
      near(angle({x: d.x, y: 0, z: d.z}, {x: h.dir.x, y: 0, z: h.dir.z}), 40, 0.1, "yaw")
      assert.ok(dot(d, h.right) < 0, "on the left")
    }
  }
})

test("straight down: the right vector gives the side; with no usable right vector the result is still a point ahead-left", () => {
  for (let yaw = 0; yaw < 360; yaw += 45) {
    const h = {...headAt(yaw), dir: {x: 0, y: -1, z: 0}}
    const d = to(standInCentre(h))
    const want = to(standInCentre(headAt(yaw)))
    near(Math.hypot(d.x - want.x, d.y - want.y, d.z - want.z), 0, 1e-6, "same place as for a level gaze")
  }
  const d = to(standInCentre({pos: {...EYE}, dir: {x: 0, y: -1, z: 0}, right: {x: 0, y: 0, z: 0}}))
  assert.ok(d.x < 0 && d.z < 0)
})

test("mirrored world: the stand-in follows the head's own left", () => {
  const h = headAt(30)
  h.right = {x: -h.right.x, y: 0, z: -h.right.z}
  assert.ok(dot(to(standInCentre(h)), h.right) < 0)
})

test("stand-in, still head: the cue starts after 1 s with one chime and one bead", () => {
  const h = headAt(0)
  const r = run(new ShowMe(CFG, DEMO_ID), standInCentre(h), () => h, 2)
  assert.deepEqual(r.log.map((e) => e.type), ["cueStart", "chime", "beadPulse"])
  near(r.log[0].t, 1, 0.05, "cueStart")
  assert.ok(r.log.every((e) => e.t === r.log[0].t && e.markId === DEMO_ID))
})

for (const hz of [60, 30]) {
  test(`a turn at 90 degrees per second clears the cue under 0.5 s (${hz} steps per second)`, () => {
    const r = run(new ShowMe(CFG, DEMO_ID), standInCentre(headAt(0)), (t) => headAt(-Math.min(40, Math.max(0, (t - 3) * 90))), 5, hz)
    const reached = r.steps.find((s) => s.angle <= 10).t
    const end = r.of("cueEnd")
    assert.equal(end.length, 1)
    assert.equal(end[0].reason, "look")
    const clear = end[0].t - reached
    assert.ok(clear <= 0.25 + 1 / hz + 1e-9, `look to cueEnd ${clear}`)
    assert.ok(clear + CFG.clearFadeS < 0.5)
    assert.ok(r.steps.at(-1).text.includes("The head reached the mark."))
    assert.equal(r.steps.find((s) => s.lookAngleDeg !== null).text, "DEMONSTRATION, short wait", "only the title during the cue")
    for (const s of r.steps) assert.equal(s.lookAngleDeg !== null, s.t >= r.of("cueStart")[0].t && s.t < end[0].t, "angle only during the cue")
  })
}

test("no turn: chimes at 0, 3 and 6 s, quiet at 9 s, no second cue, done 3 s after the end", () => {
  const h = headAt(0)
  const demo = new ShowMe(CFG, DEMO_ID)
  const r = run(demo, standInCentre(h), () => h, 18)
  const t0 = r.of("cueStart")[0].t
  assert.equal(r.of("cueStart").length, 1)
  assert.equal(r.of("chime").length, 3)
  r.of("chime").forEach((e, i) => near(e.t - t0, 3 * i, 0.04, "chime " + i))
  assert.equal(r.of("cueEnd").length, 1)
  assert.equal(r.of("cueEnd")[0].reason, "quiet")
  near(r.of("cueEnd")[0].t - t0, 9, 0.04, "quiet")
  near(r.steps.find((s) => s.done).t - r.of("cueEnd")[0].t, SHOW_ME.endS, 0.04, "done")
  assert.equal(demo.getPhase(), "done")
  assert.equal(r.steps.at(-1).text, "")
})

test("gaze 45 degrees down: the cue still starts", () => {
  const h = headAt(0, -45)
  assert.equal(run(new ShowMe(CFG, DEMO_ID), standInCentre(h), () => h, 2).of("cueStart").length, 1)
})

test("real mark: nothing while the head is at the panel beside it; the cue comes after the turn to the task", () => {
  const elev = Math.atan2(-20, 100) / RAD
  const r = run(new ShowMe(CFG, "A"), MARK, (t) => headAt(t < 3 ? 9 : Math.min(30, 9 + (t - 3) * 60), elev), 6)
  const start = r.of("cueStart")
  assert.equal(start.length, 1)
  assert.equal(r.log[0].type, "cueStart")
  // 0.3 s still, then the 1 s wait.
  near(start[0].t - r.steps.find((s) => s.angle >= 20).t, 1.3, 0.05, "wait after the turn")
  assert.equal(start[0].markId, "A")
})

/** 60 cm/s on a circle of 20 cm: faster than "still" (30), slower than a pose jump (300). */
function moving(t) {
  const h = headAt(0)
  h.pos.x += 20 * Math.cos(3 * t)
  h.pos.z += 20 * Math.sin(3 * t)
  return h
}
for (const [what, id, target, headOf] of [
  ["real mark, head 30 degrees LEFT of it", "A", MARK, () => headAt(-30)],
  ["real mark, head 80 degrees right of it", "A", MARK, () => headAt(80)],
  ["stand-in, head that keeps moving", DEMO_ID, standInCentre(headAt(0)), moving]
]) {
  test(what + ": no cue, the caption says so at 15 s, done at 18 s", () => {
    const r = run(new ShowMe(CFG, id), target, headOf, 19)
    assert.equal(r.log.length, 0)
    near(r.steps.find((s) => s.text.includes("No cue came.")).t, 15, 0.04, "give up")
    assert.ok(!r.steps.some((s) => s.text.includes("The cue has ended.")), "no false text")
    near(r.steps.find((s) => s.done).t, 18, 0.06, "done")
  })
}

test("real mark: a look down under the mark is not a turn to the task", () => {
  for (const yaw of [1, 10]) {
    const r = run(new ShowMe(CFG, "A"), MARK, () => headAt(yaw, -45), 5)
    assert.equal(r.of("cueStart").length, 0, "yaw " + yaw)
  }
  assert.equal(run(new ShowMe(CFG, "A"), MARK, () => headAt(25, -45), 5).of("cueStart").length, 1)
})

test("real mark, turn to the task only after 14.5 s: the cue still comes", () => {
  const elev = Math.atan2(-20, 100) / RAD
  const r = run(new ShowMe(CFG, "A"), MARK, (t) => headAt(t < 14.5 ? 9 : 30, elev), 18)
  near(r.of("cueStart")[0].t, 15.8, 0.05, "cueStart")
})

test("the wearer's engine, paused beside the demonstration, keeps its wait and its history", () => {
  const engine = new CueEngine({...CFG, fadingEnabled: true})
  const h = headAt(0)
  const target = standInCentre(h)
  const marks = [{id: "A", pos: MARK}]
  // One look of the wearer's own first, so that there is a history to keep.
  const atMark = headAt(0, Math.atan2(-20, 100) / RAD)
  for (let i = 0; i < 60; i++) engine.update(1 / 60, headAt(40), marks, false)
  for (let i = 0; i < 60; i++) engine.update(1 / 60, atMark, marks, false)
  const keep = (s) => [s.baseN, s.fadedN, s.lookStreak, s.totalChimes]
  const before = keep(engine.getState())
  assert.equal(before[2], 1)
  const demo = new ShowMe(CFG, DEMO_ID)
  for (let i = 0; i < 60 * 14; i++) {
    assert.equal(engine.update(1 / 60, h, marks, true).length, 0)
    demo.update(1 / 60, h, target)
  }
  assert.equal(demo.getPhase(), "done")
  assert.deepEqual(keep(engine.getState()), before)
})

test("stop() gives exactly one cueEnd during the cue, and nothing before it or after it", () => {
  const h = headAt(0)
  const target = standInCentre(h)
  for (const [seconds, ends] of [[0.5, 0], [2, 1], [11, 0], [16, 0]]) {
    const demo = new ShowMe(CFG, DEMO_ID)
    run(demo, target, () => h, seconds)
    assert.deepEqual(demo.stop().map((e) => e.type), ends ? ["cueEnd"] : [], seconds + " s")
    assert.equal(demo.getPhase(), "done")
    assert.deepEqual(demo.stop(), [])
    const s = demo.update(1 / 60, h, target)
    assert.ok(s.done && s.text === "" && s.events.length === 0)
  }
})

test("every caption is labelled as a demonstration and uses no barred word", () => {
  const texts = new Set()
  for (const [id, target] of [[DEMO_ID, standInCentre(headAt(0))], ["A", MARK]]) {
    const off = id === "A" ? 40 : 0
    const turned = id === "A" ? 0 : -40
    const elev = id === "A" ? Math.atan2(-20, 100) / RAD : 0
    for (const look of [true, false]) {
      run(new ShowMe(CFG, id), target, (t) => headAt(look && t > 3 ? turned : off, elev), 15).steps.forEach((s) => texts.add(s.text))
    }
    run(new ShowMe(CFG, id), target, () => headAt(-80), 17).steps.forEach((s) => texts.add(s.text))
  }
  texts.delete("")
  // Two aim texts, the title alone, two look texts, one other end, one without a cue.
  assert.equal(texts.size, 7)
  for (const t of texts) {
    const lines = t.split("\n")
    assert.equal(lines[0], "DEMONSTRATION, short wait")
    assert.ok(lines.length <= 3 && lines.every((l) => l.length <= 36), t)
    assert.doesNotMatch(t, /step|walk|gait|treat|improve|test|score/i)
  }
})

test("the start card closes after a walk of more than 50 cm; height does not count", () => {
  assert.equal(startCardLeft(EYE, {x: EYE.x + 49, y: EYE.y - 80, z: EYE.z}), false)
  assert.equal(startCardLeft(EYE, {x: EYE.x, y: EYE.y, z: EYE.z - 51}), true)
})

test("cue ring: loads under Node, the ring closes as the angle falls, and it faces up", async () => {
  const {ringFraction, ringPoint} = await load("LeftmarkCueRing", own("LeftmarkCueRing"))
  for (const [deg, f] of [[90, 0.25], [40, 0.25], [25, 0.625], [10, 1], [0, 1], [NaN, 0.25]]) near(ringFraction(deg), f, 1e-9, deg + " degrees")
  for (let d = 90; d > 0; d--) assert.ok(ringFraction(d - 1) >= ringFraction(d))
  for (let i = 0; i < 12; i++) {
    const th = (i * Math.PI) / 6
    const a = ringPoint(2, th)
    const b = ringPoint(4, th)
    const c = ringPoint(2, th + 0.13)
    assert.ok(cross({x: b.x - a.x, y: 0, z: b.z - a.z}, {x: c.x - a.x, y: 0, z: c.z - a.z}).y > 0, "faces up at " + th)
  }
})

test("the ring stays 3 s after a cued look, less when the head leaves, and ends once", async () => {
  const {StayTimer, STAY} = await load("LeftmarkCueRing", own("LeftmarkCueRing"))
  /** Time at which the timer ends (s), or null. Fails when it ends twice. */
  const endOf = (angleOf, hz, seconds = 6) => {
    const timer = new StayTimer()
    timer.start()
    let end = null
    for (let i = 1; i <= seconds * hz; i++) {
      if (!timer.update(1 / hz, angleOf(i / hz))) continue
      assert.equal(end, null, "ends once")
      end = i / hz
    }
    return end
  }
  for (const hz of [10, 30, 60]) {
    near(endOf(() => 2, hz), STAY.maxS, 1.01 / hz, "head on the mark, " + hz + " Hz")
    near(endOf((t) => (t > 1 ? 21 : 2), hz), 1 + STAY.awayS, 1.01 / hz, "head leaves, " + hz + " Hz")
  }
  near(endOf((t) => (t > 1 && t < 1.2 ? 25 : 2), 60), STAY.maxS, 0.02, "a short glance away does not end it")
  near(endOf(() => NaN, 60), STAY.awayS, 0.02, "an unusable angle counts as away")
  const timer = new StayTimer()
  assert.equal(timer.update(1, 0), false, "off until started")
  timer.start()
  assert.equal(timer.update(-5, 0), false)
  assert.equal(timer.update(5, 0), true)
  timer.start()
  assert.equal(timer.isOn(), true, "can start again")
})

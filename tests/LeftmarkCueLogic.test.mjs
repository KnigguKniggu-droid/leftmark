// Node unit tests of CueEngine (Assets/Scripts/LeftmarkCueLogic.ts) with a simulated clock.
// Run from the project root: npm test
// No npm dependencies: the two pure .ts files are type-stripped with node:module
// stripTypeScriptTypes (Node >= 22.13 / 23.2) into the OS temp dir and imported.
// Covers done criteria 1-4 and 6 of devpost/design-brief.md plus the orchestrator's
// corrections (right-vector sides, mirrored world, relative elevation, horizontal
// range, setup pause, dt clamp, teleport, away end, hysteresis, chime schedule).

import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, "..", "Assets", "Scripts")
const out = mkdtempSync(join(tmpdir(), "leftmark-test-"))
for (const name of ["LeftmarkGeometry", "LeftmarkCueLogic"]) {
  let js = stripTypeScriptTypes(readFileSync(join(src, name + ".ts"), "utf8"), {mode: "strip"})
  js = js.replace(/from\s+"\.\/(Leftmark\w+)"/g, 'from "./$1.mjs"')
  writeFileSync(join(out, name + ".mjs"), js)
}
const {CueEngine, SetupIdleTimer, DEFAULT_CUE_CONFIG, WAIT_STEPS_S, nextWait} = await import(pathToFileURL(join(out, "LeftmarkCueLogic.mjs")).href)
const {beadTravel} = await import(pathToFileURL(join(out, "LeftmarkGeometry.mjs")).href)

// ---------- helpers (Lens convention: +Y up, right = dir x up) ----------
const DT = 1 / 30
const sub = (a, b) => ({x: a.x - b.x, y: a.y - b.y, z: a.z - b.z})
const norm = (a) => {
  const l = Math.hypot(a.x, a.y, a.z)
  return {x: a.x / l, y: a.y / l, z: a.z / l}
}
const cross = (a, b) => ({x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x})
const UP = {x: 0, y: 1, z: 0}
const rightOf = (dir) => norm(cross(dir, UP))
const lookAt = (pos, target) => {
  const dir = norm(sub(target, pos))
  return {pos, dir, right: rightOf(dir)}
}
/** Head at pos looking yawDeg to the RIGHT of the mark (same elevation as the mark). */
const yawFromMark = (pos, mark, yawDeg) => {
  const m = sub(mark, pos)
  const h = Math.hypot(m.x, m.z)
  const mh = {x: m.x / h, y: 0, z: m.z / h}
  const r = rightOf(mh)
  const a = (yawDeg * Math.PI) / 180
  const dh = {x: mh.x * Math.cos(a) + r.x * Math.sin(a), y: 0, z: mh.z * Math.cos(a) + r.z * Math.sin(a)}
  const dir = norm({x: dh.x * h, y: m.y, z: dh.z * h})
  return {pos, dir, right: rightOf(dir)}
}
const mirror = (s) => ({
  pos: {x: -s.pos.x, y: s.pos.y, z: s.pos.z},
  dir: {x: -s.dir.x, y: s.dir.y, z: s.dir.z},
  right: {x: -s.right.x, y: s.right.y, z: s.right.z}
})
const mirrorP = (p) => ({x: -p.x, y: p.y, z: p.z})

// Fixtures (room cm). Stage A: standing, faces +z, right = -x. Stage B: seated, faces -z, right = +x.
const A_HEAD = {x: -40, y: 160, z: 220}
const A_MARK = {x: 45, y: 102, z: 300}
const A_GAZE = {x: -37, y: 95, z: 302}
const B_HEAD = {x: -30, y: 115, z: 110}
const B_MARK = {x: -84, y: 42, z: 15}
const B_GAZE = {x: -30, y: 40, z: 20}
const MARKS_A = [{id: "A", pos: A_MARK}]
const MARKS_B = [{id: "B", pos: B_MARK}]

/** Run the engine from t0 for `seconds`; headFn(t) gives the sample; returns timed events. */
function run(eng, clock, seconds, headFn, marks, paused = false) {
  const evs = []
  const steps = Math.round(seconds / DT)
  for (let i = 0; i < steps; i++) {
    clock.t += DT
    for (const e of eng.update(DT, headFn(clock.t), marks, paused)) evs.push({...e, t: clock.t})
  }
  return evs
}
const fresh = (cfg) => ({eng: new CueEngine(cfg), clock: {t: 0}})
const taskA = () => lookAt(A_HEAD, A_GAZE)
const markA = () => lookAt(A_HEAD, A_MARK)
const ofType = (evs, type) => evs.filter((e) => e.type === type)

// ---------- geometry fixtures ----------
test("fixtures: stage A and stage B gaze keeps the timer running", () => {
  for (const [head, gaze, marks] of [
    [A_HEAD, A_GAZE, MARKS_A],
    [B_HEAD, B_GAZE, MARKS_B]
  ]) {
    const {eng, clock} = fresh()
    run(eng, clock, 2, () => lookAt(head, gaze), marks)
    const s = eng.getState()
    assert.equal(s.timerRunning, true, JSON.stringify(s))
    assert.ok(s.yawRightDeg > 0 && s.yawRightDeg < 75, "gaze is right of mark: " + s.yawRightDeg)
    assert.ok(Math.abs(s.pitchDeltaDeg) <= 25, "pitch relative to mark: " + s.pitchDeltaDeg)
    assert.ok(s.distanceCm <= 150)
  }
})

test("mirrored world: same results from the head's right vector", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 2, () => mirror(taskA()), [{id: "A", pos: mirrorP(A_MARK)}])
  const s = eng.getState()
  assert.equal(s.timerRunning, true)
  assert.ok(s.yawRightDeg > 0, "mirrored yaw still right of mark: " + s.yawRightDeg)
  const m = fresh()
  run(m.eng, m.clock, 2, () => mirror(yawFromMark(A_HEAD, A_MARK, 80)), [{id: "A", pos: mirrorP(A_MARK)}])
  assert.equal(m.eng.getState().reasonPaused, "turnedRight")
})

// ---------- criterion 1: all is well ----------
test("C1 all is well: a look every 8 s for 30 s -> no cue, no chime", () => {
  const {eng, clock} = fresh()
  const head = (t) => (t % 8 < 0.6 && t > 1 ? markA() : taskA())
  const evs = run(eng, clock, 30, head, MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 0)
  assert.equal(ofType(evs, "chime").length, 0)
  assert.ok(ofType(evs, "looked").length >= 3)
})

// ---------- criterion 2: cue at N = 10 s ----------
test("C2 cue: 10 s (+-0.5) after the last look; chime, bead and cueStart together", () => {
  const {eng, clock} = fresh({fadingEnabled: false})
  const lookEnd = 1.0
  const evs = run(eng, clock, 14, (t) => (t < lookEnd ? markA() : taskA()), MARKS_A)
  const looked = ofType(evs, "looked")
  assert.ok(looked.length >= 1)
  const lastLook = looked[looked.length - 1].t
  const starts = ofType(evs, "cueStart")
  assert.equal(starts.length, 1)
  const dtCue = starts[0].t - lastLook
  // The timer runs from the look while the head stays in the mark cone (held at 0),
  // so measure from when the head left the mark.
  const fromLeave = starts[0].t - lookEnd
  assert.ok(fromLeave >= 9.5 && fromLeave <= 10.5, "cue " + fromLeave.toFixed(2) + " s after leaving the mark")
  assert.ok(dtCue >= 9.5, "not before N: " + dtCue)
  const sameFrame = evs.filter((e) => Math.abs(e.t - starts[0].t) < 1e-9).map((e) => e.type)
  assert.ok(sameFrame.includes("chime") && sameFrame.includes("beadPulse"))
  assert.equal(eng.getState().cueActive, true)
  assert.equal(eng.getState().chimesPlayed, 2, "second chime at +3 s")
})

test("C2 from cold start: no cue at 9.5 s, cue by 10.5 s", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 9.5, taskA, MARKS_A)
  assert.equal(eng.getState().cueActive, false)
  run(eng, clock, 1.0, taskA, MARKS_A)
  assert.equal(eng.getState().cueActive, true)
  assert.equal(eng.getState().chimesPlayed, 1)
})

test("chime schedule: chimes at 0, 3, 6 s; quiet end at 9 s; N restarts", () => {
  const {eng, clock} = fresh({fadingEnabled: false})
  const evs = run(eng, clock, 35, taskA, MARKS_A)
  const starts = ofType(evs, "cueStart")
  assert.ok(starts.length >= 2)
  const t0 = starts[0].t
  const chimes = ofType(evs, "chime").filter((e) => e.t < t0 + 9.5).map((e) => +(e.t - t0).toFixed(2))
  assert.deepEqual(chimes, [0, 3, 6])
  const ends = ofType(evs, "cueEnd")
  assert.equal(ends[0].reason, "quiet")
  assert.ok(Math.abs(ends[0].t - t0 - 9) < 0.05, "quiet at 9 s")
  const gap = starts[1].t - ends[0].t
  assert.ok(Math.abs(gap - 10) < 0.1, "N restarts after quiet: " + gap)
  const beads = ofType(evs, "beadPulse").filter((e) => e.t < t0 + 9.5).map((e) => +(e.t - t0).toFixed(2))
  assert.deepEqual(beads, [0, 2, 4, 6, 8])
})

// ---------- criterion 3: clear ----------
test("C3 clear: head to the mark -> cueActive false within 0.5 s, count restarts", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 10.5, taskA, MARKS_A)
  assert.equal(eng.getState().cueActive, true)
  const turn = clock.t
  const evs = run(eng, clock, 0.6, markA, MARKS_A)
  const end = ofType(evs, "cueEnd")[0]
  assert.ok(end, "cue ended")
  assert.equal(end.reason, "look")
  assert.ok(end.t - turn <= 0.3 + 1e-6, "ended " + (end.t - turn).toFixed(3) + " s after turn, leaving a 0.2 s fade")
  assert.equal(eng.getState().cueActive, false)
  assert.equal(eng.getState().secondsSinceLook, 0)
  assert.equal(ofType(evs, "looked")[0].prompted, true)
})

test("look hysteresis: enter <= 10 deg, release > 12 deg; one look per visit", () => {
  const {eng, clock} = fresh()
  let evs = run(eng, clock, 0.5, () => yawFromMark(A_HEAD, A_MARK, 9), MARKS_A)
  assert.equal(ofType(evs, "looked").length, 1)
  evs = run(eng, clock, 1, () => yawFromMark(A_HEAD, A_MARK, 12.5), MARKS_A)
  assert.equal(ofType(evs, "looked").length, 0, "10-12 deg keeps the same look")
  assert.equal(eng.getState().lookingAtMark, true)
  const a1 = eng.getState().lookAngleDeg
  assert.ok(a1 > 10 && a1 <= 12, "3D angle between enter and release: " + a1)
  run(eng, clock, 0.2, () => yawFromMark(A_HEAD, A_MARK, 16), MARKS_A)
  assert.ok(eng.getState().lookAngleDeg > 12)
  assert.equal(eng.getState().lookingAtMark, false)
  evs = run(eng, clock, 0.5, () => yawFromMark(A_HEAD, A_MARK, 12.5), MARKS_A)
  const a2 = eng.getState().lookAngleDeg
  assert.ok(a2 > 10 && a2 <= 12, "3D angle " + a2)
  assert.equal(ofType(evs, "looked").length, 0, "between 10 and 12 deg does not enter")
})

test("staring at the mark never cues", () => {
  const {eng, clock} = fresh()
  const evs = run(eng, clock, 30, markA, MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 0)
})

// ---------- criterion 4: silent on purpose ----------
test("C4a turned > 75 deg right: no cue for 30 s; on return the count starts fresh", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 5, taskA, MARKS_A)
  const evs = run(eng, clock, 30, () => yawFromMark(A_HEAD, A_MARK, 80), MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 0)
  assert.equal(eng.getState().reasonPaused, "turnedRight")
  run(eng, clock, 0.1, taskA, MARKS_A)
  assert.ok(eng.getState().secondsSinceLook < 0.2, "fresh count: " + eng.getState().secondsSinceLook)
})

test("C4b more than 150 cm away (horizontal): no cue, count resets", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 5, taskA, MARKS_A)
  const far = {x: -40, y: 160, z: 120} // ~185 cm from the mark on the floor plane
  const evs = run(eng, clock, 30, () => lookAt(far, A_GAZE), MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 0)
  assert.equal(eng.getState().reasonPaused, "outOfRange")
  assert.equal(eng.getState().secondsSinceLook, 0)
  // Vertical offset alone does not count as distance.
  const low = fresh()
  run(low.eng, low.clock, 1, () => lookAt({x: -40, y: 60, z: 220}, A_GAZE), MARKS_A)
  assert.notEqual(low.eng.getState().reasonPaused, "outOfRange")
})

test("C4c keeps moving (40 cm/s): no cue for 30 s; on return the count starts fresh", () => {
  const {eng, clock} = fresh()
  const walk = (t) => {
    const ph = (t * 40) % 60
    const x = -40 + (ph < 30 ? ph : 60 - ph)
    return lookAt({x, y: 160, z: 220}, A_GAZE)
  }
  const evs = run(eng, clock, 30, walk, MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 0)
  assert.equal(eng.getState().reasonPaused, "moving")
  run(eng, clock, 2, taskA, MARKS_A)
  assert.ok(eng.getState().secondsSinceLook < 1.5, "fresh count: " + eng.getState().secondsSinceLook)
})

test("brief pause (< 10 s) only pauses, does not reset", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 5, taskA, MARKS_A)
  const before = eng.getState().secondsSinceLook
  run(eng, clock, 4, () => yawFromMark(A_HEAD, A_MARK, 80), MARKS_A)
  assert.ok(Math.abs(eng.getState().secondsSinceLook - before) < 1e-9)
})

test("cue while away: > 75 deg right ends the cue after ~1 s (away); left overshoot does not", () => {
  const a = fresh()
  run(a.eng, a.clock, 10.5, taskA, MARKS_A)
  const t = a.clock.t
  const evs = run(a.eng, a.clock, 2, () => yawFromMark(A_HEAD, A_MARK, 80), MARKS_A)
  const end = ofType(evs, "cueEnd")[0]
  assert.equal(end.reason, "away")
  assert.ok(end.t - t >= 0.95 && end.t - t <= 1.1)
  const b = fresh()
  run(b.eng, b.clock, 10.5, taskA, MARKS_A)
  const evs2 = run(b.eng, b.clock, 2, () => yawFromMark(A_HEAD, A_MARK, -20), MARKS_A)
  assert.equal(ofType(evs2, "cueEnd").length, 0)
  assert.equal(b.eng.getState().cueActive, true)
})

// ---------- criterion 6: fading ----------
test("C6 fading: 3 unprompted looks -> N 20; next cue after 20 s; a needed cue halves to 10", () => {
  const {eng, clock} = fresh()
  for (let i = 0; i < 3; i++) {
    run(eng, clock, 5, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
  }
  assert.equal(eng.getState().fadedN, 20)
  assert.equal(eng.getState().currentN, 20)
  let evs = run(eng, clock, 15, taskA, MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 0, "no cue at 15 s")
  evs = run(eng, clock, 5.6, taskA, MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 1, "cue at 20 s")
  assert.equal(eng.getState().fadedN, 10)
  assert.ok(ofType(evs, "nChanged").some((e) => e.n === 10))
})

test("fading: a sweep past the mark does not count; only a look that rests there for 0.5 s does", () => {
  for (const [hold, n] of [[0.35, 10], [0.6, 20]]) {
    const {eng, clock} = fresh()
    for (let i = 0; i < 3; i++) {
      run(eng, clock, 5, taskA, MARKS_A)
      assert.equal(ofType(run(eng, clock, hold, markA, MARKS_A), "looked").length, 1, "both reset the count")
    }
    assert.equal(eng.getState().fadedN, n, "hold " + hold)
  }
})

// ---------- a turn to the mark that is already under way ----------
/** Yaw from the mark: `from` until t0, then a turn at degS until `to`. */
const turning = (from, to, t0, degS) => (t) => {
  const moved = Math.max(0, t - t0) * degS
  return yawFromMark(A_HEAD, A_MARK, from + Math.sign(to - from) * Math.min(moved, Math.abs(to - from)))
}
const firstCue = (head, fps = 60) => {
  const eng = new CueEngine()
  const evs = []
  for (let i = 1; i <= 14 * fps; i++) {
    // As LeftmarkMain feeds it: one head sample per frame, sub-steps of at most 1/30 s.
    for (let left = 1 / fps; left > 1e-9; left -= 1 / 30)
      for (const e of eng.update(Math.min(left, 1 / 30), head(i / fps), MARKS_A)) evs.push({...e, t: i / fps})
  }
  return {cue: ofType(evs, "cueStart")[0]?.t ?? null, look: ofType(evs, "looked")[0] ?? null}
}

test("the wait ends during a turn to the mark: no cue, and the look counts as the wearer's own", () => {
  for (const fps of [10, 15, 30, 60, 90])
    for (const degS of [30, 60, 120, 240])
      for (const to of [0, 8]) {
        // The turn starts 0.2 s before the wait ends, or ends just after it.
        const r = firstCue(turning(30, to, 9.8, degS), fps)
        assert.equal(r.cue, null, `cue at ${r.cue}: ${degS} deg/s to ${to} deg, ${fps} fps`)
        assert.equal(r.look.prompted, false)
      }
})

test("a slow turn to the mark (8 to 20 deg/s) that arrives within 1 s is not interrupted either", () => {
  for (const fps of [10, 15, 30, 60, 90])
    for (const degS of [8, 12, 16, 20]) {
      // 25 degrees off at the start; the head enters the 10 degree cone 0.6 s after the wait ends.
      const r = firstCue(turning(25, 0, 10.6 - 15 / degS, degS), fps)
      assert.equal(r.cue, null, `cue at ${r.cue}: ${degS} deg/s, ${fps} fps`)
      assert.equal(r.look.prompted, false)
    }
})

test("a turn that stops short of the mark: the cue comes within half a second", () => {
  const stop = 9.7 + 15 / 60
  const r = firstCue(turning(40, 25, 9.9, 60))
  assert.ok(r.cue > 10.05 && r.cue <= stop + 0.2 + 0.5, "cue at " + r.cue)
})

test("a slow drift, a turn away or a long turn cannot keep the cue back", () => {
  assert.ok(Math.abs(firstCue(turning(60, 20, 5, 4)).cue - 10) < 0.1, "drift")
  assert.ok(Math.abs(firstCue(turning(20, 60, 9.7, 60)).cue - 10) < 0.1, "turn away")
  const long = firstCue(turning(74, 11, 9.5, 24)).cue
  assert.ok(long > 10.9 && long < 11.1, "1 s at the most: " + long)
})

test("fading caps at 40 s and never drops below 10 s", () => {
  const {eng, clock} = fresh()
  for (let i = 0; i < 12; i++) {
    run(eng, clock, 2, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
  }
  assert.equal(eng.getState().fadedN, 40)
  const f = fresh()
  run(f.eng, f.clock, 11, taskA, MARKS_A)
  assert.equal(f.eng.getState().fadedN, 10)
})

// ---------- criterion 7: the carer's wait ----------
test("C7 Wait button: each press gives the next wait, then back to the shortest", () => {
  const seen = []
  for (let n = 10, i = 0; i < 7; i++) seen.push((n = nextWait(n)))
  assert.deepEqual(seen, [15, 20, 30, 45, 60, 5, 10])
  assert.equal(nextWait(12), 15, "an Inspector value between two steps goes to the next step")
})

test("C7 every wait the carer can choose: the cue comes at that time, not before", () => {
  for (const n of WAIT_STEPS_S) {
    const {eng, clock} = fresh()
    run(eng, clock, 1.2, taskA, MARKS_A) // still for 1 s before setup opens
    run(eng, clock, 1, taskA, MARKS_A, true)
    assert.ok(ofType(eng.setBaseN(n), "nChanged").some((e) => e.n === n))
    assert.equal(ofType(run(eng, clock, n - 0.5, taskA, MARKS_A), "cueStart").length, 0, n + " s: no early cue")
    assert.equal(ofType(run(eng, clock, 1, taskA, MARKS_A), "cueStart").length, 1, n + " s: cue")
  }
})

test("C7 fading stays relative to the chosen wait: 15 -> 30 -> 60 s, and back down to 15 s", () => {
  const {eng, clock} = fresh()
  eng.setBaseN(15)
  const seen = []
  for (let i = 0; i < 12; i++) {
    run(eng, clock, 2, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
    if (i % 3 === 2) seen.push(eng.getState().fadedN)
  }
  assert.deepEqual(seen, [30, 60, 60, 60])
  for (let i = 0; i < 3; i++) {
    run(eng, clock, 61, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
  }
  assert.equal(eng.getState().fadedN, 15)
})

test("C7 an Inspector wait above the Inspector cap: fading still works after the carer changes the wait", () => {
  const eng = new CueEngine({baseNSeconds: 50, nFloorSeconds: 50, nCapSeconds: 40})
  eng.setBaseN(60)
  eng.setBaseN(5)
  assert.equal(eng.getConfig().nCapSeconds, 20)
  const d = new CueEngine()
  for (let n = 10, i = 0; i < 21; i++) d.setBaseN((n = nextWait(n)))
  assert.deepEqual([d.getConfig().baseNSeconds, d.getConfig().nFloorSeconds, d.getConfig().nCapSeconds], [10, 10, 40])
})

test("C7 the faded wait is never above 60 s, and reset() goes back to the wait at start", () => {
  const eng = new CueEngine()
  const caps = WAIT_STEPS_S.map((n) => (eng.setBaseN(n), eng.getConfig().nCapSeconds))
  assert.deepEqual(caps, [20, 40, 60, 60, 60, 60, 60])
  eng.reset()
  const c = eng.getConfig()
  assert.deepEqual([c.baseNSeconds, c.nFloorSeconds, c.nCapSeconds, eng.getState().fadedN], [10, 10, 40, 10])
})

test("C7 a new wait starts over: learned wait, look streak and count; a bad value changes nothing", () => {
  const {eng, clock} = fresh()
  for (let i = 0; i < 5; i++) {
    run(eng, clock, 2, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
  }
  run(eng, clock, 4, taskA, MARKS_A)
  assert.deepEqual([eng.getState().fadedN, eng.getState().lookStreak], [20, 2])
  for (const bad of [0, -5, 4, 61, NaN, Infinity, undefined]) assert.equal(eng.setBaseN(bad).length, 0)
  assert.equal(eng.getState().fadedN, 20)
  eng.setBaseN(5)
  const s = eng.getState()
  assert.deepEqual([s.baseN, s.fadedN, s.lookStreak, s.secondsSinceLook], [5, 5, 0, 0])
  eng.setTestN(3)
  assert.equal(eng.getState().currentN, 3, "the labelled test setting still wins")
})

// ---------- setup, test N, robustness ----------
test("the look right after setup is the carer's: five setups in a row do not lengthen the wait", () => {
  const {eng, clock} = fresh()
  let looks = 0
  for (let i = 0; i < 5; i++) {
    run(eng, clock, 3, markA, MARKS_A, true)
    looks += ofType(run(eng, clock, 1, markA, MARKS_A), "looked").length
  }
  assert.equal(looks, 5)
  assert.equal(eng.getState().fadedN, 10)
  assert.equal(eng.getState().lookStreak, 0)
  const evs = run(eng, clock, 10.5, taskA, MARKS_A)
  assert.equal(ofType(evs, "cueStart").length, 1, "cue after the normal 10 s")
})

test("after setup the wearer's own looks still count: the first is skipped, the next three double the wait", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 3, markA, MARKS_A, true)
  run(eng, clock, 1, markA, MARKS_A)
  for (let i = 1; i <= 3; i++) {
    run(eng, clock, 5, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
    assert.equal(eng.getState().fadedN, i < 3 ? 10 : 20, `look ${i}`)
  }
})

test("setup/drag pauses: no timer, no cue; count resets when setup ends", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 10.5, taskA, MARKS_A)
  assert.equal(eng.getState().cueActive, true)
  let evs = run(eng, clock, 20, taskA, MARKS_A, true)
  assert.equal(ofType(evs, "cueEnd")[0].reason, "setup")
  assert.equal(ofType(evs, "cueStart").length, 0)
  evs = run(eng, clock, 0.1, taskA, MARKS_A)
  assert.ok(eng.getState().secondsSinceLook < 0.2)
})

test("labelled test N: setTestN(3) cues at 3 s; fading scales it", () => {
  const {eng, clock} = fresh()
  eng.setTestN(3)
  const evs = run(eng, clock, 3.5, taskA, MARKS_A)
  const s = ofType(evs, "cueStart")
  assert.equal(s.length, 1)
  assert.ok(Math.abs(s[0].t - 3) < 0.1)
  eng.setTestN(null)
  assert.equal(eng.getState().testN, null)
})

test("dt robustness: NaN/negative ignored, huge dt clamped to 0.5 s", () => {
  const {eng} = fresh()
  eng.update(NaN, taskA(), MARKS_A)
  eng.update(-1, taskA(), MARKS_A)
  assert.equal(eng.getState().secondsSinceLook, 0)
  eng.update(100, taskA(), MARKS_A)
  assert.ok(eng.getState().secondsSinceLook <= 0.5 + 1e-9)
})

test("teleport (pose jump) is not movement", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 2, taskA, MARKS_A)
  const jumped = {x: 0, y: 160, z: 220}
  run(eng, clock, 0.2, () => lookAt(jumped, A_GAZE), MARKS_A)
  assert.equal(eng.getState().timerRunning, true)
})

test("nearest mark armed; marks are read fresh each update (drag moves it)", () => {
  const {eng, clock} = fresh()
  const marks = [
    {id: "A", pos: A_MARK},
    {id: "M3", pos: {x: 200, y: 100, z: 600}}
  ]
  run(eng, clock, 0.5, taskA, marks)
  assert.equal(eng.getState().armedMarkId, "A")
  marks[1] = {id: "M3", pos: {x: 0, y: 100, z: 260}}
  run(eng, clock, 0.1, taskA, marks)
  assert.equal(eng.getState().armedMarkId, "M3")
})

test("bead travel: ease-out, ends at 15 deg off axis with zero brightness", () => {
  const depth = 100
  const end = beadTravel(1, 15, depth)
  assert.ok(Math.abs(Math.atan2(end.distanceCm, depth) * 180 / Math.PI - 15) < 1e-6)
  assert.equal(end.brightness, 0)
  assert.equal(beadTravel(0, 15, depth).distanceCm, 0)
  assert.equal(beadTravel(0.3, 15, depth).brightness, 1)
  // ease-out: more than half the distance in the first third of the time
  assert.ok(beadTravel(1 / 3, 15, depth).distanceCm > 0.5 * end.distanceCm)
  // monotonic distance, clamped outside 0..1
  let prev = -1
  for (let u = 0; u <= 1.0001; u += 0.05) {
    const d = beadTravel(u, 15, depth).distanceCm
    assert.ok(d >= prev)
    prev = d
  }
  assert.equal(beadTravel(2, 15, depth).distanceCm, end.distanceCm)
})

test("level gaze at the standing pose keeps the timer running (zonePitchDeg 35)", () => {
  const {eng, clock} = fresh()
  assert.equal(eng.getConfig().zonePitchDeg, 35)
  const level = () => ({pos: A_HEAD, dir: {x: 0, y: 0, z: 1}, right: {x: -1, y: 0, z: 0}})
  run(eng, clock, 2, level, MARKS_A)
  const s = eng.getState()
  assert.ok(s.pitchDeltaDeg > 25 && s.pitchDeltaDeg <= 35, "level gaze pitch delta " + s.pitchDeltaDeg)
  assert.equal(s.timerRunning, true)
  // Looking far down at the floor still pauses.
  const floor = fresh()
  run(floor.eng, floor.clock, 2, () => lookAt(A_HEAD, {x: -37, y: -60, z: 260}), MARKS_A)
  assert.equal(floor.eng.getState().reasonPaused, "pitchOutOfZone")
})

test("setup idle timeout: ends 10 s after the last drop/press while no mark is held", () => {
  const t = new SetupIdleTimer(10)
  assert.equal(t.update(1, false), false, "inactive until touched")
  t.touch()
  let fired = -1
  let held = false
  for (let i = 1; i <= 30 * 25; i++) {
    const time = i / 30
    held = time >= 3 && time < 8 // a mark is held from 3 s to 8 s
    if (Math.abs(time - 8) < 1e-9) t.touch() // drop at 8 s
    if (t.update(1 / 30, held)) {
      fired = time
      break
    }
  }
  assert.ok(Math.abs(fired - 18) < 0.05, "fired at " + fired)
  assert.equal(t.isActive(), false)
  assert.equal(t.update(20, false), false, "fires once")
})

test("criterion 3 margin: defaults lookHoldS 0.25 + clearFadeS 0.15 clear well inside 0.5 s", () => {
  assert.equal(DEFAULT_CUE_CONFIG.lookHoldS, 0.25)
  assert.equal(DEFAULT_CUE_CONFIG.clearFadeS, 0.15)
  const {eng, clock} = fresh()
  run(eng, clock, 10.5, taskA, MARKS_A)
  assert.equal(eng.getState().cueActive, true)
  const turn = clock.t
  const evs = run(eng, clock, 0.5, markA, MARKS_A)
  const end = ofType(evs, "cueEnd")[0]
  assert.equal(end.reason, "look")
  const gone = end.t - turn + DEFAULT_CUE_CONFIG.clearFadeS
  assert.ok(gone <= 0.42, "visuals gone " + gone.toFixed(3) + " s after the turn")
})

test("N cap never below base N: doubling never shortens N", () => {
  const {eng, clock} = fresh({baseNSeconds: 50, nFloorSeconds: 50, nCapSeconds: 40})
  for (let i = 0; i < 6; i++) {
    run(eng, clock, 2, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
  }
  assert.equal(eng.getState().fadedN, 50)
  assert.ok(eng.getState().currentN >= 50)
})

test("reset() during a cue emits cueEnd 'reset' and clears state", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 10.5, taskA, MARKS_A)
  assert.equal(eng.getState().cueActive, true)
  const evs = eng.reset()
  assert.equal(evs.length, 1)
  assert.equal(evs[0].type, "cueEnd")
  assert.equal(evs[0].reason, "reset")
  assert.equal(eng.getState().cueActive, false)
  assert.equal(eng.getState().fadedN, 10)
  assert.deepEqual(eng.reset(), [], "no event when no cue is active")
})

// ---------- armed mark: nearest, held by a switch margin (test audit 2026-12-06, check 3) ----------
// Shelf pose in world cm, the numbers of the LEAF scenarios: head, task gaze, default mark A.
// At this pose right = -x, so +x is the wearer's left.
const S_HEAD = {x: -3.5, y: -21, z: -90}
const S_TASK = {x: -3.5, y: -86, z: -8}
const S_MARK = {x: 83, y: -81, z: -10} // 117.8 cm from S_HEAD on the floor plane
const hDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const shelfTask = () => lookAt(S_HEAD, S_TASK)
/** A mark straight in front of S_HEAD at floor-plane distance d, 15 cm below the head (where Add mark puts one). */
const ahead = (d) => ({x: S_HEAD.x, y: S_HEAD.y - 15, z: S_HEAD.z + d})
/** Mark A's bearing from S_HEAD, at floor-plane distance d. */
const onBearingOfA = (d) => {
  const k = d / hDist(S_HEAD, S_MARK)
  return {x: S_HEAD.x + (S_MARK.x - S_HEAD.x) * k, y: S_MARK.y, z: S_HEAD.z + (S_MARK.z - S_HEAD.z) * k}
}
// Audit recipe: two marks at nearly the same distance (about 114 cm), both left of the look and
// inside the task zone. The head looks +z and steps between x = -2.3 and x = -0.3 every 0.5 s.
const BISECTOR_MARKS = [
  {id: "M1", pos: {x: 80, y: -79, z: -10}},
  {id: "M2", pos: {x: 106, y: -79, z: -51.4}}
]
const swayX = (t) => (Math.floor(t / 0.5 + 1e-9) % 2 === 0 ? -2.3 : -0.3)
const swayHead = (t) => ({pos: {x: swayX(t), y: -21, z: -90}, dir: {x: 0, y: 0, z: 1}, right: {x: -1, y: 0, z: 0}})

test("armed mark at a bisector: a 2 cm head sway keeps one armed mark; the cue fires at N = 10 s", () => {
  // The sway does cross the bisector: a different mark is the nearest at each end, by less than 1 cm.
  const gap = (x) => hDist({x, z: -90}, BISECTOR_MARKS[0].pos) - hDist({x, z: -90}, BISECTOR_MARKS[1].pos)
  assert.ok(gap(-2.3) < 0 && gap(-2.3) > -1, "M1 nearer at x -2.3: " + gap(-2.3))
  assert.ok(gap(-0.3) > 0 && gap(-0.3) < 1, "M2 nearer at x -0.3: " + gap(-0.3))
  const {eng, clock} = fresh()
  const evs = run(eng, clock, 15, swayHead, BISECTOR_MARKS)
  const armed = ofType(evs, "armedChanged")
  assert.equal(armed.length, 1, "armed mark changed " + armed.length + " times in 15 s (1 = the first arming)")
  const starts = ofType(evs, "cueStart")
  assert.equal(starts.length, 1, "cueStart count in 15 s; secondsSinceLook " + eng.getState().secondsSinceLook.toFixed(2))
  assert.ok(Math.abs(starts[0].t - 10) <= DT + 1e-9, "cue at " + starts[0].t.toFixed(3) + " s, expected 10 s within one step")
  assert.equal(starts[0].markId, armed[0].markId, "the cue belongs to the armed mark")
})

test("armed-mark switch margin: default 10 cm; 0 gives the plain nearest rule; a bad value gives the default", () => {
  assert.equal(DEFAULT_CUE_CONFIG.armSwitchMarginCm, 10)
  const swaps = (cfg) => {
    const {eng, clock} = fresh(cfg)
    const evs = run(eng, clock, 15, swayHead, BISECTOR_MARKS)
    return {armed: ofType(evs, "armedChanged").length, cues: ofType(evs, "cueStart").length}
  }
  // Margin 0 is the rule before the fix: the armed mark swaps every 0.5 s (the first arming plus
  // 30 swaps in 15 s) and no cue fires.
  assert.deepEqual(swaps({armSwitchMarginCm: 0}), {armed: 31, cues: 0})
  for (const bad of [undefined, NaN, -5, "10"]) {
    assert.deepEqual(swaps({armSwitchMarginCm: bad}), {armed: 1, cues: 1}, "margin " + String(bad))
  }
})

test("armed-mark switch margin: nearer by 9 cm keeps the armed mark and its count; nearer by 11 cm switches in one update", () => {
  const dA = hDist(S_HEAD, S_MARK)
  assert.ok(Math.abs(dA - 117.8) < 0.1)
  const marks = [{id: "A", pos: S_MARK}, {id: "M3", pos: ahead(dA + 25)}]
  const {eng, clock} = fresh()
  run(eng, clock, 4, shelfTask, marks)
  assert.equal(eng.getState().armedMarkId, "A")
  // M3 comes nearer than A by 9 cm: A stays armed and its count runs on.
  marks[1] = {id: "M3", pos: ahead(dA - 9)}
  let evs = run(eng, clock, 2, shelfTask, marks)
  assert.equal(ofType(evs, "armedChanged").length, 0, "nearer by 9 cm must not switch")
  assert.equal(eng.getState().armedMarkId, "A")
  assert.ok(Math.abs(eng.getState().secondsSinceLook - 6) < 1e-6, "count kept: " + eng.getState().secondsSinceLook)
  // Nearer by 11 cm: M3 takes over in ONE update and the count restarts.
  marks[1] = {id: "M3", pos: ahead(dA - 11)}
  evs = eng.update(DT, shelfTask(), marks)
  assert.deepEqual(ofType(evs, "armedChanged").map((e) => e.markId), ["M3"])
  assert.equal(eng.getState().armedMarkId, "M3")
  assert.ok(eng.getState().secondsSinceLook <= DT + 1e-9, "count restarted: " + eng.getState().secondsSinceLook)
  // The same margin holds the other way: A wins back only when it is nearer by more than 10 cm.
  marks[1] = {id: "M3", pos: ahead(dA + 9)}
  evs = run(eng, clock, 1, shelfTask, marks)
  assert.equal(ofType(evs, "armedChanged").length, 0, "A nearer by 9 cm must not switch back")
  marks[1] = {id: "M3", pos: ahead(dA + 11)}
  evs = eng.update(DT, shelfTask(), marks)
  assert.deepEqual(ofType(evs, "armedChanged").map((e) => e.markId), ["A"])
})

test("held armed mark: the look rule and the readout use the armed mark, not the nearer one", () => {
  const dA = hDist(S_HEAD, S_MARK)
  const m3 = ahead(dA - 5)
  const marks = [{id: "A", pos: S_MARK}]
  const {eng, clock} = fresh()
  run(eng, clock, 2, shelfTask, marks)
  marks.push({id: "M3", pos: m3}) // nearer by 5 cm: A stays armed
  // A look at the nearer, unarmed mark is not a look.
  let evs = run(eng, clock, 1, () => lookAt(S_HEAD, m3), marks)
  assert.equal(ofType(evs, "looked").length, 0, "look at the unarmed mark counted")
  assert.equal(eng.getState().armedMarkId, "A")
  assert.equal(eng.getState().lookingAtMark, false)
  assert.ok(Math.abs(eng.getState().distanceCm - dA) < 1e-6, "distanceCm is the armed mark's: " + eng.getState().distanceCm)
  // A look at the armed mark is a look.
  evs = run(eng, clock, 0.5, () => lookAt(S_HEAD, S_MARK), marks)
  assert.deepEqual(ofType(evs, "looked").map((e) => e.markId), ["A"])
  assert.ok(eng.getState().lookAngleDeg < 1, "lookAngleDeg is measured to the armed mark")
})

test("clear switch in one update: Add mark at 85 cm takes over from the mark at 118 cm; the count restarts", () => {
  const marks = [{id: "A", pos: S_MARK}]
  const {eng, clock} = fresh()
  run(eng, clock, 10.5, shelfTask, marks)
  assert.equal(eng.getState().cueActive, true, "cue on A before Add mark")
  // The spot LEAF C5 logs for the added mark M3: 85 cm in front of the head.
  const m3 = {x: -3.5, y: -36, z: -5}
  assert.ok(Math.abs(hDist(S_HEAD, m3) - 85) < 1e-9 && Math.abs(hDist(S_HEAD, S_MARK) - 117.8) < 0.1)
  marks.push({id: "M3", pos: m3})
  const tSwitch = clock.t + DT
  const evs = run(eng, clock, DT, shelfTask, marks) // one update
  // A change of the armed mark ends the running cue (reason reset) and restarts the count.
  assert.deepEqual(evs.map((e) => e.type + ":" + (e.reason ?? e.markId)), ["cueEnd:reset", "armedChanged:M3"])
  const s = eng.getState()
  assert.equal(s.armedMarkId, "M3")
  assert.equal(s.cueActive, false)
  assert.ok(s.secondsSinceLook <= DT + 1e-9, "count restarted: " + s.secondsSinceLook)
  // The new armed mark then gets a full N of its own.
  const starts = ofType(run(eng, clock, 10.5, shelfTask, marks), "cueStart")
  assert.equal(starts.length, 1)
  assert.equal(starts[0].markId, "M3")
  assert.ok(Math.abs(starts[0].t - tSwitch - 10) <= DT + 1e-9, "cue on M3 " + (starts[0].t - tSwitch).toFixed(3) + " s after the switch")
})

test("clear switch in one update: the armed mark is removed, or is beyond the 1.5 m range (no margin then)", () => {
  const head = shelfTask
  // Removed: the nearest of the marks that are left is armed at once.
  let marks = [{id: "A", pos: S_MARK}, {id: "M3", pos: ahead(125)}]
  const a = fresh()
  run(a.eng, a.clock, 1, head, marks)
  assert.equal(a.eng.getState().armedMarkId, "A")
  marks = [marks[1]]
  assert.deepEqual(ofType(a.eng.update(DT, head(), marks), "armedChanged").map((e) => e.markId), ["M3"])
  // Beyond range: A goes to 152 cm while M3 is at 149 cm. M3 is nearer by 3 cm only (less than the
  // margin), and still takes over in one update, because a mark beyond range holds nothing.
  marks = [{id: "A", pos: onBearingOfA(148)}, {id: "M3", pos: ahead(170)}]
  const b = fresh()
  run(b.eng, b.clock, 1, head, marks)
  assert.equal(b.eng.getState().armedMarkId, "A")
  marks[0] = {id: "A", pos: onBearingOfA(152)}
  marks[1] = {id: "M3", pos: ahead(149)}
  assert.ok(Math.abs(hDist(S_HEAD, marks[0].pos) - 152) < 1e-9)
  assert.deepEqual(ofType(b.eng.update(DT, head(), marks), "armedChanged").map((e) => e.markId), ["M3"])
  assert.notEqual(b.eng.getState().reasonPaused, "outOfRange")
})

test("walking from one task to the other (default marks, 3.1 m apart): the armed mark is the nearest at every step", () => {
  // Default scene: shelf mark A and table mark B are 312.8 cm apart, so no spot is in range of both.
  // The rule is then the plain nearest rule at every step of the walk.
  const far = [{id: "A", pos: S_MARK}, {id: "B", pos: {x: -15, y: -142.8, z: -307}}]
  assert.ok(hDist(far[0].pos, far[1].pos) > 2 * DEFAULT_CUE_CONFIG.armRangeCm)
  const w = fresh()
  let changes = 0
  for (let i = 1; i <= 90; i++) {
    const pos = {x: -3.5, y: -21, z: -90 - (80 * i) / 30} // 80 cm/s toward the table
    changes += ofType(w.eng.update(DT, lookAt(pos, far[1].pos), far), "armedChanged").length
    const nearest = hDist(pos, far[0].pos) <= hDist(pos, far[1].pos) ? "A" : "B"
    assert.equal(w.eng.getState().armedMarkId, nearest, "step " + i + ": armed is not the nearest mark")
  }
  assert.equal(changes, 2, "first arming plus one switch")
})

test("walking between two tasks 2 m apart: one switch, in the first update past the margin", () => {
  // Both marks are in range near the middle. The switch comes in the first update in which the
  // other mark is nearer by more than the margin (about 5 cm of walk past the bisector).
  const near = [{id: "L", pos: {x: 0, y: 0, z: 0}}, {id: "R", pos: {x: 200, y: 0, z: 0}}]
  const n = fresh()
  const switches = []
  let firstOver = null
  for (let i = 1; i <= 120; i++) {
    const pos = {x: 40 + i, y: 60, z: -30} // 30 cm/s from L toward R
    const over = hDist(pos, near[0].pos) - hDist(pos, near[1].pos) > DEFAULT_CUE_CONFIG.armSwitchMarginCm
    if (over && firstOver === null) firstOver = i
    for (const e of ofType(n.eng.update(DT, lookAt(pos, {x: pos.x, y: 0, z: 60}), near), "armedChanged")) switches.push(e.markId + "@" + i)
  }
  assert.deepEqual(switches, ["L@1", "R@" + firstOver])
  assert.ok(firstOver !== null && 40 + firstOver - 100 < 7, "switch " + (40 + firstOver - 100) + " cm past the bisector")
})

test("one cue from 40 s halves to 20 s, not lower", () => {
  const {eng, clock} = fresh()
  for (let i = 0; i < 12; i++) {
    run(eng, clock, 2, taskA, MARKS_A)
    run(eng, clock, 0.5, markA, MARKS_A)
  }
  assert.equal(eng.getState().fadedN, 40)
  run(eng, clock, 41, taskA, MARKS_A)
  assert.equal(eng.getState().fadedN, 20)
})

test("after walking, the timer starts only once still for 1 s", () => {
  const {eng, clock} = fresh()
  const moving = (t) => lookAt({x: A_HEAD.x, y: A_HEAD.y + 5 * Math.sin(t * 2 * Math.PI * 5), z: A_HEAD.z}, A_GAZE)
  run(eng, clock, 2, moving, MARKS_A)
  assert.equal(eng.getState().reasonPaused, "moving")
  run(eng, clock, 1.2, taskA, MARKS_A)
  const mid = eng.getState()
  assert.equal(mid.timerRunning, false, "1.2 s after stopping: stillSeconds " + mid.stillSeconds)
  run(eng, clock, 0.2, taskA, MARKS_A)
  const late = eng.getState()
  assert.equal(late.timerRunning, true, "1.4 s after stopping: stillSeconds " + late.stillSeconds)
})

test("setBaseN during a running cue ends it with reason reset; the next look is unprompted", () => {
  const {eng, clock} = fresh()
  run(eng, clock, 10.5, taskA, MARKS_A)
  assert.equal(eng.getState().cueActive, true)
  const evs = eng.setBaseN(15)
  assert.deepEqual(ofType(evs, "cueEnd").map((e) => e.reason), ["reset"])
  assert.equal(eng.getState().cueActive, false)
  const looks = ofType(run(eng, clock, 1, markA, MARKS_A), "looked")
  assert.deepEqual(looks.map((e) => e.prompted), [false])
  assert.equal(eng.getState().lookStreak, 1)
})

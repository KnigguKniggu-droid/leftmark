// Stress / property tests of CueEngine (Assets/Scripts/LeftmarkCueLogic.ts).
// Run: node --test tests/LeftmarkCueLogic.stress.test.mjs
// Seeded random head motion, random frame times, degenerate inputs. Each run checks
// invariants that must hold for ANY input, not one scripted scene:
//  I1 update() never throws; getState() numbers are finite (or null).
//  I2 chime and beadPulse happen only inside a cue (criterion 1: nothing outside a cue).
//  I3 cueStart / cueEnd alternate; one cue at a time.
//  I4 at most maxChimes chimes per cue.
//  I5 a prompted look during a cue ends the cue within 0.5 s (brief: clear within 0.5 s).
//  I6 no cueStart while paused (setup active).
// Two marks (armedSession, test audit 2026-12-06 check 3):
//  I7 the armed mark changes from a mark that is still present and within range ONLY to a mark
//     that is nearer by more than the switch margin (10 cm). No change during setup.
//  I8 the armed mark is in the list; no other mark is nearer than it by more than the margin; an
//     armed mark beyond range is the nearest mark; cue events belong to the armed mark.
//  I9 no starvation: two marks at the same distance and a head sway up to 2 cm still give the
//     cue at N (each swap of the armed mark restarts the count).

import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, "..", "Assets", "Scripts")
const out = mkdtempSync(join(tmpdir(), "leftmark-stress-"))
for (const name of ["LeftmarkGeometry", "LeftmarkCueLogic"]) {
  let js = stripTypeScriptTypes(readFileSync(join(src, name + ".ts"), "utf8"), {mode: "strip"})
  js = js.replace(/from\s+"\.\/(Leftmark\w+)"/g, 'from "./$1.mjs"')
  writeFileSync(join(out, name + ".mjs"), js)
}
const {CueEngine, DEFAULT_CUE_CONFIG} = await import(pathToFileURL(join(out, "LeftmarkCueLogic.mjs")).href)

// ---------- helpers ----------
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const sub = (a, b) => ({x: a.x - b.x, y: a.y - b.y, z: a.z - b.z})
const len = (a) => Math.hypot(a.x, a.y, a.z)
const norm = (a) => {
  const l = len(a)
  return l > 1e-9 ? {x: a.x / l, y: a.y / l, z: a.z / l} : {x: 0, y: 0, z: 0}
}
const cross = (a, b) => ({x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x})
const UP = {x: 0, y: 1, z: 0}
const head = (pos, target) => {
  const dir = norm(sub(target, pos))
  return {pos, dir, right: norm(cross(dir, UP))}
}
const angleDeg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180) / Math.PI

// Stage A in world cm (shelf): wearer, task, mark.
const A_HEAD = {x: -3.5, y: -21, z: -90}
const A_TASK = {x: -3.5, y: -86, z: -8}
const A_MARK = {x: 83, y: -81, z: -10}
const MAX_CHIMES = DEFAULT_CUE_CONFIG.maxChimes ?? 3
const LOOK_DEG = DEFAULT_CUE_CONFIG.lookAngleDeg ?? 10

function checkState(s, where) {
  for (const [k, v] of Object.entries(s)) {
    if (typeof v === "number") assert.ok(Number.isFinite(v), `${where}: state.${k} = ${v}`)
  }
}

/**
 * One random session. Behaviour switches every 0.5-12 s between: task gaze, mark gaze,
 * turned right, walk away, setup pause, look at floor. Frame time varies 5-100 ms with
 * rare stalls (0, 0.5 s, 5 s).
 */
function session(seed, seconds) {
  const r = rng(seed)
  const eng = new CueEngine()
  const marks = [{id: "A", pos: A_MARK}]
  let t = 0
  let mode = "task"
  let modeEnd = 0
  let inCue = false
  let chimes = 0
  let promptedLookAt = null
  const stats = {cues: 0, chimes: 0, looks: 0, clears: []}
  while (t < seconds) {
    if (t >= modeEnd) {
      const p = r()
      mode = p < 0.45 ? "task" : p < 0.6 ? "mark" : p < 0.72 ? "right" : p < 0.82 ? "away" : p < 0.9 ? "setup" : "floor"
      modeEnd = t + 0.5 + r() * 11.5
    }
    let dt = 0.005 + r() * 0.095
    const q = r()
    if (q < 0.002) dt = 0
    else if (q < 0.003) dt = 0.5
    else if (q < 0.0035) dt = 5
    t += dt
    const jitter = () => (r() - 0.5) * 4
    let h
    switch (mode) {
      case "task": h = head(A_HEAD, {x: A_TASK.x + jitter(), y: A_TASK.y + jitter(), z: A_TASK.z}); break
      case "mark": h = head(A_HEAD, {x: A_MARK.x + jitter() * 0.5, y: A_MARK.y + jitter(), z: A_MARK.z}); break
      case "right": h = head(A_HEAD, {x: -120, y: -40, z: -10}); break
      case "away": h = head({x: A_HEAD.x - 60, y: -21, z: -260}, {x: 0, y: -21, z: -400}); break
      case "floor": h = head(A_HEAD, {x: A_HEAD.x, y: -181, z: A_HEAD.z + 20}); break
      default: h = head(A_HEAD, A_TASK)
    }
    const paused = mode === "setup"
    let evs
    assert.doesNotThrow(() => { evs = eng.update(dt, h, marks, paused) }, `seed ${seed} t=${t.toFixed(2)}`)
    const looking = angleDeg(h.dir, norm(sub(A_MARK, h.pos))) < LOOK_DEG
    if (inCue && looking && promptedLookAt === null) promptedLookAt = t
    for (const e of evs) {
      const where = `seed ${seed} t=${t.toFixed(2)} ${e.type}`
      if (e.type === "cueStart") {
        assert.equal(inCue, false, where + ": cueStart during a cue")
        assert.equal(paused, false, where + ": cueStart while paused")
        inCue = true; chimes = 0; promptedLookAt = looking ? t : null; stats.cues++
      } else if (e.type === "cueEnd") {
        assert.equal(inCue, true, where + ": cueEnd without a cue")
        if (e.reason === "look" && promptedLookAt !== null) stats.clears.push(t - promptedLookAt)
        inCue = false; promptedLookAt = null
      } else if (e.type === "chime") {
        assert.equal(inCue, true, where + ": chime outside a cue")
        chimes++; stats.chimes++
        assert.ok(chimes <= MAX_CHIMES, where + `: chime ${chimes} > ${MAX_CHIMES}`)
      } else if (e.type === "beadPulse") {
        assert.equal(inCue, true, where + ": bead outside a cue")
      } else if (e.type === "looked") {
        stats.looks++
      }
    }
    // I5: a look held through a cue must end it within 0.5 s (only while the look persists
    // and no stall frame intervenes).
    if (inCue && promptedLookAt !== null && looking && dt < 0.2) {
      assert.ok(t - promptedLookAt <= 0.5 + 0.1, `seed ${seed} t=${t.toFixed(2)}: cue still on ${(t - promptedLookAt).toFixed(2)} s after the look`)
    }
    if (!looking) promptedLookAt = inCue ? null : promptedLookAt
    checkState(eng.getState(), `seed ${seed} t=${t.toFixed(2)}`)
  }
  return stats
}

test("stress: 200 random 3-minute sessions keep all invariants", () => {
  const total = {cues: 0, chimes: 0, looks: 0, clears: []}
  for (let seed = 1; seed <= 200; seed++) {
    const s = session(seed, 180)
    total.cues += s.cues; total.chimes += s.chimes; total.looks += s.looks; total.clears.push(...s.clears)
  }
  // The random walk must actually exercise the engine, or the invariants prove nothing.
  assert.ok(total.cues > 200, "too few cues: " + total.cues)
  assert.ok(total.looks > 200, "too few looks: " + total.looks)
  const maxClear = total.clears.length ? Math.max(...total.clears) : 0
  console.log(`stress totals: cues=${total.cues} chimes=${total.chimes} looks=${total.looks} lookClears=${total.clears.length} maxClearS=${maxClear.toFixed(3)}`)
})

// ---------- two marks: which mark is armed (I7, I8, I9) ----------
const RANGE_CM = DEFAULT_CUE_CONFIG.armRangeCm ?? 150
// The margin the rule must keep. The fallback is the design value, NOT 0: on an engine without
// the margin (plain nearest rule) I7 is then still checked against 10 cm, and fails.
const MARGIN_CM = DEFAULT_CUE_CONFIG.armSwitchMarginCm ?? 10
const TABLE_MARK = {x: -15, y: -142.8, z: -307}
const EPS = 1e-6
const hDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

/**
 * One random two-mark session. M1 stays on the shelf. Every 2-10 s the "carer" moves M2: onto the
 * bisector (same distance from the shelf head as M1, within 1 cm, any bearing), 85 cm in front
 * (Add mark), to the table (the other task), or away (removed; rarely both marks are removed).
 * The head sways up to 2 cm at the shelf, walks to the table and back, jumps to a random spot, or
 * setup is open. Frame times as in session(). Checks I7 and I8 on every update.
 */
function armedSession(seed, seconds) {
  const r = rng(seed)
  const eng = new CueEngine()
  const m1 = {id: "M1", pos: A_MARK}
  let marks = [m1]
  let t = 0
  let mode = "sway"
  let modeEnd = 0
  let m2End = 0
  let walkT0 = 0
  let jumpPos = A_HEAD
  let f = [0.5, 0.5]
  let ph = [0, 0]
  let inCue = false
  const stats = {updates: 0, marginSwitches: 0, releases: 0, heldFrames: 0, cues: 0}
  while (t < seconds) {
    if (t >= m2End) {
      const p = r()
      if (p < 0.45) {
        const d = hDist(A_HEAD, A_MARK) + (r() - 0.5) * 2
        const b = r() * 2 * Math.PI
        marks = [m1, {id: "M2", pos: {x: A_HEAD.x + d * Math.sin(b), y: -81, z: A_HEAD.z + d * Math.cos(b)}}]
      } else if (p < 0.65) marks = [m1, {id: "M2", pos: {x: A_HEAD.x, y: -36, z: A_HEAD.z + 85}}]
      else if (p < 0.85) marks = [m1, {id: "M2", pos: TABLE_MARK}]
      else if (p < 0.97) marks = [m1]
      else marks = []
      m2End = t + 2 + r() * 8
    }
    if (t >= modeEnd) {
      const p = r()
      mode = p < 0.6 ? "sway" : p < 0.75 ? "walk" : p < 0.9 ? "jump" : "setup"
      modeEnd = t + 1 + r() * 9
      walkT0 = t
      jumpPos = {x: -150 + r() * 300, y: -21, z: -350 + r() * 400}
      f = [0.2 + r() * 0.6, 0.2 + r() * 0.6]
      ph = [r() * 2 * Math.PI, r() * 2 * Math.PI]
    }
    let dt = 0.005 + r() * 0.095
    const q = r()
    if (q < 0.002) dt = 0
    else if (q < 0.003) dt = 0.5
    else if (q < 0.0035) dt = 5
    t += dt
    let pos
    if (mode === "walk") {
      // To the table seat and back at 60 cm/s.
      const s = ((t - walkT0) * 60) % 340
      pos = {x: A_HEAD.x, y: A_HEAD.y, z: A_HEAD.z - (s < 170 ? s : 340 - s)}
    } else if (mode === "jump") {
      pos = jumpPos
    } else {
      pos = {
        x: A_HEAD.x + 2 * Math.sin(2 * Math.PI * f[0] * t + ph[0]),
        y: A_HEAD.y,
        z: A_HEAD.z + 2 * Math.sin(2 * Math.PI * f[1] * t + ph[1])
      }
    }
    const paused = mode === "setup"
    const where = `seed ${seed} t=${t.toFixed(2)}`
    const before = eng.getState().armedMarkId
    let evs
    assert.doesNotThrow(() => { evs = eng.update(dt, head(pos, A_TASK), marks, paused) }, where)
    const after = eng.getState().armedMarkId
    stats.updates++
    const changed = evs.filter((e) => e.type === "armedChanged")
    assert.equal(changed.length, before === after ? 0 : 1, where + ": armedChanged events " + changed.length + " for " + before + " -> " + after)
    for (const e of evs) {
      if (e.type === "cueStart") {
        assert.equal(inCue, false, where + ": cueStart during a cue")
        inCue = true; stats.cues++
      } else if (e.type === "cueEnd") {
        assert.equal(inCue, true, where + ": cueEnd without a cue")
        inCue = false
      } else if (e.type === "chime" || e.type === "beadPulse") {
        assert.equal(inCue, true, where + ": " + e.type + " outside a cue")
      }
      if (e.type === "cueStart" || e.type === "chime" || e.type === "beadPulse") {
        assert.equal(e.markId, after, where + ": I8 " + e.type + " for a mark that is not armed")
      }
    }
    checkState(eng.getState(), where)
    if (paused) {
      assert.equal(after, before, where + ": I7 armed mark changed during setup")
      continue
    }
    if (marks.length === 0) {
      assert.equal(after, null, where + ": I8 armed mark with an empty list")
      continue
    }
    const dist = new Map(marks.map((m) => [m.id, hDist(pos, m.pos)]))
    const nearestCm = Math.min(...dist.values())
    assert.ok(after !== null && dist.has(after), where + ": I8 armed mark " + after + " is not in the list")
    const lag = dist.get(after) - nearestCm
    if (changed.length === 1) {
      assert.equal(changed[0].markId, after, where + ": armedChanged names " + changed[0].markId)
      if (before !== null && dist.has(before) && dist.get(before) <= RANGE_CM) {
        const gain = dist.get(before) - dist.get(after)
        assert.ok(gain > MARGIN_CM - EPS, `${where}: I7 armed ${before} -> ${after}, nearer by only ${gain.toFixed(2)} cm (margin ${MARGIN_CM} cm)`)
        stats.marginSwitches++
      } else {
        // No armed mark before, or it was removed or beyond range: the nearest mark is armed.
        assert.ok(lag <= EPS, `${where}: I7 release ${before} -> ${after}, but ${after} is not the nearest (${lag.toFixed(2)} cm)`)
        stats.releases++
      }
    }
    assert.ok(lag <= MARGIN_CM + EPS, `${where}: I8 another mark is nearer than the armed mark by ${lag.toFixed(2)} cm`)
    if (dist.get(after) > RANGE_CM) assert.ok(lag <= EPS, `${where}: I8 armed mark beyond range and ${lag.toFixed(2)} cm behind the nearest`)
    if (lag > EPS) stats.heldFrames++
  }
  return stats
}

test("stress I7/I8: 100 random two-mark sessions; the armed mark changes only for a reason", () => {
  const total = {updates: 0, marginSwitches: 0, releases: 0, heldFrames: 0, cues: 0}
  for (let seed = 1; seed <= 100; seed++) {
    const s = armedSession(seed, 120)
    for (const k of Object.keys(total)) total[k] += s[k]
  }
  console.log(`armed stress totals: updates=${total.updates} marginSwitches=${total.marginSwitches} releases=${total.releases} heldFrames=${total.heldFrames} cues=${total.cues}`)
  // The sessions must exercise each branch of the rule, or the invariants prove nothing.
  assert.ok(total.marginSwitches > 100, "too few switches past the margin: " + total.marginSwitches)
  assert.ok(total.releases > 100, "too few releases (first arming, removed, beyond range): " + total.releases)
  assert.ok(total.heldFrames > 10000, "too few frames with a held armed mark: " + total.heldFrames)
  assert.ok(total.cues > 100, "too few cues: " + total.cues)
})

test("stress I9: two marks at the same distance, head sway up to 2 cm: the cue fires at N in every session", () => {
  const N = DEFAULT_CUE_CONFIG.baseNSeconds ?? 10
  const MAX_DT = 0.05
  let crossed = 0
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed)
    const eng = new CueEngine()
    // Level gaze along +z with right = -x, so +x is the wearer's left. Both marks sit 20 to 60
    // degrees left of the gaze (inside the task zone, outside the look cone), 70 to 130 cm away,
    // at most 21 degrees below the gaze. Their distances differ by 0.5 cm at most.
    const place = (id, d) => {
      const b = ((20 + r() * 40) * Math.PI) / 180
      return {id, pos: {x: d * Math.sin(b), y: -r() * 0.38 * d, z: d * Math.cos(b)}}
    }
    const d1 = 70 + r() * 60
    const marks = [place("M1", d1), place("M2", d1 + (r() - 0.5))]
    const amp = [0.5 + r() * 1.5, 0.5 + r() * 1.5]
    const f = [0.2 + r() * 0.6, 0.2 + r() * 0.6]
    const ph = [r() * 2 * Math.PI, r() * 2 * Math.PI]
    let t = 0
    let cueAt = null
    let changes = 0
    let lastNearest = null
    let swaps = 0
    while (t < N + 2) {
      const dt = 0.01 + r() * (MAX_DT - 0.01)
      t += dt
      const pos = {x: amp[0] * Math.sin(2 * Math.PI * f[0] * t + ph[0]), y: 0, z: amp[1] * Math.sin(2 * Math.PI * f[1] * t + ph[1])}
      const nearest = hDist(pos, marks[0].pos) <= hDist(pos, marks[1].pos) ? "M1" : "M2"
      if (lastNearest !== null && nearest !== lastNearest && t < N) swaps++
      lastNearest = nearest
      for (const e of eng.update(dt, {pos, dir: {x: 0, y: 0, z: 1}, right: {x: -1, y: 0, z: 0}}, marks, false)) {
        if (e.type === "armedChanged") changes++
        else if (e.type === "cueStart" && cueAt === null) cueAt = t
      }
    }
    if (swaps > 0) crossed++
    const where = `seed ${seed} (nearest mark swapped ${swaps} times before N)`
    assert.equal(changes, 1, `${where}: armed mark changed ${changes} times (1 = the first arming)`)
    assert.ok(cueAt !== null && cueAt >= N - EPS && cueAt <= N + MAX_DT + EPS, `${where}: cue at ${cueAt === null ? "never" : cueAt.toFixed(3)} s, expected ${N} s within one step`)
  }
  console.log(`I9: the nearest mark swapped before N in ${crossed} of 200 sessions`)
  // The sway must cross the bisector in many sessions, or the property proves nothing.
  assert.ok(crossed >= 40, "too few sessions cross the bisector: " + crossed)
})

test("degenerate inputs never throw or produce NaN", () => {
  const eng = new CueEngine()
  const marks = [{id: "A", pos: A_MARK}]
  const zero = {x: 0, y: 0, z: 0}
  const cases = [
    ["null head", null, marks, 0.016],
    ["zero dir", {pos: A_HEAD, dir: zero, right: zero}, marks, 0.016],
    ["head at mark", head(A_MARK, A_TASK), marks, 0.016],
    ["looking straight up", {pos: A_HEAD, dir: {x: 0, y: 1, z: 0}, right: {x: 1, y: 0, z: 0}}, marks, 0.016],
    ["no marks", head(A_HEAD, A_TASK), [], 0.016],
    ["two marks same place", head(A_HEAD, A_TASK), [{id: "A", pos: A_MARK}, {id: "B", pos: A_MARK}], 0.016],
    ["dt 0", head(A_HEAD, A_TASK), marks, 0],
    ["dt negative", head(A_HEAD, A_TASK), marks, -1],
    ["dt huge", head(A_HEAD, A_TASK), marks, 3600],
    ["dt NaN", head(A_HEAD, A_TASK), marks, NaN]
  ]
  for (const [name, h, m, dt] of cases) {
    for (let i = 0; i < 60; i++) assert.doesNotThrow(() => eng.update(dt, h, m, false), name)
    checkState(eng.getState(), name)
    // Recovery: normal frames afterwards still produce a finite state.
    for (let i = 0; i < 30; i++) eng.update(1 / 30, head(A_HEAD, A_TASK), marks, false)
    checkState(eng.getState(), name + " (after recovery)")
  }
})

test("marks removed mid-cue end the cue cleanly", () => {
  const eng = new CueEngine()
  const marks = [{id: "A", pos: A_MARK}]
  let started = false
  for (let i = 0; i < 30 * 15 && !started; i++) {
    started = eng.update(1 / 30, head(A_HEAD, A_TASK), marks, false).some((e) => e.type === "cueStart")
  }
  assert.ok(started, "no cue after 15 s of task gaze")
  const after = []
  for (let i = 0; i < 30 * 5; i++) after.push(...eng.update(1 / 30, head(A_HEAD, A_TASK), [], false))
  assert.ok(after.some((e) => e.type === "cueEnd"), "cue did not end when its mark was removed")
  assert.equal(after.filter((e) => e.type === "chime").length, 0, "chime after the mark was removed")
  checkState(eng.getState(), "after mark removal")
})

test("clear: a steady look ends the cue 0.3 s after it starts at 10, 30 and 60 fps (+0.2 s fade = 0.5 s)", () => {
  for (const fps of [10, 30, 60]) {
    const eng = new CueEngine()
    const dt = 1 / fps
    const marks = [{id: "A", pos: A_MARK}]
    let started = false
    for (let i = 0; i < fps * 30 && !started; i++) started = eng.update(dt, head(A_HEAD, A_TASK), marks, false).some((e) => e.type === "cueStart")
    assert.ok(started)
    for (let i = 0; i < Math.round(fps * 1.5); i++) eng.update(dt, head(A_HEAD, A_TASK), marks, false)
    let tEnd = null
    for (let i = 1; i <= fps * 3 && tEnd === null; i++) {
      const ev = eng.update(dt, head(A_HEAD, A_MARK), marks, false).find((e) => e.type === "cueEnd")
      if (ev) { assert.equal(ev.reason, "look"); tEnd = i * dt }
    }
    assert.ok(tEnd !== null && tEnd <= (DEFAULT_CUE_CONFIG.lookHoldS ?? 0.3) + dt + 1e-9, `fps ${fps}: cueEnd at ${tEnd}`)
    assert.ok(tEnd + (DEFAULT_CUE_CONFIG.clearFadeS ?? 0.2) <= 0.5 + dt + 1e-9, `fps ${fps}: clear ${tEnd} + fade > 0.5 s`)
  }
})

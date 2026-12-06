// Angle sweep of the two default marks through the REAL CueEngine (Assets/Scripts/LeftmarkCueLogic.ts).
// Run: node --test tests/LeftmarkAngleSweep.test.mjs   (or: node tests/LeftmarkAngleSweep.test.mjs)
// Node only. Same loader as LeftmarkCueLogic.test.mjs (stripTypeScriptTypes into the OS temp dir, removed at exit).
// Asserts only what devpost/design-brief.md promises ("When things show", "Done criteria" 2, 3, 4).
// Everything else (position sweep, view-angle statistics) is printed as a table, not asserted.
// Scene config (equals the engine defaults today; written out so a default change cannot hide a scene change).
// clearFadeS is read by the caller (the visual fade), not by the engine; it is added by hand in sweep 4.

import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, "..", "Assets", "Scripts")
const out = mkdtempSync(join(tmpdir(), "leftmark-sweep-"))
process.on("exit", () => rmSync(out, {recursive: true, force: true}))
for (const name of ["LeftmarkGeometry", "LeftmarkCueLogic"]) {
  let js = stripTypeScriptTypes(readFileSync(join(src, name + ".ts"), "utf8"), {mode: "strip"})
  js = js.replace(/from\s+"\.\/(Leftmark\w+)"/g, 'from "./$1.mjs"')
  writeFileSync(join(out, name + ".mjs"), js)
}
const {CueEngine} = await import(pathToFileURL(join(out, "LeftmarkCueLogic.mjs")).href)

const SCENE_CFG = {
  baseNSeconds: 10, armRangeCm: 150, stillSpeedCmS: 30, stillHoldS: 1,
  zoneLeftDeg: 5, zoneRightDeg: 75, zonePitchDeg: 35,
  lookAngleDeg: 10, lookReleaseDeg: 12, lookHoldS: 0.25
}
const CLEAR_FADE_S = 0.15
const HALF_VIEW = 18.5
const DT = 1 / 30
const RAD = Math.PI / 180

// ---------- vector helpers (Lens convention: +Y up, right = dir x up) ----------
const sub = (a, b) => ({x: a.x - b.x, y: a.y - b.y, z: a.z - b.z})
const norm = (a) => { const l = Math.hypot(a.x, a.y, a.z); return {x: a.x / l, y: a.y / l, z: a.z / l} }
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => ({x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x})
const UP = {x: 0, y: 1, z: 0}
const sample = (pos, dir) => { const d = norm(dir); return {pos, dir: d, right: norm(cross(d, UP))} }
const lookAt = (pos, target) => sample(pos, sub(target, pos))
const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / RAD
const elev = (d) => Math.atan2(d.y, Math.hypot(d.x, d.z)) / RAD
/** Gaze yawDeg to the RIGHT of the mark's horizontal bearing, elevation = mark elevation + pitchOff. null if past the pole. */
function gazeFromMark(pos, mark, yawDeg, pitchOff) {
  const m = sub(mark, pos)
  const h = Math.hypot(m.x, m.z)
  const mh = {x: m.x / h, y: 0, z: m.z / h}
  const r = norm(cross(mh, UP))
  const a = yawDeg * RAD
  const dh = {x: mh.x * Math.cos(a) + r.x * Math.sin(a), z: mh.z * Math.cos(a) + r.z * Math.sin(a)}
  const el = elev(m) + pitchOff
  if (Math.abs(el) > 89) return null
  const c = Math.cos(el * RAD)
  return sample(pos, {x: dh.x * c, y: Math.sin(el * RAD), z: dh.z * c})
}

// ---------- world (cm, y up) ----------
const MARK_A = {id: "A", pos: {x: 83, y: -96 + 15, z: -10}}
const MARK_B = {id: "B", pos: {x: -22, y: -144.4 + 12, z: -290}}
const MARKS = [MARK_A, MARK_B]
const POSES = [
  {name: "shelf", head: {x: 14, y: -21, z: -90}, gaze: {x: -3.5, y: -86, z: -8}, mark: MARK_A},
  {name: "table", head: {x: 24, y: -66, z: -190}, gaze: {x: 33, y: -144.4, z: -295}, mark: MARK_B}
]

/** Simulate; headFn(t) gives the sample. Returns first cueStart time and all timed events. */
function sim(headFn, seconds, {stopOnCue = true, eng = new CueEngine(SCENE_CFG), t0 = 0} = {}) {
  const evs = []
  let tCue = null
  const steps = Math.round(seconds / DT)
  for (let i = 1; i <= steps; i++) {
    const t = t0 + i * DT
    for (const e of eng.update(DT, headFn(t), MARKS, false)) {
      evs.push({...e, t})
      if (e.type === "cueStart" && tCue === null) tCue = t
    }
    if (stopOnCue && tCue !== null) break
  }
  return {eng, evs, tCue}
}
const fixed = (s) => () => s
const inWindow = (t) => t !== null && Math.abs(t - 10) <= 0.5

// ---------- sweep 1: yaw x pitch ----------
const YAWS = []; for (let y = -60; y <= 90; y += 5) YAWS.push(y)
const PITCHES = []; for (let p = -50; p <= 50; p += 5) PITCHES.push(p)
const near = (v, c) => Math.abs(v - c) < 1e-6
const sweep1 = POSES.map((pose) => {
  const cells = []
  for (const pitch of PITCHES) for (const yaw of YAWS) {
    const g = gazeFromMark(pose.head, pose.mark.pos, yaw, pitch)
    if (!g) continue
    const ang = angleDeg(g.dir, sub(pose.mark.pos, pose.head))
    const boundary = near(yaw, -5) || near(yaw, 75) || near(Math.abs(pitch), 35) || Math.abs(ang - 10) < 0.01
    const expected = ang <= 10 ? "L" : (yaw >= -5 && yaw <= 75 && Math.abs(pitch) <= 35) ? "C" : "."
    const r = sim(fixed(g), 30)
    const got = inWindow(r.tCue) ? "C" : r.tCue !== null ? "X" : r.evs.some((e) => e.type === "looked") ? "L" : "."
    cells.push({yaw, pitch, ang, boundary, expected, got, tCue: r.tCue})
  }
  return {pose, cells}
})

// ---------- sweep 2 and 3: head offsets ----------
const OFFS_XZ = [-40, -30, -20, -10, 0, 10, 20, 30, 40]
const OFFS_Y = [-20, -10, 0, 10, 20]
const sweep2 = POSES.map((pose) => {
  const rows = []
  for (const dx of OFFS_XZ) for (const dz of OFFS_XZ) for (const dy of OFFS_Y) {
    const pos = {x: pose.head.x + dx, y: pose.head.y + dy, z: pose.head.z + dz}
    const head = lookAt(pos, pose.gaze)
    const r = sim(fixed(head), 12)
    const s = r.eng.getState()
    const ang = angleDeg(head.dir, sub(pose.mark.pos, pos))
    let why = "fires"
    if (!inWindow(r.tCue)) {
      if (r.tCue !== null) why = "fires@" + r.tCue.toFixed(1)
      else if (s.armedMarkId !== pose.mark.id) why = "otherMarkArmed"
      else if (s.distanceCm > 150) why = "outOfRange"
      else if (s.lookAngleDeg <= 10) why = "inLookCone"
      else if (s.yawRightDeg < -5 || s.yawRightDeg > 75) why = "yawOutOfZone"
      else if (Math.abs(s.pitchDeltaDeg) > 35) why = "pitchOutOfZone"
      else why = "other:" + s.reasonPaused
    }
    rows.push({dx, dy, dz, ang, why, armed: s.armedMarkId, dist: s.distanceCm, fired: why === "fires"})
  }
  return {pose, rows}
})

// ---------- sweep 4: turn to the mark ----------
function turnTest(pose, degPerS) {
  const base = lookAt(pose.head, pose.gaze)
  const target = norm(sub(pose.mark.pos, pose.head))
  const total = angleDeg(base.dir, target)
  const eng = new CueEngine(SCENE_CFG)
  const pre = sim(fixed(base), 12, {eng})
  if (pre.tCue === null) return {pose: pose.name, degPerS, error: "no cue before the turn"}
  const t1 = pre.tCue + 1 // cue running for 1 s, then the turn starts
  const warm = sim(fixed(base), 1, {eng, stopOnCue: false, t0: pre.tCue})
  const slerp = (u) => {
    const w = u * total * RAD
    // rotate base.dir toward target by angle w in their common plane
    const full = total * RAD
    const a = Math.sin(full - w) / Math.sin(full), b = Math.sin(w) / Math.sin(full)
    return {x: base.dir.x * a + target.x * b, y: base.dir.y * a + target.y * b, z: base.dir.z * a + target.z * b}
  }
  const dur = total / degPerS
  const headFn = (t) => {
    const u = Math.min(1, Math.max(0, (t - t1) / dur))
    return sample(pose.head, u >= 1 ? target : slerp(u))
  }
  const run = sim(headFn, dur + 1.5, {eng, stopOnCue: false, t0: t1})
  let tEnter = null
  for (let t = t1 + DT; t <= t1 + dur + 1.5; t += DT) {
    if (angleDeg(headFn(t).dir, sub(pose.mark.pos, pose.head)) <= 10) { tEnter = t; break }
  }
  const end = [...warm.evs, ...run.evs].find((e) => e.type === "cueEnd")
  return {
    pose: pose.name, degPerS, totalDeg: total, tEnter, tEnd: end ? end.t : null, reason: end ? end.reason : null,
    clearS: end && tEnter !== null ? end.t - tEnter + CLEAR_FADE_S : null
  }
}
const SPEEDS = [30, 60, 90, 180]
const sweep4 = []
for (const pose of POSES) for (const v of SPEEDS) sweep4.push(turnTest(pose, v))

// ---------- Done criterion 4 extras ----------
function silentCases(pose) {
  const base = lookAt(pose.head, pose.gaze)
  const far = {x: pose.head.x, y: pose.head.y, z: pose.head.z + Math.sign(pose.head.z - pose.mark.pos.z) * 200}
  // 200 cm further from the mark along z, still gazing at the task
  const away = sim(fixed(lookAt(far, pose.gaze)), 30)
  // keep moving: 8 cm sinusoid amplitude at 0.8 Hz -> peak about 40 cm/s mean about 26 cm/s... use 20 cm amplitude, 1 Hz (mean ~ 80 cm/s)
  const moving = sim((t) => lookAt({x: pose.head.x + 20 * Math.sin(2 * Math.PI * t), y: pose.head.y, z: pose.head.z}, pose.gaze), 30)
  // leave 200 cm for 4 s, come back and stand still: count must start fresh
  const eng = new CueEngine(SCENE_CFG)
  const tBack = 4
  const ret = sim((t) => (t <= tBack ? lookAt(far, pose.gaze) : base), tBack + 15, {eng})
  return {awayCue: away.tCue, movingCue: moving.tCue, returnCueAfterReturnS: ret.tCue === null ? null : ret.tCue - tBack}
}
const silent = POSES.map((p) => ({name: p.name, ...silentCases(p)}))

// ---------- printing ----------
const f1 = (v) => (v === null || v === undefined ? "none" : v.toFixed(1))
const lines = []
lines.push("== Sweep 1: yaw (deg right of mark bearing, cols) x pitch offset (rows). C=cue at 10s+-0.5, L=in 10deg cone (looked), .=no cue, X=cue at other time, ! after = differs from expected")
for (const {pose, cells} of sweep1) {
  lines.push(`-- ${pose.name} (mark ${pose.mark.id}); yaw ${YAWS[0]}..${YAWS[YAWS.length - 1]} step 5`)
  for (const pitch of PITCHES.filter((p) => p % 10 === 0)) {
    let row = ""
    for (const yaw of YAWS) {
      const c = cells.find((x) => x.yaw === yaw && x.pitch === pitch)
      row += !c ? " " : c.got + (c.boundary ? "" : c.got === c.expected ? "" : "!")
    }
    lines.push(String(pitch).padStart(4) + " " + row)
  }
  const cnt = {C: 0, L: 0, ".": 0}
  let mism = 0, bnd = 0
  for (const c of cells) { if (c.boundary) { bnd++; continue } if (c.got !== c.expected) mism++; cnt[c.expected]++ }
  lines.push(`cells ${cells.length}; expected C/L/. = ${cnt.C}/${cnt.L}/${cnt["."]}; boundary (not asserted) ${bnd}; mismatches ${mism}`)
}
lines.push("== Sweep 2 (head offsets dx,dz -40..40, dy -20..20 step 10; gaze at the task): outcome counts, then fire share per offset")
for (const {pose, rows} of sweep2) {
  const by = {}
  for (const r of rows) by[r.why] = (by[r.why] || 0) + 1
  lines.push(`-- ${pose.name}: n=${rows.length} ` + Object.entries(by).map(([k, v]) => `${k}=${v}`).join(" "))
  const share = (key, vals) => vals.map((v) => `${v}:${Math.round((100 * rows.filter((r) => r[key] === v && r.fired).length) / rows.filter((r) => r[key] === v).length)}%`).join(" ")
  lines.push(`   fire%  dx ${share("dx", OFFS_XZ)}`)
  lines.push(`   fire%  dz ${share("dz", OFFS_XZ)}`)
  lines.push(`   fire%  dy ${share("dy", OFFS_Y)}`)
}
lines.push("== Sweep 3 (gaze-to-mark 3D angle over the same positions; all positions / positions where a cue fires at 10s)")
const s3 = sweep2.map(({pose, rows}) => {
  const stat = (set) => {
    const n = set.length || 1
    const min = Math.min(...set.map((r) => r.ang)), max = Math.max(...set.map((r) => r.ang))
    const p = (fn) => `${Math.round((100 * set.filter(fn).length) / n)}%`
    return `n=${set.length} range ${min.toFixed(1)}..${max.toFixed(1)} | <15: ${p((r) => r.ang < 15)} | <18.5: ${p((r) => r.ang < HALF_VIEW)} | >=20: ${p((r) => r.ang >= 20)}`
  }
  lines.push(`-- ${pose.name} all : ${stat(rows)}`)
  lines.push(`-- ${pose.name} fire: ${stat(rows.filter((r) => r.fired))}`)
  return {pose, rows}
})
lines.push("== Sweep 4 (turn to mark during a cue; clear = enter 10deg cone -> cueEnd + 0.15s fade; promise < 0.5 s)")
for (const r of sweep4) {
  lines.push(r.error ? `${r.pose} ${r.degPerS}deg/s: ${r.error}` :
    `${r.pose.padEnd(5)} ${String(r.degPerS).padStart(3)} deg/s  turn ${r.totalDeg.toFixed(1)} deg  enter ${f1(r.tEnter)}s  end ${f1(r.tEnd)}s (${r.reason})  clear ${r.clearS === null ? "none" : r.clearS.toFixed(3)}s`)
}
lines.push("== Silent cases (30 s, no cue expected): " + silent.map((s) => `${s.name}: away200cm cue=${f1(s.awayCue)} moving cue=${f1(s.movingCue)}; return-then-still cue after ${f1(s.returnCueAfterReturnS)}s`).join(" | "))
console.log(lines.join("\n"))

// ---------- assertions (brief promises only) ----------
for (const {pose, rows} of sweep2) {
  test(`Done 2: ${pose.name} pose, still gaze at the task -> cue at 10 s +-0.5`, () => {
    const r = sim(fixed(lookAt(pose.head, pose.gaze)), 30)
    assert.ok(inWindow(r.tCue), `cue time ${r.tCue}`)
    assert.equal(r.eng.getState().armedMarkId, pose.mark.id)
    assert.ok(rows.length > 0)
  })
}
for (const {pose, cells} of sweep1) {
  test(`When things show: ${pose.name} yaw/pitch sweep matches cone / zone / outside rule`, () => {
    const bad = cells.filter((c) => !c.boundary && c.got !== c.expected)
      .map((c) => `yaw ${c.yaw} pitch ${c.pitch} angle ${c.ang.toFixed(1)} expected ${c.expected} got ${c.got} t ${c.tCue}`)
    assert.deepEqual(bad, [])
  })
  test(`Done 4: ${pose.name} more than 75 deg right of the mark -> no cue for 30 s`, () => {
    const bad = cells.filter((c) => c.yaw > 75 && c.tCue !== null).map((c) => `yaw ${c.yaw} pitch ${c.pitch} t ${c.tCue}`)
    assert.deepEqual(bad, [])
  })
}
for (const s of silent) {
  test(`Done 4: ${s.name} walked 200 cm away -> no cue for 30 s`, () => assert.equal(s.awayCue, null))
  test(`Done 4: ${s.name} keep moving -> no cue for 30 s`, () => assert.equal(s.movingCue, null))
  test(`Done 4: ${s.name} on return the count starts fresh (no cue earlier than 9.5 s after return)`, () => {
    assert.ok(s.returnCueAfterReturnS === null || s.returnCueAfterReturnS >= 9.5, `cue ${s.returnCueAfterReturnS} s after return`)
  })
}
for (const r of sweep4) {
  test(`Done 3: ${r.pose} turn at ${r.degPerS} deg/s clears within 0.5 s (reason look)`, () => {
    assert.ok(!r.error, r.error)
    assert.equal(r.reason, "look")
    assert.ok(r.clearS < 0.5, `clear ${r.clearS} s`)
  })
}

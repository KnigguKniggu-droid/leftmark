// Node unit tests of the first-run panel recall (LeftmarkGeometry.ts: PanelRecall, panelIsOut).
// Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync} from "node:fs"
import {join, dirname} from "node:path"
import {fileURLToPath} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const src = process.env.LEFTMARK_GEOMETRY || join(here, "..", "Assets", "Scripts", "LeftmarkGeometry.ts")
const js = stripTypeScriptTypes(readFileSync(src, "utf8"), {mode: "strip"})
const {PanelRecall, panelIsOut, setupPanelSide, freeSpot, horizontalDistance} = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"))

const HEAD = {x: 14, y: -21, z: -90}
const dir = (yawDeg, pitchDeg = 0) => {
  const y = (yawDeg * Math.PI) / 180
  const p = (pitchDeg * Math.PI) / 180
  return {x: Math.sin(y) * Math.cos(p), y: Math.sin(p), z: Math.cos(y) * Math.cos(p)}
}
const panelAt = (yawDeg, cm) => ({x: HEAD.x + dir(yawDeg).x * cm, y: HEAD.y - 9, z: HEAD.z + dir(yawDeg).z * cm})
/** Seconds until the first recall within maxS, or -1. */
const recallAfter = (r, look, panel, maxS, fps = 30) => {
  for (let i = 1; i <= maxS * fps; i++) if (r.update(1 / fps, HEAD, look, panel)) return i / fps
  return -1
}

test("every whole degree: the panel stays up to 24 degrees and is out from 26 degrees, left and right", () => {
  for (let a = -180; a <= 180; a++) {
    if (Math.abs(a) === 25) continue
    assert.equal(panelIsOut(HEAD, dir(a), panelAt(0, 70)), Math.abs(a) > 25, `yaw ${a}`)
  }
})

test("looking down at the task (to 75 degrees) does not move the panel", () => {
  for (let p = 0; p >= -75; p -= 5) assert.equal(panelIsOut(HEAD, dir(0, p), panelAt(0, 70)), false, `pitch ${p}`)
})

test("too near (under 35 cm) and too far (over 120 cm) count as out", () => {
  for (const [cm, out] of [[10, true], [34, true], [36, false], [70, false], [119, false], [121, true], [400, true]])
    assert.equal(panelIsOut(HEAD, dir(0), panelAt(0, cm)), out, `${cm} cm`)
})

test("sitting down or standing up (more than 40 cm of height) counts as out", () => {
  for (const [dy, out] of [[0, false], [-39, false], [39, false], [-41, true], [41, true], [160, true]])
    assert.equal(panelIsOut(HEAD, dir(0), {...panelAt(0, 70), y: HEAD.y + dy}), out, `${dy} cm`)
})

test("the recall comes after 1 s of looking away, at 10, 30 and 60 frames per second", () => {
  for (const fps of [10, 30, 60]) {
    const t = recallAfter(new PanelRecall(), dir(90), panelAt(0, 70), 3, fps)
    assert.ok(t >= 0.99 && t <= 1 + 1.5 / fps, `${fps} fps: ${t}`)
  }
})

test("a short glance away does not move the panel: looking back restarts the second", () => {
  const r = new PanelRecall()
  for (let n = 0; n < 20; n++) {
    assert.equal(recallAfter(r, dir(60), panelAt(0, 70), 0.9), -1)
    assert.equal(recallAfter(r, dir(0), panelAt(0, 70), 0.1), -1)
  }
})

test("a first frame at the origin is corrected: the real pose is 2 m away, the panel comes after 1 s", () => {
  const wrong = {x: 0, y: -9, z: -70}
  const real = {x: 200, y: 160, z: 40}
  const r = new PanelRecall()
  let t = 0
  while (!r.update(1 / 30, real, dir(0), wrong) && t < 3) t += 1 / 30
  assert.ok(t < 1.1, `${t}`)
})

test("bad values never recall and never throw", () => {
  const r = new PanelRecall()
  const nan = {x: NaN, y: 0, z: 0}
  for (let i = 0; i < 100; i++) {
    assert.equal(r.update(1 / 30, nan, dir(0), panelAt(0, 70)), false)
    assert.equal(r.update(1 / 30, HEAD, nan, panelAt(0, 70)), false)
    assert.equal(r.update(1 / 30, HEAD, {x: 0, y: -1, z: 0}, panelAt(0, 70)), false)
    assert.equal(r.update(NaN, HEAD, dir(90), panelAt(0, 70)), false)
  }
})

// ---- Setup panel side (LeftmarkSetupUI.place: 12k right, 4k toward the wearer, 16k wide, k = distance to base / 100) ----
/** Largest horizontal view angle of the panel's two edges, camera at the origin, facing -z, pitched down. */
function panelEdgeDeg(markDeg, dist, pitchDownDeg, side) {
  const p = (pitchDownDeg * Math.PI) / 180
  const lat = dist * Math.tan((markDeg * Math.PI) / 180)
  const mark = {x: lat, y: -dist * Math.sin(p), z: -dist * Math.cos(p)}
  const base = {x: mark.x, y: mark.y - 15, z: mark.z}
  const s = side ?? setupPanelSide({x: 0, y: 0, z: 0}, {x: 1, y: 0, z: 0}, base)
  const k = Math.min(200, Math.max(40, Math.hypot(base.x, base.y, base.z))) / 100
  const h = Math.hypot(mark.x, mark.z)
  const to = {x: -mark.x / h, z: -mark.z / h}
  const right = {x: to.z, z: -to.x}
  const c = {x: mark.x + right.x * 12 * k * s + to.x * 4 * k, z: mark.z + right.z * 12 * k * s + to.z * 4 * k}
  const ch = Math.hypot(c.x, c.z)
  const along = {x: -c.z / ch, z: c.x / ch}
  let worst = 0
  for (const e of [-8 * k, 8 * k]) {
    const q = {x: c.x + along.x * e, z: c.z + along.z * e}
    const depth = -q.z * Math.cos(p) - mark.y * Math.sin(p)
    worst = Math.max(worst, (Math.abs(Math.atan2(q.x, depth)) * 180) / Math.PI)
  }
  return worst
}

test("setup panel: right of the mark up to 3 degrees right of centre, then left", () => {
  const side = (a) => setupPanelSide({x: 0, y: 0, z: 0}, {x: 1, y: 0, z: 0}, {x: Math.sin((a * Math.PI) / 180), y: 0, z: -Math.cos((a * Math.PI) / 180)})
  for (let a = -90; a <= 90; a++) if (a !== 3) assert.equal(side(a), a > 3 ? -1 : 1, `mark ${a}`)
  assert.equal(setupPanelSide({x: 0, y: 0, z: 0}, {x: 1, y: 0, z: 0}, {x: NaN, y: 0, z: 0}), 1)
})

test("setup panel: both edges stay inside the 18.5 degree half-view for every mark in view", () => {
  for (const dist of [60, 100, 145, 200]) for (const pitch of [0, 15, 35]) for (let a = -18; a <= 18; a++) {
    const w = panelEdgeDeg(a, dist, pitch)
    assert.ok(w < 18.5, `mark ${a} deg, ${dist} cm, pitch ${pitch}: edge ${w.toFixed(1)}`)
  }
})

test("setup panel: always on the right (the old rule) left the view from a mark 8 degrees right of centre", () => {
  assert.ok(panelEdgeDeg(8, 145, 34, 1) > 18.5)
})

test("Add mark pressed again with a still head: every new mark stands clear of the others, to the wearer's left", () => {
  const at = {x: 10, y: -40, z: -70}
  for (let yaw = 0; yaw < 360; yaw += 15) {
    const d = dir(yaw)
    const left = {x: d.z, y: 0, z: -d.x} // up x forward
    assert.deepEqual(freeSpot(at, left, [], 12, 14), at, "first mark: straight ahead")
    const marks = [at]
    for (let i = 1; i < 4; i++) {
      const p = freeSpot(at, left, marks, 12, 14)
      assert.ok(marks.every((m) => horizontalDistance(m, p) >= 12), `yaw ${yaw}, mark ${i + 1}`)
      assert.ok((p.x - at.x) * left.x + (p.z - at.z) * left.z > 12, "to the left")
      assert.equal(p.y, at.y)
      marks.push(p)
    }
  }
})

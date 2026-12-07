// Node unit tests of the bead path and its trail (LeftmarkGeometry.ts: beadTravel, beadTrailDistanceCm).
// Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync, existsSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const inAssets = join(here, "..", "Assets", "Scripts", "LeftmarkGeometry.ts")
const srcFile = existsSync(inAssets) ? inAssets : join(here, "LeftmarkGeometry.ts")
const out = mkdtempSync(join(tmpdir(), "leftmark-bead-test-"))
writeFileSync(join(out, "geo.mjs"), stripTypeScriptTypes(readFileSync(srcFile, "utf8"), {mode: "strip"}))
const {beadTravel, beadTrailDistanceCm, beadSwell, BEAD_SWELL} = await import(pathToFileURL(join(out, "geo.mjs")).href)

const END_DEG = 12
const DEPTH = 100
const SIZE = 2.5
const GAP = 0.9 * SIZE
const COPIES = 3
const reach = DEPTH * Math.tan((END_DEG * Math.PI) / 180)

test("the head bead starts at the view centre and ends at the end angle with brightness 0", () => {
  assert.equal(beadTravel(0, END_DEG, DEPTH).distanceCm, 0)
  assert.ok(Math.abs(beadTravel(1, END_DEG, DEPTH).distanceCm - reach) < 1e-9)
  assert.equal(beadTravel(1, END_DEG, DEPTH).brightness, 0)
  assert.equal(beadTravel(0.3, END_DEG, DEPTH).brightness, 1)
})

test("a trail copy stays hidden until the head bead has moved more than its gap", () => {
  assert.equal(beadTrailDistanceCm(0, 1, GAP), -1)
  assert.equal(beadTrailDistanceCm(GAP, 1, GAP), -1)
  assert.ok(beadTrailDistanceCm(GAP + 0.01, 1, GAP) > 0)
  assert.equal(beadTrailDistanceCm(2 * GAP, 3, GAP), -1)
})

test("the tail never passes the head bead and keeps its order, at every moment of the travel", () => {
  for (let u = 0; u <= 1.0001; u += 0.01) {
    const head = beadTravel(u, END_DEG, DEPTH).distanceCm
    let last = beadTrailDistanceCm(head, 0, GAP)
    assert.ok(Math.abs(last - head) < 1e-9)
    for (let k = 1; k <= COPIES; k++) {
      const d = beadTrailDistanceCm(head, k, GAP)
      if (d < 0) continue
      assert.ok(d < last, `copy ${k} at u=${u.toFixed(2)} is not behind the one before it`)
      assert.ok(Math.abs(last - d - GAP) < 1e-9 || last === head && Math.abs(head - d - k * GAP) < 1e-9)
      last = d
    }
  }
})

test("the tail keeps its full length while the bead slows down at the end (it does not collapse into a dot)", () => {
  for (const u of [0.6, 0.8, 0.95, 0.99]) {
    const head = beadTravel(u, END_DEG, DEPTH).distanceCm
    const tailEnd = beadTrailDistanceCm(head, COPIES, GAP)
    assert.ok(tailEnd > 0, `tail end hidden at u=${u}`)
    assert.ok(Math.abs(head - tailEnd - COPIES * GAP) < 1e-9, `tail length at u=${u} is ${head - tailEnd}`)
  }
  // the whole comet is inside the 16 degree half-view at the end
  const headEnd = beadTravel(0.99, END_DEG, DEPTH).distanceCm
  assert.ok((Math.atan((headEnd + SIZE / 2) / DEPTH) * 180) / Math.PI < 16)
})

test("bad input hides the copy and never gives NaN", () => {
  assert.equal(beadTrailDistanceCm(NaN, 1, GAP), -1)
  assert.equal(beadTrailDistanceCm(5, 1, NaN), -1)
  assert.equal(beadTrailDistanceCm(-3, 0, GAP), 0)
  assert.equal(beadTrailDistanceCm(5, 1, -2), 5)
})

test("the bead arrives at full brightness and fades only in the last 15 percent", () => {
  const reach = DEPTH * Math.tan((END_DEG * Math.PI) / 180)
  const arrived = beadTravel(0.85, END_DEG, DEPTH)
  assert.equal(arrived.brightness, 1)
  assert.ok(arrived.distanceCm > 0.99 * reach, "within 1 percent of the end point while still full")
  let last = 1
  for (let u = 0.86; u < 1; u += 0.01) {
    const b = beadTravel(u, END_DEG, DEPTH).brightness
    assert.ok(b < last && b >= 0, `fades steadily at u=${u.toFixed(2)}`)
    last = b
  }
  assert.equal(beadTravel(1, END_DEG, DEPTH).brightness, 0)
})

test("bead swell: one smooth swell per travel, size 1 at both ends", () => {
  assert.equal(beadSwell(0), 1)
  assert.equal(beadSwell(1), 1)
  assert.equal(beadSwell(NaN), 1)
  assert.ok(Math.abs(beadSwell(0.5) - (1 + BEAD_SWELL)) < 1e-9)
  let turns = 0
  let rising = true
  for (let i = 1; i <= 200; i++) {
    const up = beadSwell(i / 200) > beadSwell((i - 1) / 200)
    if (up !== rising) turns++
    rising = up
  }
  assert.equal(turns, 1)
})

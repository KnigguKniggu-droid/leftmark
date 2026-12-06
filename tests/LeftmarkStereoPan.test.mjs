// Node unit tests of the chime pan law (LeftmarkStereoPan.ts). Run: node --test <this file>
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync, existsSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const inAssets = join(here, "..", "Assets", "Scripts", "LeftmarkStereoPan.ts")
const srcFile = existsSync(inAssets) ? inAssets : join(here, "LeftmarkStereoPan.ts")
const out = mkdtempSync(join(tmpdir(), "leftmark-pan-test-"))
writeFileSync(join(out, "pan.mjs"), stripTypeScriptTypes(readFileSync(srcFile, "utf8"), {mode: "strip"}))
const {azimuthRightDeg, stereoPanGains} = await import(pathToFileURL(join(out, "pan.mjs")).href)
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} not within ${eps} of ${b}`)
const db = (g) => 20 * Math.log10(g)

test("azimuth: ahead 0, right +90, left -90, behind +/-180 (camera looks along -Z)", () => {
  near(azimuthRightDeg(0, -100), 0)
  near(azimuthRightDeg(100, 0), 90)
  near(azimuthRightDeg(-100, 0), -90)
  near(Math.abs(azimuthRightDeg(0, 100)), 180)
  near(azimuthRightDeg(-69, -80), -40.7, 0.1)   // mark A from the standing task pose: about 41 degrees left
})

test("azimuth: bad or zero input gives 0, never NaN", () => {
  assert.equal(azimuthRightDeg(NaN, 1), 0)
  assert.equal(azimuthRightDeg(0, 0), 0)
})

test("centre: both ears equal at -3 dB", () => {
  const g = stereoPanGains(0)
  near(g.left, Math.SQRT1_2)
  near(g.right, Math.SQRT1_2)
  assert.equal(g.pan, 0)
})

test("a source on the left is louder in the left ear, and the reverse", () => {
  const l = stereoPanGains(-41)
  assert.ok(l.left > l.right)
  assert.ok(db(l.left) - db(l.right) > 10, "41 degrees left gives more than 10 dB level difference")
  const r = stereoPanGains(41)
  near(r.left, l.right)
  near(r.right, l.left)
})

test("at the side it is full on that side; the far ear keeps the floor", () => {
  const l = stereoPanGains(-90)
  near(l.left, 1)
  near(l.right, 0.12)
  const r = stereoPanGains(90)
  near(r.right, 1)
  near(r.left, 0.12)
})

test("behind the shoulder it stays on that side, the same as its mirror image in front", () => {
  for (const a of [100, 120, 135, 160]) {
    const g = stereoPanGains(a)
    const mirror = stereoPanGains(180 - a)
    assert.ok(g.right > g.left, `${a} degrees is on the right`)
    near(g.left, mirror.left)
    near(g.right, mirror.right)
    const other = stereoPanGains(-a)
    assert.ok(other.left > other.right, `${-a} degrees is on the left`)
  }
  const g = stereoPanGains(135)
  assert.ok(db(g.right) - db(g.left) > 10, "135 degrees still gives more than 10 dB level difference")
})

test("straight behind is centre, and nothing jumps across the rear axis (review F7)", () => {
  const back = stereoPanGains(180)
  near(back.left, back.right, 1e-9)
  const a1 = stereoPanGains(179.99)
  const a2 = stereoPanGains(-179.99)
  assert.ok(Math.abs(a1.pan - a2.pan) < 0.001, `pan jumps across the rear axis: ${a1.pan} / ${a2.pan}`)
  assert.ok(Math.abs(db(a1.left) - db(a2.left)) < 0.01)
  // all the way round in half-degree steps: no step larger than the steepest part of a sine
  let last = stereoPanGains(-180).pan
  for (let a = -179.5; a <= 540; a += 0.5) {
    const p = stereoPanGains(a).pan
    assert.ok(Math.abs(p - last) <= 0.0088, `pan step ${Math.abs(p - last)} at ${a} degrees`)
    last = p
  }
})

test("in front (+/-90 degrees) the gains equal the law measured on 2026-12-06", () => {
  const measuredLaw = (a) => {
    const pan = Math.abs(a) >= 90 ? (a > 0 ? 1 : -1) : Math.sin((a * Math.PI) / 180)
    const theta = ((pan + 1) * Math.PI) / 4
    return {left: Math.max(0.12, Math.cos(theta)), right: Math.max(0.12, Math.sin(theta))}
  }
  for (let a = -90; a <= 90; a += 0.5) {
    const g = stereoPanGains(a)
    const m = measuredLaw(a)
    near(g.left, m.left, 1e-12)
    near(g.right, m.right, 1e-12)
  }
})

test("equal power between the floors, and the level difference grows steadily toward the side", () => {
  let last = -Infinity
  for (let a = 0; a <= 90; a += 5) {
    const g = stereoPanGains(a)
    if (g.left > 0.12) near(g.left * g.left + g.right * g.right, 1, 1e-9)
    const d = db(g.right) - db(g.left)
    assert.ok(d >= last - 1e-9, `level difference fell at ${a} degrees`)
    last = d
  }
})

test("angles wrap, bad input is centre", () => {
  near(stereoPanGains(-41 + 360).left, stereoPanGains(-41).left)
  near(stereoPanGains(NaN).left, Math.SQRT1_2)
})

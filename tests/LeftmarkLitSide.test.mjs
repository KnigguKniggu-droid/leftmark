// Node tests of the lit side (LeftmarkGeometry.ts: sideSheet, sidePoint).
import {test} from "node:test"
import assert from "node:assert/strict"
import {stripTypeScriptTypes} from "node:module"
import {readFileSync, writeFileSync, mkdtempSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, dirname} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "Assets", "Scripts", "LeftmarkGeometry.ts")
const out = mkdtempSync(join(tmpdir(), "leftmark-litside-test-"))
writeFileSync(join(out, "geo.mjs"), stripTypeScriptTypes(readFileSync(src, "utf8"), {mode: "strip"}))
const {sideSheet, sidePoint, signedYawRightDeg, sub, normalize, cross, v3} = await import(pathToFileURL(join(out, "geo.mjs")).href)

const UP = v3(0, 1, 0)
const headAt = (pos, at) => {
  const dir = normalize(sub(at, pos))
  return {pos, dir, right: normalize(cross(dir, UP))}
}
const POSES = {
  sideboard: {pos: v3(0, 0, -97), at: v3(-3.5, -62, -8), mark: v3(83, -96, -10)},
  table: {pos: v3(24, -66, -190), at: v3(33, -144.4, -295), mark: v3(-22, -144.4, -290)}
}
const yawLeft = (h, p) => signedYawRightDeg(h.dir, sub(p, h.pos), h.right)
const sheetOf = (h, mark) => sideSheet(h.pos, h.dir, h.right, mark)

for (const [name, p] of Object.entries(POSES)) {
  test(`${name}: the light lies on the surface, from just left of the gaze to the mark, and starts inside the view`, () => {
    const h = headAt(p.pos, p.at)
    const s = sheetOf(h, p.mark)
    assert.ok(s)
    const a = sidePoint(s, s.from, 0)
    const m = sidePoint(s, s.to - 4, 0)
    assert.ok(Math.hypot(m.x - p.mark.x, m.y - p.mark.y, m.z - p.mark.z) < 0.01, "the line runs through the mark")
    assert.equal(a.y, p.mark.y)
    const yaw = yawLeft(h, a)
    assert.ok(yaw > 5.9 && yaw < 8, `starts ${yaw.toFixed(1)} degrees left of the gaze`)
    const inView = Math.hypot(a.x - h.pos.x, a.z - h.pos.z) * Math.tan((16 * Math.PI) / 180) - s.from
    assert.ok(inView > 8, `${inView.toFixed(0)} cm within 16 degrees`)
  })
}

test("no light: surface near eye level, mark behind, wearer turned far right, mark on the right, looking straight down", () => {
  const h = headAt(v3(0, 0, 0), v3(0, -50, 100)) // faces +z, left is +x
  assert.ok(sheetOf(h, v3(50, -60, 90)), "control case")
  assert.equal(sheetOf(h, v3(50, -20, 90)), null, "edge-on")
  assert.equal(sheetOf(h, v3(50, -60, -90)), null, "behind")
  assert.equal(sheetOf(h, v3(150, -60, 60)), null, "turned far right")
  assert.equal(sheetOf(h, v3(-50, -60, 90)), null, "mark on the right")
  assert.equal(sideSheet(h.pos, v3(0, -1, 0), v3(0, 0, 0), v3(50, -60, 90)), null, "straight down")
})

test("every room direction gives the same light", () => {
  for (let a = 0; a < 360; a += 30) {
    const c = Math.cos((a * Math.PI) / 180)
    const n = Math.sin((a * Math.PI) / 180)
    const rot = (p) => v3(p.x * c + p.z * n, p.y, -p.x * n + p.z * c)
    const s = sheetOf(headAt(rot(v3(1, 0, 2)), rot(v3(0, -50, 100))), rot(v3(50, -60, 90)))
    const s0 = sheetOf(headAt(v3(1, 0, 2), v3(0, -50, 100)), v3(50, -60, 90))
    assert.ok(Math.abs(s.from - s0.from) < 1e-6 && Math.abs(s.to - s0.to) < 1e-6, `${a} degrees`)
  }
})
